# DocuSense web app

Next.js 15 app with the landing page, sign-in, dashboard, chat, document viewer and shared documents. See the [main README](../../README.md) for the whole project.

```bash
cp .env.example .env.local   # fill it in
pnpm dev                     # http://localhost:3000, needs the API on port 4000
pnpm test
pnpm build
```

Every page needs a session unless `middleware.ts` lists it as public.

To click through the app without a Clerk account, `test/e2e/web.mjs` starts it with a fake sign-in, for development only. It needs the [test server of the API](../api/src/__tests__/e2e/README.md).
