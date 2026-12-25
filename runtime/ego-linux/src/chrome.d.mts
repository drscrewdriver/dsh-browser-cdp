// [local patch, see runtime/PATCHES.md] Type declarations for the one function
// tests/launcher-claim.test.ts drives directly. Declarations only — no runtime
// behaviour lives here.

export interface BrowserEndpoint {
  port?: number;
  wsUrl: string;
  launched: boolean;
}

export function probeManagedLauncherPort(): Promise<{ port: number; wsUrl: string } | null>;

export function ensureBrowser(options?: { headless?: boolean }): Promise<BrowserEndpoint>;

export function launchFlagsForPlatform(platform?: string): string[];

export function matchProfileOwner(commandLine: string, profileDir: string): boolean;

export function headlessUserAgent(
  binary: string,
  platform?: string,
  probe?: (binary: string) => Promise<number | null> | number | null,
): Promise<string | null>;

export function chromeMajorFromVersionOutput(text: string): number | null;
