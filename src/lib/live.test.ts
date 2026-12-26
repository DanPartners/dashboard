import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { live, liveUrl } from "./live";

/** A stand-in WebSocket that records what is sent and lets a test play the server. */
class FakeSocket {
  static all: FakeSocket[] = [];
  sent: Record<string, unknown>[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(
    readonly url: string,
    readonly protocol: string,
  ) {
    FakeSocket.all.push(this);
  }
  send(text: string) {
    this.sent.push(JSON.parse(text) as Record<string, unknown>);
  }
  close() {
    this.onclose?.({ code: 1000 });
  }
  server(message: Record<string, unknown>) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
}

function start(overrides: Partial<Parameters<typeof live>[0]> = {}) {
  FakeSocket.all = [];
  const events = { data: [] as unknown[], opened: 0, done: 0, refused: [] as string[] };
  const stop = live({
    base: "https://api.shop.example/",
    payload: { token: "t" },
    query: "subscription { x }",
    onData: (data) => events.data.push(data),
    onOpen: () => (events.opened += 1),
    onDone: () => (events.done += 1),
    onRefused: (code) => events.refused.push(code),
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
    ...overrides,
  });
  return { events, stop, socket: () => FakeSocket.all[FakeSocket.all.length - 1] };
}

describe("live channel", () => {
  it("connects with the protocol, signs in, then subscribes", () => {
    const { events, socket } = start();
    expect(socket().url).toBe("wss://api.shop.example/graphql/ws");
    expect(socket().protocol).toBe("graphql-transport-ws");
    socket().onopen?.();
    expect(socket().sent[0]).toEqual({ type: "connection_init", payload: { token: "t" } });
    socket().server({ type: "connection_ack" });
    expect(socket().sent[1]).toMatchObject({ type: "subscribe", id: "1", payload: { query: "subscription { x }" } });
    expect(events.opened).toBe(1);
    socket().server({ type: "next", id: "1", payload: { data: { x: 1 } } });
    socket().server({ type: "ping" });
    expect(socket().sent[2]).toEqual({ type: "pong" });
    expect(events.data).toEqual([{ x: 1 }]);
  });

  it("reconnects after a drop and opens again, so the page can resync", () => {
    vi.useFakeTimers();
    const { events, socket } = start();
    socket().onopen?.();
    socket().server({ type: "connection_ack" });
    socket().onclose?.({ code: 1006 });
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(20_000);
    expect(FakeSocket.all).toHaveLength(2);
    socket().onopen?.();
    socket().server({ type: "connection_ack" });
    expect(events.opened).toBe(2);
    vi.useRealTimers();
  });

  it("tries again at once when asked while it waits, and not while it is open (DAN-154)", () => {
    vi.useFakeTimers();
    const { stop, socket } = start();
    socket().onopen?.();
    socket().server({ type: "connection_ack" });
    stop.reconnect();
    expect(FakeSocket.all).toHaveLength(1);
    socket().onclose?.({ code: 1006 });
    stop.reconnect();
    expect(FakeSocket.all).toHaveLength(2);
    // The wait it skipped does not open a third.
    vi.advanceTimersByTime(20_000);
    expect(FakeSocket.all).toHaveLength(2);
    stop();
    socket().onclose?.({ code: 1006 });
    stop.reconnect();
    expect(FakeSocket.all).toHaveLength(2);
    vi.useRealTimers();
  });

  it("stops for good on a refused sign-in, an error or a finished subscription", () => {
    vi.useFakeTimers();
    const refused = start();
    refused.socket().onopen?.();
    refused.socket().onclose?.({ code: 1002 });
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(refused.events.refused).toEqual(["unauthorized"]);

    const errored = start();
    errored.socket().server({ type: "connection_ack" });
    errored.socket().server({ type: "next", id: "1", payload: { errors: [{ extensions: { code: "not_found" } }] } });
    expect(errored.events.refused).toEqual(["not_found"]);

    const done = start();
    done.socket().server({ type: "connection_ack" });
    done.socket().server({ type: "complete", id: "1" });
    vi.advanceTimersByTime(60_000);
    expect(done.events.done).toBe(1);
    expect(FakeSocket.all).toHaveLength(1);
    vi.useRealTimers();
  });

  describe("a subscription with no end of its own: the shop's (DAN-256)", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    /** A minute passes, with the cloud's sign of life every 20 seconds: a silent connection is another matter (DAN-266). */
    function hold() {
      for (let pings = 0; pings < 3; pings += 1) {
        vi.advanceTimersByTime(20_000);
        FakeSocket.all.at(-1)?.server({ type: "ping" });
      }
    }

    /** The shop's channel, open. */
    function shop() {
      const statuses: string[] = [];
      const started = start({ endless: true, onStatus: (status) => statuses.push(status) });
      const accept = () => {
        started.socket().onopen?.();
        started.socket().server({ type: "connection_ack" });
      };
      accept();
      return { ...started, accept, statuses };
    }

    it("is opened again at once when the cloud ends it without a reason, and loads the shop again", () => {
      const { events, socket, accept, statuses } = shop();
      hold();
      const first = socket();
      first.server({ type: "complete", id: "1" });
      expect(FakeSocket.all).toHaveLength(2);
      expect(events.done).toBe(0);
      // Not shown as connected until it is.
      expect(statuses.at(-1)).toBe("connecting");
      accept();
      expect(statuses.at(-1)).toBe("live");
      expect(events.opened).toBe(2);
      // The first is done with: what it still says, and its close, change nothing.
      first.server({ type: "next", id: "1", payload: { data: { x: "late" } } });
      first.server({ type: "complete", id: "1" });
      first.onclose?.({ code: 1006 });
      hold();
      expect(FakeSocket.all).toHaveLength(2);
      expect(events.data).toEqual([]);
    });

    it("leads to the refusal when the sign-in has ended: said on the channel, or as it is opened again", () => {
      const told = shop();
      hold();
      told.socket().server({ type: "next", id: "1", payload: { data: null, errors: [{ message: "Sign in again.", extensions: { code: "unauthorized" } }] } });
      told.socket().server({ type: "complete", id: "1" });
      hold();
      expect(told.events.refused).toEqual(["unauthorized"]);
      expect(FakeSocket.all).toHaveLength(1);

      // A cloud that only ends it: the next one is refused.
      const ended = shop();
      hold();
      ended.socket().server({ type: "complete", id: "1" });
      ended.socket().onopen?.();
      ended.socket().onclose?.({ code: 1002 });
      hold();
      expect(ended.events.refused).toEqual(["unauthorized"]);
      expect(FakeSocket.all).toHaveLength(2);
    });

    it("waits longer each time when it ends as soon as it opens, and says it is not connected", () => {
      const { events, socket, accept, statuses } = shop();
      /** How long until the next one is opened. */
      const wait = () => {
        const before = FakeSocket.all.length;
        let ms = 0;
        while (FakeSocket.all.length === before && ms < 60_000) {
          vi.advanceTimersByTime(100);
          ms += 100;
        }
        return ms;
      };
      const waits: number[] = [];
      for (let time = 0; time < 5; time += 1) {
        socket().server({ type: "complete", id: "1" });
        expect(statuses.at(-1)).toBe("offline");
        waits.push(wait());
        accept();
      }
      expect(waits[0]).toBeGreaterThanOrEqual(700);
      expect(waits[0]).toBeLessThanOrEqual(1_300);
      expect(waits[4]).toBeGreaterThan(waits[0] * 4);
      expect(Math.max(...waits)).toBeLessThan(20_000);
      // Once one has held, the next end is a first one again.
      hold();
      const before = FakeSocket.all.length;
      socket().server({ type: "complete", id: "1" });
      expect(FakeSocket.all).toHaveLength(before + 1);
      expect(events.refused).toEqual([]);
    });

    it("is opened again when the cloud refuses it for anything but the sign-in", () => {
      const { events, socket } = shop();
      hold();
      socket().server({ type: "error", id: "1", payload: [{ message: "Something went wrong.", extensions: { code: "internal" } }] });
      expect(FakeSocket.all).toHaveLength(2);
      expect(events.refused).toEqual([]);
    });
  });

  it("does not reconnect a one-off stream after a drop", () => {
    vi.useFakeTimers();
    const { events } = start({ once: true });
    const first = FakeSocket.all.at(-1)!;
    first.onopen?.();
    first.server({ type: "connection_ack" });
    first.onclose?.({ code: 1006 });
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(events.refused).toEqual(["unreachable"]);
    vi.useRealTimers();
  });

  describe("a connection that goes silent (DAN-266)", () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it("is dropped after 45 seconds with nothing, opened again at once, and its late words are ignored", () => {
      const statuses: string[] = [];
      const { events } = start({ endless: true, onStatus: (status) => statuses.push(status) });
      const first = FakeSocket.all[0];
      first.onopen?.();
      first.server({ type: "connection_ack" });
      first.server({ type: "next", id: "1", payload: { data: { x: 1 } } });
      vi.advanceTimersByTime(44_999);
      expect(FakeSocket.all).toHaveLength(1);
      vi.advanceTimersByTime(1);
      expect(FakeSocket.all).toHaveLength(2);
      expect(statuses.at(-1)).toBe("connecting");
      // The old connection answers once more after the new one is open.
      const second = FakeSocket.all[1];
      second.onopen?.();
      second.server({ type: "connection_ack" });
      first.server({ type: "next", id: "1", payload: { data: { x: 2 } } });
      first.onclose?.({ code: 1006 });
      expect(events.data).toEqual([{ x: 1 }]);
      expect(events.opened).toBe(2);
      expect(FakeSocket.all).toHaveLength(2);
      expect(statuses.at(-1)).toBe("live");
    });

    it("is not cut while anything comes, the cloud's sign of life too", () => {
      start({ endless: true });
      const first = FakeSocket.all[0];
      first.onopen?.();
      first.server({ type: "connection_ack" });
      for (let i = 0; i < 10; i += 1) {
        vi.advanceTimersByTime(20_000);
        first.server({ type: "ping" });
      }
      expect(FakeSocket.all).toHaveLength(1);
    });

    it("is tried again when it never opens: a network that lets nothing live through", () => {
      start({ endless: true });
      vi.advanceTimersByTime(45_000);
      expect(FakeSocket.all).toHaveLength(2);
    });

    it("is noticed when the page comes back into view after sleep", () => {
      const { stop } = start({ endless: true });
      const first = FakeSocket.all[0];
      first.onopen?.();
      first.server({ type: "connection_ack" });
      stop.check();
      expect(FakeSocket.all).toHaveLength(1);
      // The tablet slept: its timers did not run, the clock did.
      vi.setSystemTime(Date.now() + 5 * 60_000);
      stop.check();
      expect(FakeSocket.all).toHaveLength(2);
    });

    it("ends a one-off stream as a drop does, and does not start it again", () => {
      const { events } = start({ once: true });
      FakeSocket.all[0].onopen?.();
      FakeSocket.all[0].server({ type: "connection_ack" });
      vi.advanceTimersByTime(45_000);
      expect(events.refused).toEqual(["unreachable"]);
      vi.advanceTimersByTime(60_000);
      expect(FakeSocket.all).toHaveLength(1);
    });
  });

  it("turns an http address into a ws one", () => {
    expect(liveUrl("http://192.168.1.20:2283")).toBe("ws://192.168.1.20:2283/graphql/ws");
    expect(liveUrl("https://shop.example/dan/")).toBe("wss://shop.example/dan/graphql/ws");
  });
});
