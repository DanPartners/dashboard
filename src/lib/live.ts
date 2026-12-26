/**
 * A small client for the Dan cloud's live channel, speaking the standard
 * GraphQL WebSocket protocol (graphql-transport-ws). The customer site has a
 * smaller copy, for one order at a time.
 *
 * It reconnects by itself, waiting a little longer each time (up to 15
 * seconds), and calls `onOpen` on every connection so the page can fetch the
 * full state and miss nothing that happened while it was away. `reconnect()`
 * skips the wait: the owner tapped to try again.
 *
 * The cloud pings every open channel every 20 seconds and this answers at
 * once, which keeps a quiet shop's channel open (DAN-154). When nothing at
 * all has come for 45 seconds the connection is dead, whatever the browser
 * believes: it is dropped without waiting for its close and opened again at
 * once (DAN-266). The same is asked when the page comes back into view, since
 * a sleeping tablet's timers sleep too.
 */

export type LiveStatus = "connecting" | "live" | "offline";

export type LiveOptions<T> = {
  /** The API's base address, http(s)://…; the channel is at /graphql/ws. */
  base: string;
  /** Added to the channel's address, e.g. the shop a customer's channel is for (`shop`). */
  params?: Record<string, string>;
  /** Sent in connection_init. The dashboard sends its sign-in token here. */
  payload?: Record<string, unknown>;
  query: string;
  variables?: Record<string, unknown>;
  onData: (data: T) => void;
  /** Each time the subscription starts, including after a reconnect. */
  onOpen?: () => void;
  /** The server finished the subscription. No reconnect follows. */
  onDone?: () => void;
  /**
   * A subscription with no end of its own: the shop's (DAN-256). When the
   * cloud ends it, or refuses it for anything but the sign-in, it is opened
   * again: at once if it had held for a while, and otherwise after a wait that
   * grows. A sign-in that has ended is refused as it opens, and told by
   * `onRefused`. So the shop never sits on a channel that has gone quiet.
   */
  endless?: boolean;
  /**
   * One subscription, then stop. A drop is reported and not tried again.
   * The shop's live channel leaves this unset, so it keeps reconnecting.
   */
  once?: boolean;
  /** The server refused: a bad sign-in or a bad request, with its message when it sent one. No reconnect follows. */
  onRefused?: (code: string, message?: string) => void;
  onStatus?: (status: LiveStatus) => void;
  WebSocketImpl?: typeof WebSocket;
};

type ServerMessage =
  | { type: "connection_ack" }
  | { type: "ping" | "pong" }
  | { type: "next"; id: string; payload: { data?: unknown; errors?: { message?: string; extensions?: { code?: string } }[] } }
  | { type: "error"; id: string; payload: { message?: string; extensions?: { code?: string } }[] }
  | { type: "complete"; id: string };

export function liveUrl(base: string, params?: Record<string, string>): string {
  const search = params && Object.keys(params).length ? `?${new URLSearchParams(params).toString()}` : "";
  return `${base.replace(/\/+$/, "").replace(/^http/, "ws")}/graphql/ws${search}`;
}

/** A channel that held this long was a good one: when the cloud ends it, it is opened again without a wait. */
const HELD_MS = 5_000;

/** The cloud sends a sign of life every 20 seconds: after this long with nothing, the connection counts as closed (DAN-266). */
export const SILENT_MS = 45_000;

/** Stops the channel for good when called; `reconnect()` tries again now while it is waiting to; `check()` drops a connection that has gone silent. */
export type LiveHandle = (() => void) & { reconnect: () => void; check: () => void };

/** Starts the channel. */
export function live<T>(options: LiveOptions<T>): LiveHandle {
  const Impl = options.WebSocketImpl ?? WebSocket;
  let socket: WebSocket | null = null;
  let stopped = false;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  /** When the channel last opened, and how many times in a row the cloud has ended it soon after. */
  let openedAt = 0;
  let endedSoon = 0;
  /** When the connection last said anything (or began to connect), and the timer that counts the silence from then. */
  let heardAt = 0;
  let quiet: ReturnType<typeof setTimeout> | null = null;
  const unheard = () => {
    if (quiet) clearTimeout(quiet);
    quiet = null;
  };
  const heard = () => {
    unheard();
    heardAt = Date.now();
    quiet = setTimeout(silent, SILENT_MS);
  };

  const status = (value: LiveStatus) => options.onStatus?.(value);

  const finish = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unheard();
    if (typeof document !== "undefined") document.removeEventListener("visibilitychange", seen);
    socket?.close(1000, "done");
  };

  /** Nothing has come for 45 seconds: the connection is done with, without waiting for it to say so, and another is opened at once. */
  function silent() {
    unheard();
    if (stopped) return;
    const dead = socket;
    socket = null;
    dead?.close(1000, "silent");
    // A chat stream is one subscription: it ends as for a drop, and is not started again.
    if (options.once) {
      stopped = true;
      status("offline");
      options.onRefused?.("unreachable");
      return;
    }
    if (timer) return;
    connect();
  }

  /** Drops a connection that has been silent too long. Asked when the page comes back into view. */
  const check = () => {
    if (!stopped && socket && Date.now() - heardAt >= SILENT_MS) silent();
  };
  function seen() {
    if (document.visibilityState === "visible") check();
  }

  /** Opens it again after a wait, longer each time. */
  const later = () => {
    unheard();
    status("offline");
    attempt += 1;
    const wait = Math.min(15_000, 500 * 2 ** Math.min(attempt, 5)) * (0.75 + Math.random() / 2);
    timer = setTimeout(() => {
      timer = null;
      connect();
    }, wait);
  };

  /** The cloud ended an endless subscription: this connection is done with, and another is opened. */
  const openAgain = () => {
    const ended = socket;
    socket = null;
    ended?.close(1000, "again");
    endedSoon = Date.now() - openedAt < HELD_MS ? endedSoon + 1 : 0;
    if (endedSoon === 0) return connect();
    attempt = endedSoon - 1;
    later();
  };

  const refused = (error?: { message?: string; extensions?: { code?: string } }) => {
    const code = error?.extensions?.code ?? "error";
    if (options.endless && code !== "unauthorized") return openAgain();
    finish();
    options.onRefused?.(code, error?.message);
  };

  const connect = () => {
    if (stopped) return;
    status("connecting");
    let acknowledged = false;
    const ws = new Impl(liveUrl(options.base, options.params), "graphql-transport-ws");
    socket = ws;
    heard();
    ws.onopen = () => ws.send(JSON.stringify({ type: "connection_init", payload: options.payload ?? {} }));
    ws.onmessage = (event) => {
      // Nothing more is taken from one that is done with.
      if (stopped || socket !== ws) return;
      // Every message counts as a sign of life, the cloud's ping too: a slow connection that is alive is not cut.
      heard();
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      switch (message.type) {
        case "connection_ack":
          acknowledged = true;
          openedAt = Date.now();
          attempt = 0;
          ws.send(JSON.stringify({ type: "subscribe", id: "1", payload: { query: options.query, variables: options.variables ?? {} } }));
          status("live");
          options.onOpen?.();
          break;
        case "ping":
          ws.send(JSON.stringify({ type: "pong" }));
          break;
        case "next":
          if (message.payload.errors?.length) refused(message.payload.errors[0]);
          else options.onData(message.payload.data as T);
          break;
        case "error":
          refused(message.payload[0]);
          break;
        case "complete":
          if (options.endless) {
            openAgain();
            break;
          }
          finish();
          options.onDone?.();
          break;
      }
    };
    ws.onclose = (event) => {
      // One that was done with already, and another opened in its place.
      if (socket !== ws) return;
      socket = null;
      if (stopped) return;
      // Closed before it was accepted, with a protocol refusal: the sign-in was not accepted.
      if (!acknowledged && event.code === 1002) {
        stopped = true;
        status("offline");
        options.onRefused?.("unauthorized");
        return;
      }
      // A chat stream is one subscription: a drop is told, and it is not started again.
      if (options.once) {
        stopped = true;
        status("offline");
        options.onRefused?.("unreachable");
        return;
      }
      later();
    };
    ws.onerror = () => ws.close();
  };

  // While it waits to try again, try now (and from the start of the waits).
  const reconnect = () => {
    if (stopped || !timer) return;
    clearTimeout(timer);
    timer = null;
    attempt = 0;
    connect();
  };

  connect();
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", seen);
  return Object.assign(finish, { reconnect, check });
}
