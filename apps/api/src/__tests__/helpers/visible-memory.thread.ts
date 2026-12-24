/** Reports the memory behind the file it was given and the variables it sees. */
import { parentPort, workerData } from "node:worker_threads";

const { file } = workerData as { file: Uint8Array };
parentPort!.postMessage({
  text: Buffer.from(file.buffer).toString("latin1"),
  env: Object.keys(process.env),
});
