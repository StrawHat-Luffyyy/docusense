import { extname } from "path";
import { Worker } from "worker_threads";

export interface ThreadLimits {
  /** Largest JavaScript heap */
  heapMb: number;
  /** Largest amount of memory outside the heap, where unpacked data lives */
  buffersMb: number;
  timeoutMs: number;
}

export interface ThreadFailure<Reason extends string> {
  failure: Reason | "TOO_LARGE" | "UNREADABLE";
  detail?: string;
}

const MEMORY_CHECK_MS = 100;

/**
 * Reads an uploaded file in a thread of its own, and stops the thread when it
 * needs too much time or memory. Files come from strangers, and a few hundred
 * bytes can be enough to keep a parser busy for hours.
 *
 * `name` is a file next to this one that posts one message, the result.
 */
export function readInThread<Result extends object, Reason extends string>(
  name: string,
  workerData: { file: Uint8Array } & Record<string, unknown>,
  { heapMb, buffersMb, timeoutMs }: ThreadLimits,
): Promise<Result | ThreadFailure<Reason>> {
  return new Promise((resolve) => {
    // A .ts file in development and tests, a .js file once built
    const path = `./${name}${extname(import.meta.url)}`;
    // Small Buffers share memory with other files, maybe of another tenant, and
    // the thread would get all of it. So it gets a copy of this file alone.
    const file = new Uint8Array(workerData.file);
    const thread = new Worker(new URL(path, import.meta.url), {
      workerData: { ...workerData, file },
      transferList: [file.buffer],
      resourceLimits: { maxOldGenerationSizeMb: heapMb },
    });
    const stop = (detail: string) => {
      resolve({ failure: "TOO_LARGE", detail });
      void thread.terminate();
    };
    const timer = setTimeout(() => stop("timeout"), timeoutMs);
    // resourceLimits does not count buffers. Asking works while the thread is
    // busy, and fails once it has ended.
    const memoryCheck = setInterval(() => {
      thread.getHeapStatistics().then(
        ({ external_memory }) => {
          if (external_memory > buffersMb * 1024 * 1024) stop("buffers");
        },
        () => {},
      );
    }, MEMORY_CHECK_MS);

    thread.on("message", resolve);
    thread.on("error", (error: NodeJS.ErrnoException) => {
      const isTooLarge = error.code === "ERR_WORKER_OUT_OF_MEMORY";
      resolve({
        failure: isTooLarge ? "TOO_LARGE" : "UNREADABLE",
        detail: String(error),
      });
    });
    thread.on("exit", () => {
      clearTimeout(timer);
      clearInterval(memoryCheck);
      resolve({ failure: "UNREADABLE", detail: "thread ended early" });
    });
  });
}
