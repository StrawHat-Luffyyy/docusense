/** Keeps the whole stack running for a browser. See README.md in this folder. */
import { parseArgs } from "util";
import type { Fault, Operation } from "./fakes.js";
import { settingsFromEnv, startStack } from "./stack.js";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "4100" },
    "control-port": { type: "string", default: "4110" },
    origin: { type: "string", multiple: true },
    log: { type: "string" },
    keep: { type: "boolean", default: false },
  },
});
const settings = settingsFromEnv();
if (!settings) {
  console.error("Set every E2E_ variable first, see README.md");
  process.exit(1);
}

const stack = await startStack(settings, {
  apiPort: Number(values.port),
  controlPort: Number(values["control-port"]),
  origins: values.origin ?? ["http://localhost:3000", "http://localhost:3100"],
  logFile: values.log,
  keepData: values.keep,
});

stack.fakes.control = async (path, body) => {
  switch (path) {
    case "/control/fault": {
      const { operation, ...fault } = body as { operation: Operation } & Fault;
      return stack.fakes.setFault(operation, fault);
    }
    case "/control/clear":
      return stack.fakes.clearFaults();
    case "/control/state":
      return {
        vectors: Object.fromEntries(
          [...stack.fakes.namespaces].map(([name, all]) => [name, all.size]),
        ),
        recentCalls: stack.fakes.calls.slice(-(body.calls ?? 20)),
        files: await stack.s3.list(),
        isWorkerRunning: stack.worker.program.isRunning,
      };
    case "/control/webhook": {
      const res = await stack.sendWebhook(body.type, body.data);
      return { status: res.status, body: await res.json() };
    }
    case "/control/forget-organization":
      return stack.fakes.forgetOrganization(body.orgId);
    case "/control/redis":
    case "/control/postgres": {
      const proxy =
        stack.proxies[path.split("/")[2] as keyof typeof stack.proxies];
      return body.up ? proxy.up() : proxy.down();
    }
    case "/control/worker":
      return body.up ? stack.worker.start() : stack.worker.program.kill();
  }
  return { error: `Unknown: ${path}` };
};

console.log(
  `API      ${stack.apiUrl}\nControl  http://127.0.0.1:${stack.controlPort}\nCtrl+C stops everything.`,
);
let isStopping = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    if (isStopping) return;
    isStopping = true;
    void stack.stop().then(() => process.exit(0));
  });
}
