/**
 * The process that extract-process.ts starts for each file. It takes the file
 * from its input, has a thread read it, and sends the result back.
 *
 * Node runs this file as it is during development and tests, so it may only
 * import packages and types.
 */
import { extname } from "node:path";
import type { ChildTask } from "./extract-process.js";

// The worker is gone, so nobody waits for the result
process.on("disconnect", () => process.exit());

const { name, size, data, limits }: ChildTask = JSON.parse(process.argv[2]);
const file = new Uint8Array(size);
let position = 0;
for await (const part of process.stdin) {
  file.set(part, position);
  position += part.length;
}
if (position !== size) throw new Error("The file was cut off");

const { readInThread }: typeof import("./extract-thread.js") = await import(
  new URL(`./extract-thread${extname(import.meta.url)}`, import.meta.url).href
);
const result = await readInThread(name, { ...data, file }, limits);
process.send!(result, () => process.exit());
