import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { afterEach, describe, expect, it } from "vitest";

const launcher = new URL("../../../bin/run-all.mjs", import.meta.url).href;

// Real processes. An "api" that shuts down cleanly on SIGTERM, like ours does.
const SERVER = `
  process.on("SIGTERM", () => { console.log("api got SIGTERM"); process.exit(0); });
  setInterval(() => {}, 1000);
  console.log("api pid=" + process.pid);
`;
const STUBBORN = `
  process.on("SIGTERM", () => {});
  setInterval(() => {}, 1000);
  console.log("api pid=" + process.pid);
`;

let launched: ChildProcess | undefined;
let output = "";

function launch(options: {
  before?: string;
  api: string;
  worker?: string;
  graceMs?: number;
}) {
  const item = (name: string, code: string) => ({ name, args: ["-e", code] });
  const config = {
    before: options.before && item("migrations", options.before),
    processes: [
      item("api", options.api),
      ...(options.worker ? [item("worker", options.worker)] : []),
    ],
    graceMs: options.graceMs,
  };
  const child = spawn(process.execPath, [
    "--input-type=module",
    "-e",
    `import { runAll } from ${JSON.stringify(launcher)}; runAll(${JSON.stringify(config)});`,
  ]);
  output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  launched = child;
  return child;
}

async function apiPid(child: ChildProcess) {
  for (;;) {
    const pid = output.match(/api pid=(\d+)/)?.[1];
    if (pid) return Number(pid);
    await once(child.stdout!, "data");
  }
}

function isAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

afterEach(() => {
  launched?.kill("SIGKILL");
});

describe("start:all launcher", () => {
  it("exits with the crash code and stops the other process", async () => {
    const child = launch({
      api: SERVER,
      worker: "setTimeout(() => process.exit(3), 500)",
    });
    const pid = await apiPid(child);
    const [code] = await once(child, "close");

    expect(code).toBe(3);
    expect(output).toContain("worker stopped (code 3)");
    expect(isAlive(pid)).toBe(false);
  });

  it("treats a clean but unexpected exit as a failure", async () => {
    const child = launch({ api: SERVER, worker: "process.exit(0)" });
    const [code] = await once(child, "close");
    expect(code).toBe(1);
  });

  it("starts nothing when the migration step fails", async () => {
    const child = launch({ before: "process.exit(2)", api: SERVER });
    const [code] = await once(child, "close");
    expect(code).toBe(2);
    expect(output).not.toContain("api pid");
  });

  it("runs the migration step before the processes", async () => {
    const child = launch({
      before: "setTimeout(() => console.log('migrated'), 200)",
      api: "console.log('api up')",
    });
    await once(child, "close");
    expect(output.indexOf("migrated")).toBeGreaterThanOrEqual(0);
    expect(output.indexOf("migrated")).toBeLessThan(output.indexOf("api up"));
  });

  // Windows cannot deliver SIGTERM to another process, it only ends it.
  describe.skipIf(process.platform === "win32")("signals", () => {
    it("forwards SIGTERM and exits 0 after a clean stop", async () => {
      const child = launch({ api: SERVER });
      await apiPid(child);
      child.kill("SIGTERM");
      const [code] = await once(child, "close");
      expect(code).toBe(0);
      expect(output).toContain("api got SIGTERM");
    });

    it("kills a process that ignores SIGTERM", async () => {
      const child = launch({ api: STUBBORN, graceMs: 300 });
      const pid = await apiPid(child);
      child.kill("SIGTERM");
      const [code] = await once(child, "close");
      expect(code).toBe(1);
      expect(isAlive(pid)).toBe(false);
    });
  });
});
