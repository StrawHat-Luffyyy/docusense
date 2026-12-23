import { spawn } from "node:child_process";

const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"];

/**
 * Runs several long-lived Node processes as one unit.
 *
 * - `before` runs first and must succeed, otherwise nothing else starts.
 * - If any process stops on its own, for any reason, the others are stopped
 *   and this process exits non-zero, so the host notices and restarts it.
 * - SIGTERM, SIGINT and SIGHUP are passed on, and we wait for a clean stop.
 *
 * On Windows there are no real signals: stopping a child ends it at once.
 */
export function runAll({ before, processes, graceMs = 25_000 }) {
  const running = new Set();
  let stopping = false;
  let exitCode = 0;

  const finish = () => {
    if (stopping && running.size === 0) process.exit(exitCode);
  };

  const stop = (signal) => {
    if (!stopping) {
      stopping = true;
      setTimeout(() => {
        console.error(`[start-all] still running after ${graceMs}ms, killing`);
        exitCode ||= 1;
        for (const child of running) child.kill("SIGKILL");
      }, graceMs).unref();
    }
    for (const child of running) child.kill(signal);
    finish();
  };

  const start = ({ name, args }, onExit) => {
    const child = spawn(process.execPath, args, { stdio: "inherit" });
    running.add(child);
    let ended = false;
    const end = (code, signal, error) => {
      if (ended) return;
      ended = true;
      running.delete(child);
      onExit({
        name,
        code,
        reason: error?.message ?? signal ?? `code ${code}`,
      });
      finish();
    };
    child.on("error", (error) => end(null, null, error));
    child.on("exit", (code, signal) => end(code, signal));
  };

  const fail = ({ name, code, reason }) => {
    if (stopping) {
      // Ended by the signal we sent (code is null) counts as a normal stop.
      if (code) exitCode ||= code;
      return;
    }
    console.error(`[start-all] ${name} stopped (${reason}), shutting down`);
    exitCode = code || 1;
    stop("SIGTERM");
  };

  const startProcesses = () => {
    for (const item of processes) start(item, fail);
  };

  for (const signal of SIGNALS) process.on(signal, () => stop(signal));

  if (!before) return startProcesses();
  start(before, (result) => {
    if (result.code === 0 && !stopping) startProcesses();
    else fail(result);
  });
}
