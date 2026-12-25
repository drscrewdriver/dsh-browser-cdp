import { describe, it, expect, afterEach } from "vitest";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { headlessUserAgent } from "../runtime/ego-linux/src/chrome.mjs";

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

  it("returns null when the binary has no readable version directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "chrome-ua-"));
    cleanup.push(dir);
    expect(await headlessUserAgent(join(dir, "chrome"), "win32")).toBeNull();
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
