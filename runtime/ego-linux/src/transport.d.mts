// [local patch, see runtime/PATCHES.md] Type declarations for the transport test
// seam added for issue #50 (routeIncomingEvent). Declarations only — no runtime
// behaviour lives here.

export type IncomingRoute = "internal" | "shim" | "shim+dialog-forward" | "forward";

export function routeIncomingEvent(
  data:
    | { id?: number; method?: string; sessionId?: string; result?: unknown; error?: unknown }
    | null
    | undefined,
  shimSessions: Set<string>,
): IncomingRoute;

export interface CdpTransport {
  sendRaw(payload: string): void;
  setDownloadContext(resolver: () => string | null | undefined): void;
  activeHint(): string | null;
  attachedHint(): string | null;
  watchMouse(handler: (params: Record<string, unknown>) => void): void;
  watchKeys(handler: (params: Record<string, unknown>) => void): void;
  claimSession(sessionId: string): void;
  releaseSession(sessionId: string): void;
  onShimEvent(
    method: string,
    handler: (params: Record<string, unknown>, sessionId?: string) => void,
  ): void;
  watchViewport(handler: (params: Record<string, unknown>) => void): void;
  watchNavigation(handler: (url: string) => void): void;
  call(
    method: string,
    params?: Record<string, unknown>,
    sessionId?: string,
  ): Promise<Record<string, unknown>>;
  bind(egoRuntime: { onCDPMessage?: (text: string) => void } | null): void;
  close(): void;
}

export function connectCdp(wsUrl: string): Promise<CdpTransport>;
