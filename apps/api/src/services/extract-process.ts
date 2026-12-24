import { fork } from "child_process";
import { extname } from "path";
import type { ThreadFailure, ThreadLimits } from "./extract-thread.js";

/** What extract-child.ts is started with */
export interface ChildTask {
  name: string;
  size: number;
  data: Record<string, unknown>;
  limits: ThreadLimits;
}

/** Part of Node 22 and later, but not of the types of ES2022 */
type TransferableBuffer = ArrayBuffer & { transfer(size: number): ArrayBuffer };

/** Exit code of Node when it runs out of heap, where there are no signals */
const ABORTED = 134;

/** The bytes of a file in memory of their own, without copying if possible. */
function takeBytes(file: Uint8Array): Uint8Array {
  // Small Buffers share memory with other files, maybe of another tenant
  return file.byteLength === file.buffer.byteLength
    ? file
    : new Uint8Array(file);
}

/**
 * Reads an uploaded file in a process of its own, which runs a thread with
 * limits (see extract-thread.ts). The thread alone is not enough: Node ends the
 * whole process when a thread fills its memory faster than it can be stopped,
 * and keeps the memory of an ended thread for seconds.
 *
 * The process gets no environment variables, so a parser that a hostile file
 * takes over finds no keys there.
 *
 * `name` is the thread to run. `file` is used up: its memory is freed as soon
 * as the process has it, because two copies of 50 MB are a lot on a small
 * server. Rejects when the process ended for a reason that says nothing about
 * the file, so that the caller can try again.
 */
export function readInProcess<Result extends object, Reason extends string>(
  name: string,
  { file, ...data }: { file: Uint8Array } & Record<string, unknown>,
  limits: ThreadLimits,
): Promise<Result | ThreadFailure<Reason>> {
  return new Promise((resolve, reject) => {
    const bytes = takeBytes(file);
    const task: ChildTask = { name, size: bytes.length, data, limits };
    // A .ts file in development and tests, a .js file once built
    const path = `./extract-child${extname(import.meta.url)}`;
    const child = fork(new URL(path, import.meta.url), [JSON.stringify(task)], {
      env: {},
      execArgv: [],
      serialization: "advanced",
      stdio: ["pipe", "ignore", "inherit", "ipc"],
    });

    let result: Result | ThreadFailure<Reason> | undefined;
    child.on("message", (message) => (result = message as Result));
    child.on("error", reject);
    // The process has its own timer. This one is for when it is stuck itself
    const timer = setTimeout(() => {
      result ??= { failure: "TOO_LARGE", detail: "timeout" };
      child.kill("SIGKILL");
    }, limits.timeoutMs + 10_000);

    // Once the process has ended, its memory is free for the next file
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      if (result) {
        resolve(result);
      } else if (signal === "SIGABRT" || code === ABORTED) {
        resolve({ failure: "TOO_LARGE", detail: "heap" });
      } else {
        reject(new Error(`Reading a file ended with ${signal ?? code}`));
      }
    });

    // Fails when the process ends before it has the file. "close" handles that
    child.stdin!.on("error", () => {});
    child.stdin!.end(bytes, () => {
      // Frees the memory now. Garbage collection could take minutes
      (bytes.buffer as TransferableBuffer).transfer(0);
    });
  });
}
