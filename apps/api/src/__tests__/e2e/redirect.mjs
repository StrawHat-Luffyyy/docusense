/**
 * Loaded with `node --import` before the real API or worker. Sends the calls
 * that their SDKs make to Gemini, Pinecone and Clerk to the fakes, and refuses
 * every other address that is not on this machine.
 */
const FAKES = process.env.E2E_FAKES_URL;
if (!FAKES) throw new Error("E2E_FAKES_URL is not set");

const PATHS = {
  "generativelanguage.googleapis.com": "/gemini",
  "api.pinecone.io": "/pinecone",
  "api.clerk.com": "/clerk",
};
const LOCAL = ["127.0.0.1", "localhost", "host.docker.internal"];
const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input);
  const path = PATHS[url.hostname];
  if (!path) {
    if (LOCAL.includes(url.hostname)) return realFetch(input, init);
    return Promise.reject(
      new Error(`Blocked by the test harness: ${url.hostname}`),
    );
  }
  const target = FAKES + path + url.pathname + url.search;
  return realFetch(
    input instanceof Request ? new Request(target, input) : target,
    init,
  );
};
