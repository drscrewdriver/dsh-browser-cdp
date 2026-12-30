// Shared structural types for native-dialog-owner.ts (kept separate so the owner logic stays import-free).
export interface ResolveOwnerPidInput {
  link: { kind?: string; endpoint?: string } | null
  attach?: { wsUrl?: string; endpoint?: string } | null
  listenerPid?: ((port: number) => number | null) | null
  record?: { pid?: number; port?: number } | null
  /** ego-cli runtime's own browser.json record (pid/port of the browser it launched). */
  runtimeRecord?: { pid?: number; port?: number } | null
}
