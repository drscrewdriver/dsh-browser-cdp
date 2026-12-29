import { describe, it, expect, vi } from "vitest";
import type { EgoContext } from "../src/types.ts";

/**
 * HTTP 面与门控解耦（R4）。
 *
 * 隔离只能发生在**工具注入面**：`/api/bcdp/*`、`/bcdp/api/*` 与 spaces 路由
 * 必须与门控/工具面装配无关地注册。历史故障是「门控装配抛错 → apply() 失败 →
 * webServer inject 根本没跑到 → 回环 server 上没有这些路由 → Electron 渲染端
 * 404（面板空白、设置页读不到）」。这里用可控的失败注入把那条路钉死。
 */
const initCastServer = vi.fn();

vi.mock("../src/cast-server.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/cast-server.ts")>();
  return {
    ...actual,
    initCastServer: (...args: unknown[]) => {
      initCastServer(...args);
    },
  };
});

const { apply } = await import("../src/index.ts");
const cast = await import("../src/cast-server.ts");
const gateway = await import("../src/gateway.ts");
const { makeHarness } = await import("./_mount-harness.ts");

const fakeWctx = () => ({ server: {}, router: {}, get: () => undefined }) as never;

/** 挂载并在 webServer 立即可用时同步触发回调（宿主的最坏时序）。 */
const mountWithWeb = (config: Record<string, unknown>, opts: { failRegister?: boolean; failInject?: boolean } = {}) => {
  const h = makeHarness();
  const inner = h.ctx.tools.register;
  h.ctx.tools.register = ((tool: never, options?: never) => {
    if (opts.failRegister) throw new Error("injected tool registration failure");
    return inner(tool, options);
  }) as typeof h.ctx.tools.register;
  h.ctx.inject = (deps: readonly string[], cb: (sctx: EgoContext) => void) => {
    if (opts.failInject) throw new Error("injected webServer inject failure");
    expect(deps).toEqual(["webServer"]);
    cb(fakeWctx());
  };
  apply(h.ctx, config as never);
  return h;
};

describe("the HTTP surface survives a broken tool gate", () => {
  it("the cast server is installed even when every tool registration throws", () => {
    initCastServer.mockClear();
    const h = mountWithWeb({ toolInjection: "lazy" }, { failRegister: true });
    // 工具面整段降级（一条 warn），但 apply() 没有抛。
    expect(h.warns.some((w) => w.includes("tool surface assembly degraded"))).toBe(true);
    expect(h.registered).toEqual([]);
    // HTTP 面照样装上——这就是 404 不再发生的保证。
    expect(initCastServer).toHaveBeenCalledTimes(1);
  });

  it("the cast server is installed on a healthy mount too", () => {
    initCastServer.mockClear();
    mountWithWeb({ toolInjection: "lazy" });
    expect(initCastServer).toHaveBeenCalledTimes(1);
  });

  it("a failing webServer inject is a warning, not a mount failure", () => {
    const h = mountWithWeb({ toolInjection: "lazy" }, { failInject: true });
    expect(h.warns.some((w) => w.includes("webServer inject unavailable"))).toBe(true);
    expect(h.registered.length).toBe(39);
  });
});

describe("route tables are gate-independent", () => {
  it("the spaces / hello / health routes are exported constants (always registered)", () => {
    // 路由名是静态常量：只要插件挂上，它们就存在，与隔离状态无关。
    expect(cast.EGO_SPACES_ROUTE).toBe("/api/bcdp/spaces");
    expect(cast.EGO_HELLO_ROUTE).toBe("/api/bcdp/hello");
    expect(cast.EGO_HEALTH_ROUTE).toBe("/api/bcdp/health");
  });

  it("the gateway installer still exists and is gate-independent", () => {
    // /bcdp/api/<method> 的全部方法都挂在同一个注册函数上；它由 webServer
    // inject 调用，与工具门控没有任何共享状态。
    expect(typeof gateway.registerEgoBrowserGateway).toBe("function");
    expect(typeof gateway.isWritableConfigKey).toBe("function");
  });
});
