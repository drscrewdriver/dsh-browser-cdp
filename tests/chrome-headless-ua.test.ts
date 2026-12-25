import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { headlessUserAgent, chromeMajorFromVersionOutput } from "../runtime/ego-linux/src/chrome.mjs";

const cleanup: string[] = [];
afterEach(async () => { for (const dir of cleanup.splice(0)) await rm(dir, { recursive: true, force: true }); });

async function fakeBinary(versions: string[]): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "chrome-ua-"));
  cleanup.push(dir);
  for (const version of versions) await mkdir(join(dir, version));
  return join(dir, process.platform === "win32" ? "chrome.exe" : "chrome");
}

describe("headlessUserAgent (headless fingerprint regression)", () => {
  it("uses the real platform and the newest installed Chrome major", async () => {
    const binary = await fakeBinary(["152.0.0.0", "159.0.8154.113", "not-a-version"]);
    expect(await headlessUserAgent(binary, "win32")).toContain("Windows NT 10.0; Win64; x64");
    expect(await headlessUserAgent(binary, "win32")).toContain("Chrome/159.0.0.0 Safari/537.36");
    expect(await headlessUserAgent(binary, "darwin")).toContain("Macintosh; Intel Mac OS X 10_15_7");
    expect(await headlessUserAgent(binary, "linux")).toContain("X11; Linux x86_64");
  });

  it("asks the binary for its version when no version directory sits beside it", async () => {
    // macOS (.app/Contents/MacOS) and Linux (/usr/bin symlink) have no
    // sibling version directories; falling back to the native UA there would
    // bring back "HeadlessChrome/…".
    const binary = await fakeBinary([]);
    const seen: string[] = [];
    const probe = async (bin: string) => { seen.push(bin); return 159; };
    expect(await headlessUserAgent(binary, "darwin", probe)).toBe(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
    );
    expect(await headlessUserAgent(binary, "linux", probe)).toContain("X11; Linux x86_64");
    expect(await headlessUserAgent(binary, "linux", probe)).toContain("Chrome/159.0.0.0");
    expect(seen).toEqual([binary, binary, binary]);
  });

  it("does not run the probe when the version directory already answered", async () => {
    const binary = await fakeBinary(["159.0.8154.113"]);
    let probed = false;
    const probe = async () => { probed = true; return 152; };
    expect(await headlessUserAgent(binary, "linux", probe)).toContain("Chrome/159.0.0.0");
    expect(probed).toBe(false);
  });

  it("returns null when neither the version directories nor the probe yield a major", async () => {
    const dir = await mkdtemp(join(tmpdir(), "chrome-ua-"));
    cleanup.push(dir);
    expect(await headlessUserAgent(join(dir, "chrome"), "win32", async () => null)).toBeNull();
    // The default probe on a missing binary must resolve null, never throw.
    expect(await headlessUserAgent(join(dir, "missing-chrome"), "win32")).toBeNull();
  });

  it("parses the major version from `chrome --version` output", () => {
    expect(chromeMajorFromVersionOutput("Google Chrome 159.0.8154.113 \n")).toBe(159);
    expect(chromeMajorFromVersionOutput("Chromium 140.0.7339.80\n")).toBe(140);
    expect(chromeMajorFromVersionOutput("Chromium 123.0.6312.105 snap")).toBe(123);
    expect(chromeMajorFromVersionOutput("")).toBeNull();
    expect(chromeMajorFromVersionOutput("unknown")).toBeNull();
  });

  it("passes the derived UA to headless only and masks AutomationControlled in every window form", async () => {
    const src = await readFile(new URL("../runtime/ego-linux/src/chrome.mjs", import.meta.url), "utf8");
    expect(src).not.toContain("Chrome/152.0.0.0");
    expect(src).toContain("...(headlessUA ? [`--user-agent=${headlessUA}`] : [])");
    const flagAt = src.indexOf("\"--disable-blink-features=AutomationControlled\"");
    const profileAt = src.indexOf("${PROFILE_FLAG}${PROFILE_DIR}");
    const headlessAt = src.indexOf("\"--headless=new\"");
    expect(flagAt).toBeGreaterThan(-1);
    expect(flagAt).toBeLessThan(profileAt);
    expect(profileAt).toBeLessThan(headlessAt);
  });
});
