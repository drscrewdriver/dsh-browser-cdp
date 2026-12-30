/**
 * Harness-level contract for issue #28 (bcdp dialogs in the triggering call).
 *
 * No real browser: a fake `globalThis.ego` bridge answers the CDP commands the
 * vendored harness sends and injects `Page.javascriptDialogOpening` for the
 * input dispatch that opens a dialog. The dispatch then times out exactly like
 * it does in a real wedged-for-a-moment page, which is the state the fix has to
 * turn into a settled dialog.
 *
 * Revert guard: restoring `dispatchError = error` in click()/press() must make
 * the two dialog cases fail (they would throw the dispatch timeout again).
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

type SentCdp = {
  id: number;
  method: string;
  params: Record<string, unknown>;
  sessionId?: string;
};

type FakeOptions = {
  /** Which input dispatch opens the dialog. */
  opensOn?: "mousePressed" | "keyDown" | "runtimeEvaluate";
  /** false = the page never shows a dialog (plain timeout path). */
  dialog?: boolean;
  dialogParams?: Record<string, unknown>;
  /**
   * Issue #50: when the dialog opens, advance Date.now() past SESSION_TTL_MS
   * and report a different active tab (a popup/new tab appeared on the click).
   * That is the state in which ensureSession() used to re-attach mid-dialog.
   */
  dialogSkewMs?: number;
  /** Make Page.handleJavaScriptDialog fail with this error text. */
  handleError?: string;
};

const TABS = [{ targetId: "T1", url: "https://example.test/", title: "t", active: true }];

function installFakeEgo(options: FakeOptions = {}) {
  const opensOn = options.opensOn ?? "mousePressed";
  const withDialog = options.dialog !== false;
  const dialogParams = options.dialogParams ?? {
    type: "confirm",
    message: "确认？",
    defaultPrompt: "",
  };
  const sent: SentCdp[] = [];
  const handled: Record<string, unknown>[] = [];
  const ego: Record<string, unknown> = {};
  let attachCount = 0;
  let shifted = false;
  let clockOffset = 0;
  let pendingDialogTriggerId: number | null = null;
  const realNow = Date.now;
  if (options.dialogSkewMs !== undefined) {
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + clockOffset);
  }

  const deliver = (payload: unknown) => {
    (ego.onCDPMessage as ((raw: string) => void) | undefined)?.(JSON.stringify(payload));
  };
  const respond = (id: number, result: unknown) => deliver({ id, result });

  ego.listTabs = async () => ({
    tabs: shifted
      ? [{ ...TABS[0], active: false }, { targetId: "T2", url: "https://example.test/two", title: "t2", active: true }]
      : TABS,
  });

  ego.sendCDPMessage = (raw: string) => {
    const msg = JSON.parse(raw) as SentCdp;
    sent.push(msg);
    switch (msg.method) {
      case "Target.attachToTarget":
        attachCount += 1;
        respond(msg.id, { sessionId: `S${attachCount}` });
        return;
      case "Page.enable":
      case "Network.enable":
        respond(msg.id, {});
        return;
      case "Page.handleJavaScriptDialog":
        handled.push(msg.params);
        if (options.handleError !== undefined) {
          deliver({ id: msg.id, error: { message: options.handleError } });
        } else {
          respond(msg.id, {});
          // Settled: the page is responsive again and no extra tab is active.
          clockOffset = 0;
          shifted = false;
        }
        if (pendingDialogTriggerId !== null) {
          const triggerId = pendingDialogTriggerId;
          pendingDialogTriggerId = null;
          // Once the dialog is answered the blocked Runtime.evaluate resumes.
          deliver({ id: triggerId, result: { result: { type: "string", value: "settled" } } });
        }
        return;
      case "Runtime.evaluate": {
        const expression = String(msg.params.expression ?? "");
        if (options.opensOn === "runtimeEvaluate" && expression.includes("triggerDialog")) {
          pendingDialogTriggerId = msg.id;
          deliver({
            method: "Page.javascriptDialogOpening",
            sessionId: msg.sessionId ?? "S1",
            params: dialogParams,
          });
          return;
        }
        // page.info() reads the DOM; the input probes read their own marker.
        const value = expression.includes("document.documentElement")
          ? JSON.stringify({
              url: "https://example.test/",
              title: "t",
              w: 800,
              h: 600,
              sx: 0,
              sy: 0,
              pw: 800,
              ph: 600,
            })
          : true;
        respond(msg.id, { result: { type: "object", value } });
        return;
      }
      case "Input.dispatchMouseEvent":
      case "Input.dispatchKeyEvent": {
        if (!withDialog) return; // never answer: reproduces the bare timeout
        const opens =
          opensOn === "mousePressed" ? msg.params.type === "mousePressed" : msg.params.type === "keyDown";
        if (!opens) {
          respond(msg.id, {});
          return;
        }
        // The dialog opens inside the dispatch: the command never answers, and
        // the event arrives on the session that enabled Page.
        deliver({
          method: "Page.javascriptDialogOpening",
          sessionId: msg.sessionId ?? "S1",
          params: dialogParams,
        });
        if (options.dialogSkewMs !== undefined) {
          clockOffset = options.dialogSkewMs;
          shifted = true;
        }
        return;
      }
      default:
        respond(msg.id, {});
    }
  };

  (globalThis as { ego?: unknown }).ego = ego;
  return { ego, sent, handled };
}

// The vendored harness replaces `globalThis.fetch` with its own bridge helper as
// a module side effect, so importing it a SECOND time in one process dies on
// `globalThis.fetch?.bind`. Each test re-imports the harness to pin a different
// BCDP_DIALOG_POLICY, so the native fetch is restored before every load.
const nativeFetch = globalThis.fetch;

async function loadHarness() {
  (globalThis as { fetch?: unknown }).fetch = nativeFetch;
  vi.resetModules();
  return (await import("../runtime/ego-browser/dist/out/index.js")) as unknown as {
    click: (target: [number, number], options?: Record<string, unknown>) => Promise<void>;
    press: (combo: string) => Promise<void>;
    pageInfo: () => Promise<Record<string, unknown>>;
    evaluate: (expression: string) => Promise<unknown>;
  };
}

const originalPolicy = process.env.BCDP_DIALOG_POLICY;
const originalText = process.env.BCDP_DIALOG_TEXT;

beforeEach(() => {
  delete process.env.BCDP_DIALOG_POLICY;
  delete process.env.BCDP_DIALOG_TEXT;
});

afterEach(() => {
  if (originalPolicy === undefined) delete process.env.BCDP_DIALOG_POLICY;
  else process.env.BCDP_DIALOG_POLICY = originalPolicy;
  if (originalText === undefined) delete process.env.BCDP_DIALOG_TEXT;
  else process.env.BCDP_DIALOG_TEXT = originalText;
  delete (globalThis as { ego?: unknown }).ego;
  vi.restoreAllMocks();
});

describe("click() settles the dialog it triggers", () => {
  it("does not throw, dismisses by default, and reports page.lastDialog", async () => {
    const fake = installFakeEgo();
    const harness = await loadHarness();

    await expect(harness.click([10, 10])).resolves.toBeUndefined();

    expect(fake.handled).toHaveLength(1);
    expect(fake.handled[0]).toEqual({ accept: false });

    const info = await harness.pageInfo();
    expect(info.lastDialog).toEqual({
      type: "confirm",
      message: "确认？",
      accept: false,
      handled: true,
    });
    // Reported once: a second page.info() in the same process must not repeat it.
    const again = await harness.pageInfo();
    expect(again.lastDialog).toBe(undefined);
    expect(again.url).toBe("https://example.test/");
  });

  it("accepts instead when BCDP_DIALOG_POLICY=accept (prompt text included)", async () => {
    process.env.BCDP_DIALOG_POLICY = "accept";
    process.env.BCDP_DIALOG_TEXT = "ok";
    const fake = installFakeEgo({
      dialogParams: { type: "prompt", message: "name?", defaultPrompt: "" },
    });
    const harness = await loadHarness();

    await expect(harness.click([10, 10])).resolves.toBeUndefined();

    expect(fake.handled[0]).toEqual({ accept: true, promptText: "ok" });
    const info = await harness.pageInfo();
    expect(info.lastDialog).toEqual({
      type: "prompt",
      message: "name?",
      accept: true,
      handled: true,
      promptText: "ok",
    });
  });

  it("still throws the dispatch timeout when no dialog opened (revert guard)", async () => {
    installFakeEgo({ dialog: false });
    const harness = await loadHarness();

    await expect(harness.click([10, 10])).rejects.toThrow(
      "CDP request timed out: Input.dispatchMouseEvent",
    );
  });
});

describe("press() settles the dialog it triggers", () => {
  it("Enter submitting a page that calls confirm() does not throw", async () => {
    const fake = installFakeEgo({ opensOn: "keyDown" });
    const harness = await loadHarness();

    await expect(harness.press("Enter")).resolves.toBeUndefined();
    expect(fake.handled).toHaveLength(1);
    expect(fake.handled[0]).toEqual({ accept: false });

    const info = await harness.pageInfo();
    expect(info.lastDialog).toMatchObject({ type: "confirm", handled: true, accept: false });
  });
});

describe("settle answers on the event's session (issue #50)", () => {
  it("uses the event sessionId explicitly and never re-attaches past the session TTL", async () => {
    // The dialog opens ~1s before settle runs; the clock is pushed past the 2s
    // session TTL and a new tab is now active. Without an explicit sessionId the
    // handle goes through ensureSession(), which re-attaches to the new target
    // (and in real Chrome its Page.enable then hangs on the open dialog).
    const fake = installFakeEgo({ dialogSkewMs: 2500 });
    const harness = await loadHarness();

    await expect(harness.click([10, 10])).resolves.toBeUndefined();

    const attachCalls = fake.sent.filter((m) => m.method === "Target.attachToTarget");
    expect(attachCalls).toHaveLength(1);
    const handleCalls = fake.sent.filter((m) => m.method === "Page.handleJavaScriptDialog");
    expect(handleCalls).toHaveLength(1);
    expect(handleCalls[0]!.sessionId).toBe("S1");
    expect(fake.handled[0]).toEqual({ accept: false });
  });

  it("reuses the current session while a dialog is pending, even past the TTL", async () => {
    // The handle fails for a non-"no dialog" reason, so the dialog stays pending
    // and the click probe afterwards asks for a session again. The pending dialog
    // must pin the existing session: no second Target.attachToTarget.
    const fake = installFakeEgo({
      dialogSkewMs: 2500,
      handleError: "Internal error while handling dialog",
    });
    const harness = await loadHarness();

    await expect(harness.click([10, 10])).rejects.toThrow(
      "CDP request timed out: Input.dispatchMouseEvent",
    );

    const attachCalls = fake.sent.filter((m) => m.method === "Target.attachToTarget");
    expect(attachCalls).toHaveLength(1);
    expect(fake.handled).toHaveLength(1);
  });
});

describe("Runtime.evaluate-triggered dialogs auto-settle (bcdp_js / wait / navigate)", () => {
  it("an alert inside evaluate resolves the blocked evaluation and records lastDialog", async () => {
    const fake = installFakeEgo({
      opensOn: "runtimeEvaluate",
      dialogParams: { type: "alert", message: "hello from page", defaultPrompt: "" },
    });
    const harness = await loadHarness();

    await expect(harness.evaluate("triggerDialog()")).resolves.toBe("settled");
    expect(fake.handled).toHaveLength(1);
    expect(fake.handled[0]).toEqual({ accept: false });
    const handles = fake.sent.filter((m) => m.method === "Page.handleJavaScriptDialog");
    expect(handles).toHaveLength(1);
    expect(handles[0]!.sessionId).toBe("S1");
    const info = await harness.pageInfo();
    expect(info.lastDialog).toEqual({ type: "alert", message: "hello from page", accept: false, handled: true });
  });

  it("an accepted prompt uses the env policy/text even when opened by evaluate", async () => {
    process.env.BCDP_DIALOG_POLICY = "accept";
    process.env.BCDP_DIALOG_TEXT = "blue whale";
    const fake = installFakeEgo({
      opensOn: "runtimeEvaluate",
      dialogParams: { type: "prompt", message: "name?", defaultPrompt: "" },
    });
    const harness = await loadHarness();

    await expect(harness.evaluate("triggerDialog()")).resolves.toBe("settled");
    expect(fake.handled[0]).toEqual({ accept: true, promptText: "blue whale" });
    const info = await harness.pageInfo();
    expect(info.lastDialog).toEqual({ type: "prompt", message: "name?", accept: true, handled: true, promptText: "blue whale" });
  });
});
