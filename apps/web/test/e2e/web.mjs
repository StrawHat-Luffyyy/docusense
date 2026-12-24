// Runs the web app with a fake Clerk, so that every page can be used without
// an account: node test/e2e/web.mjs [port]
//
// Only a development server that this script starts can load the fake. It is an
// alias added by withFakeClerk.mjs, and no app file or next.config.ts knows it.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const file = (path) => fileURLToPath(new URL(path, import.meta.url));
const nextBin = createRequire(import.meta.url).resolve("next/dist/bin/next");
const port = process.argv[2] ?? "3100";

const next = spawn(
  process.execPath,
  [nextBin, "dev", "--turbopack", "--port", port, "--hostname", "localhost"],
  {
    cwd: file("../.."),
    stdio: "inherit",
    env: {
      NEXT_PUBLIC_API_URL: "http://localhost:4100",
      STORAGE_ORIGIN: "http://127.0.0.1:59000",
      ...process.env,
      // Same made-up key as in ci.yml. Nothing contacts this host.
      NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY:
        "pk_test_Y2ktcGxhY2Vob2xkZXIuY2xlcmsuYWNjb3VudHMuZGV2JA==",
      NEXT_TELEMETRY_DISABLED: "1",
      NODE_OPTIONS: `--import ${new URL("./withFakeClerk.mjs", import.meta.url)}`,
    },
  },
);
process.on("SIGINT", () => next.kill());
process.on("SIGTERM", () => next.kill());
next.on("exit", (code) => process.exit(code ?? 1));
