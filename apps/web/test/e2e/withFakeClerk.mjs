// Preloaded by web.mjs. Adds the fake Clerk to the config that Next.js loads.
import Module from "node:module";

const FAKES = {
  "@clerk/nextjs": "./test/e2e/fakeClerk.tsx",
  "@clerk/nextjs/legacy": "./test/e2e/fakeClerkForms.ts",
  "@clerk/nextjs/server": "./test/e2e/fakeClerkServer.ts",
};

const load = Module._load;
let wrapped;
Module._load = function (request, ...rest) {
  const loaded = load.call(this, request, ...rest);
  if (!/(^|\/)config$/.test(request) || !loaded?.normalizeConfig) return loaded;
  // The exports are getters that cannot be changed, so put an object in front
  wrapped ??= Object.create(loaded, {
    default: { value: withFakes(loaded.default) },
  });
  return wrapped;
};

function withFakes(loadConfig) {
  return async (phase, ...rest) => {
    if (phase !== "phase-development-server") {
      throw new Error("The fake Clerk is for the development server only");
    }
    const config = await loadConfig(phase, ...rest);
    return {
      ...config,
      distDir: ".next/e2e",
      typescript: { ...config.typescript, tsconfigPath: "test/e2e/tsconfig.json" },
      turbopack: {
        ...config.turbopack,
        resolveAlias: { ...config.turbopack?.resolveAlias, ...FAKES },
      },
    };
  };
}
