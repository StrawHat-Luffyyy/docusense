// Production entry point for a single host: migrate, then run the API and the
// ingestion worker side by side. Used by `pnpm start:all`.
import { createRequire } from "node:module";
import path from "node:path";
import { runAll } from "./run-all.mjs";

process.chdir(path.join(import.meta.dirname, ".."));

const prismaCli = createRequire(import.meta.url).resolve(
  "prisma/build/index.js",
);

runAll({
  before: { name: "migrations", args: [prismaCli, "migrate", "deploy"] },
  processes: [
    { name: "api", args: ["dist/index.js"] },
    { name: "worker", args: ["dist/workers/ingestion.worker.js"] },
  ],
});
