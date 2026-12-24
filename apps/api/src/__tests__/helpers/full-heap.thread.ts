/** Needs so much memory at once that Node ends the whole process. */
import { parentPort } from "node:worker_threads";

parentPort!.postMessage({ length: new Array(1e8).fill(1.5).length });
