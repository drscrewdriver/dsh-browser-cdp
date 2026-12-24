import { describe, it, expect } from "vitest";
import {
  parseProcessImages,
  probeCliBrowserRunning,
} from "../src/cdp/cli-browser-liveness.ts";

const WIN_LISTING = [
  '"System Idle Process","0","Services","0","8 K"',
  '"ego.exe","1234","Console","1","120,000 K"',
  '"node.exe","5678","Console","1","90,000 K"',
  '"DeepSeek Harness.exe","9999","Console","1","500,000 K"',
].join("\r\n")

// `ps -A -o comm=` prints ONE column (no pid): the command name or full path.
const POSIX_LISTING = [
  "/sbin/init",
  "kthreadd",
  "/Applications/ego lite.app/Contents/Frameworks/ego Framework.framework/Versions/Current/Helpers/ego-browser",
  "node",
].join("\n")

describe("parseProcessImages", () => {
  it("reads the image name from tasklist CSV rows", () => {
    expect(parseProcessImages(WIN_LISTING, "win32")).toEqual([
      "System Idle Process",
      "ego.exe",
      "node.exe",
      "DeepSeek Harness.exe",
    ])
  })

  it("takes the basename of each ps comm line", () => {
    expect(parseProcessImages(POSIX_LISTING, "darwin")).toEqual([
      "init",
      "kthreadd",
      "ego-browser",
      "node",
    ])
  })
})

describe("probeCliBrowserRunning", () => {
  it("trusts a successful --status answer and skips the process table", async () => {
    let listed = 0
    const running = await probeCliBrowserRunning({
      cliPath: "/usr/local/bin/ego-browser",
      runStatus: async () => ({ stdout: '{"running":true}', exitCode: 0 }),
      listProcesses: async () => { listed += 1; return "" },
    })
    expect(running).toBe(true)
    expect(listed).toBe(0)

    const stopped = await probeCliBrowserRunning({
      cliPath: "/usr/local/bin/ego-browser",
      runStatus: async () => ({ stdout: '{"running":false}', exitCode: 0 }),
      listProcesses: async () => POSIX_LISTING,
    })
    expect(stopped).toBe(false)
  })

  it("falls back to the process table when --status is unknown (native ego lite)", async () => {
    const res = await probeCliBrowserRunning({
      cliPath: "/opt/ego/ego-browser",
      runStatus: async () => ({ stdout: "Unknown command --status", stderr: "", exitCode: 2 }),
      listProcesses: async () => POSIX_LISTING,
      platform: "darwin",
    })
    expect(res).toBe(true)
  })

  it("returns false when the process table lists processes but none is the ego browser", async () => {
    const res = await probeCliBrowserRunning({
      cliPath: "/opt/ego/ego-browser",
      runStatus: async () => ({ stdout: "", exitCode: 2 }),
      listProcesses: async () => "/sbin/init\nnode\n",
      platform: "linux",
    })
    expect(res).toBe(false)
  })

  it("matches the CLI basename even when the process is not named ego", async () => {
    const res = await probeCliBrowserRunning({
      cliPath: "C:\\tools\\my-browser-cli.exe",
      listProcesses: async () => '"my-browser-cli.EXE","77","Console","1","10,000 K"\r\n"node.exe","1","Console","1","1 K"',
      platform: "win32",
    })
    expect(res).toBe(true)
  })

  it("matches the generic ego / ego.exe process name on Windows", async () => {
    const res = await probeCliBrowserRunning({
      cliPath: "",
      listProcesses: async () => WIN_LISTING,
      platform: "win32",
    })
    expect(res).toBe(true)
  })

  it("returns undefined when the process table cannot be listed", async () => {
    const none = await probeCliBrowserRunning({
      cliPath: "/opt/ego/ego-browser",
      runStatus: async () => { throw new Error("spawn failed") },
      listProcesses: async () => undefined,
    })
    expect(none).toBeUndefined()

    const empty = await probeCliBrowserRunning({
      cliPath: "/opt/ego/ego-browser",
      listProcesses: async () => "   \n",
    })
    expect(empty).toBeUndefined()
  })

  it("treats a timed-out or non-zero --status as unknown and still consults the process table", async () => {
    let listed = 0
    const res = await probeCliBrowserRunning({
      cliPath: "/opt/ego/ego-browser",
      runStatus: async () => ({ stdout: '{"running":false}', exitCode: 0, timedOut: true }),
      listProcesses: async () => { listed += 1; return "ego-browser\n" },
      platform: "linux",
    })
    expect(listed).toBe(1)
    expect(res).toBe(true)
  })
})
