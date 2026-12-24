/** Reports everything the thread can see behind the file it was given. */
import { parentPort, workerData } from "node:worker_threads";

const { file } = workerData as { file: Uint8Array };
parentPort!.postMessage({
  text: Buffer.from(file.buffer).toString("latin1"),
});
