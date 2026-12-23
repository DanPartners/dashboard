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
 * once, which keeps a quiet shop's channel open (DAN-154).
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

/** Stops the channel for good when called; `reconnect()` tries again now while it is waiting to. */
export type LiveHandle = (() => void) & { reconnect: () => void };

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

  const status = (value: LiveStatus) => options.onStatus?.(value);

  const finish = () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    socket?.close(1000, "done");
  };

  /** Opens it again after a wait, longer each time. */
  const later = () => {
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
    ws.onopen = () => ws.send(JSON.stringify({ type: "connection_init", payload: options.payload ?? {} }));
    ws.onmessage = (event) => {
      // Nothing more is taken from one that is done with.
      if (stopped || socket !== ws) return;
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
  return Object.assign(finish, { reconnect });
}
