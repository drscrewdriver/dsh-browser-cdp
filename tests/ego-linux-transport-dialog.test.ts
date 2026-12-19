/**
 * Issue #50: dialog lifecycle events that arrive on a shim-claimed session
 * (cast pool / cursor watcher) must still reach the harness, while every other
 * event on a claimed session stays private to the shim.
 *
 * The pure router is pinned directly; the message dispatch is pinned through a
 * fake WebSocket so a revert of the `runtime?.onCDPMessage?.(text)` forwarding
 * (or its ordering after the shim callback) turns these tests red.
 */
import { describe, it, expect, afterEach } from "vitest";
import { routeIncomingEvent, connectCdp } from "../runtime/ego-linux/src/transport.mjs";

describe("routeIncomingEvent (issue #50)", () => {
  const claimed = new Set(["SHIM1"]);

  it("routes dialog lifecycle events on a claimed session to shim + harness", () => {
    expect(routeIncomingEvent({ method: "Page.javascriptDialogOpening", sessionId: "SHIM1" }, claimed)).toBe(
      "shim+dialog-forward",
    );
    expect(routeIncomingEvent({ method: "Page.javascriptDialogClosed", sessionId: "SHIM1" }, claimed)).toBe(
      "shim+dialog-forward",
    );
  });

  it("keeps ordinary events on a claimed session private to the shim", () => {
    expect(routeIncomingEvent({ method: "Page.screencastFrame", sessionId: "SHIM1" }, claimed)).toBe("shim");
    expect(routeIncomingEvent({ method: "Runtime.consoleAPICalled", sessionId: "SHIM1" }, claimed)).toBe("shim");
  });

  it("forwards events on unclaimed sessions (and browser-level events) to the harness", () => {
    expect(routeIncomingEvent({ method: "Page.javascriptDialogOpening", sessionId: "HARNESS1" }, claimed)).toBe(
      "forward",
    );
    expect(routeIncomingEvent({ method: "Page.javascriptDialogOpening" }, claimed)).toBe("forward");
  });

  it("marks the shim's own responses as internal, harness responses as forward", () => {
    expect(routeIncomingEvent({ id: 1_000_001, result: {} }, claimed)).toBe("internal");
    expect(routeIncomingEvent({ id: 42, result: {} }, claimed)).toBe("forward");
  });
});

type Listener = (event: { data: string }) => void;

class FakeWebSocket {
  static OPEN = 1;
  static instances: FakeWebSocket[] = [];
  readyState = 0;
  binaryType = "";
  private listeners = new Map<string, Listener[]>();

  constructor(public url: string) {
    FakeWebSocket.instances.push(this);
    queueMicrotask(() => this.emit("open", { data: "" }));
  }

  addEventListener(type: string, fn: Listener) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }

  send(_payload: string) {
    // Requests are not exercised here; responses are pushed with emit().
  }

  close() {
    this.readyState = 3;
  }

  emit(type: string, event: { data: string }) {
    for (const fn of [...(this.listeners.get(type) ?? [])]) fn(event);
  }
}

describe("connectCdp message dispatch (issue #50)", () => {
  const originalWebSocket = globalThis.WebSocket;

  afterEach(() => {
    (globalThis as { WebSocket?: unknown }).WebSocket = originalWebSocket;
    FakeWebSocket.instances = [];
  });

  async function connect() {
    (globalThis as { WebSocket?: unknown }).WebSocket = FakeWebSocket;
    const transport = await connectCdp("ws://127.0.0.1:1/fake");
    const order: string[] = [];
    const harnessMessages: string[] = [];
    transport.bind({
      onCDPMessage: (text: string) => {
        order.push("harness");
        harnessMessages.push(text);
      },
    });
    transport.claimSession("SHIM1");
    const socket = FakeWebSocket.instances.at(-1)!;
    const push = (payload: Record<string, unknown>) => socket.emit("message", { data: JSON.stringify(payload) });
    return { transport, order, harnessMessages, push };
  }

  it("delivers a dialog opening on a claimed session to the shim callback first, then the harness", async () => {
    const { transport, order, harnessMessages, push } = await connect();
    transport.onShimEvent("Page.javascriptDialogOpening", (params, sessionId) => {
      order.push(`shim:${sessionId}:${String(params.message)}`);
    });

    push({
      method: "Page.javascriptDialogOpening",
      sessionId: "SHIM1",
      params: { type: "alert", message: "I am a JS Alert" },
    });

    expect(order).toEqual(["shim:SHIM1:I am a JS Alert", "harness"]);
    expect(harnessMessages).toHaveLength(1);
    expect(JSON.parse(harnessMessages[0]!)).toMatchObject({
      method: "Page.javascriptDialogOpening",
      sessionId: "SHIM1",
    });
    transport.close();
  });

  it("delivers a dialog closed on a claimed session to the shim callback and the harness", async () => {
    const { transport, harnessMessages, push } = await connect();
    const shimSeen: string[] = [];
    transport.onShimEvent("Page.javascriptDialogClosed", (_params, sessionId) => {
      shimSeen.push(String(sessionId));
    });

    push({ method: "Page.javascriptDialogClosed", sessionId: "SHIM1", params: {} });

    expect(shimSeen).toEqual(["SHIM1"]);
    expect(harnessMessages).toHaveLength(1);
    expect(JSON.parse(harnessMessages[0]!)).toMatchObject({ method: "Page.javascriptDialogClosed" });
    transport.close();
  });

  it("does NOT forward ordinary events on a claimed session (screencast stays private)", async () => {
    const { transport, harnessMessages, push } = await connect();
    const frames: number[] = [];
    transport.onShimEvent("Page.screencastFrame", () => frames.push(1));

    push({ method: "Page.screencastFrame", sessionId: "SHIM1", params: { data: "AAAA" } });

    expect(frames).toEqual([1]);
    expect(harnessMessages).toHaveLength(0);
    transport.close();
  });

  it("forwards an unclaimed session's dialog event to the harness without touching shim callbacks", async () => {
    const { transport, harnessMessages, push } = await connect();
    let shimCalls = 0;
    transport.onShimEvent("Page.javascriptDialogOpening", () => {
      shimCalls += 1;
    });

    push({ method: "Page.javascriptDialogOpening", sessionId: "HARNESS1", params: { message: "hi" } });

    expect(shimCalls).toBe(0);
    expect(harnessMessages).toHaveLength(1);
    expect(JSON.parse(harnessMessages[0]!)).toMatchObject({ sessionId: "HARNESS1" });
    transport.close();
  });
});
