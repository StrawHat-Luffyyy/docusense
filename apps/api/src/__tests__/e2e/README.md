# Real services harness

Runs the real API and the real worker as their own processes, on real
PostgreSQL, Redis and S3-compatible storage. Gemini, Pinecone and Clerk are
fakes that speak the real wire formats (`fakes.ts`), so the real SDKs run.
`redirect.mjs` blocks every other address, so no live service can be reached.

It needs throwaway services on this machine and refuses any other host. **The
database, the bucket and the numbered Redis database are emptied at every
start** (except with `--keep`):

```sh
export E2E_DATABASE_URL=postgresql://postgres:PASSWORD@127.0.0.1:55432/e2e
export E2E_REDIS_URL=redis://127.0.0.1:56379/1
export E2E_S3_ENDPOINT=http://127.0.0.1:59000
export E2E_S3_BUCKET=e2e
export E2E_S3_ACCESS_KEY=...
export E2E_S3_SECRET_KEY=...
```

## Tests

```sh
pnpm exec vitest run src/__tests__/e2e
```

Without the settings above they are skipped. Files wait for each other.

## A server for a browser

```sh
pnpm exec tsx src/__tests__/e2e/server.ts --port 4100 --control-port 4110 \
  --origin http://localhost:3100 --log server.log
```

`--origin` can be repeated and sets CORS of the API and the bucket. `--keep`
keeps the data of the last run (vectors are in memory and always start empty).

**Signing in.** The API checks real session tokens, signed with a key that is
made at start. Only the control server can sign them:

```
POST http://127.0.0.1:4110/token
{ "userId": "user_a", "orgId": "org_a", "orgRole": "org:admin",
  "orgSlug": "acme", "orgName": "Acme", "email": "a@example.test", "name": "Ann A" }
-> { "token": "..." }     send it as  Authorization: Bearer <token>
```

Only `userId` is required. Without `orgId` nobody is in an organization.

**Answers** quote the best matching sentence and cite `[1]`. Words anywhere in
the question change that: `#slow`, `#long`, `#uncited`, `#overloaded` (503),
`#broken` (stops half way), `#hang` (stays silent after two pieces),
`#noanswer` (blocked by the model).

**Control server**, all `POST` with JSON:

| Path | Body | |
|---|---|---|
| `/control/fault` | `{ operation, status?, delayMs?, hang?, times? }` | Makes the next calls fail. `operation`: `embed`, `rewrite`, `answer`, `pinecone.query`, `pinecone.upsert`, `pinecone.delete`, `clerk` |
| `/control/clear` | | Removes all faults |
| `/control/state` | `{ calls? }` | Vectors per tenant, stored files, last calls to the fakes |
| `/control/webhook` | `{ type, data }` | Sends a signed Clerk event to the API |
| `/control/forget` | `{ id }` | Clerk answers 404 for this user or organization |
| `/control/redis`, `/control/postgres` | `{ up }` | Cuts or restores the connection |
| `/control/worker` | `{ up }` | Kills or starts the worker |
