# TukarQR

Turns photos and PDFs of DuitNow QR codes into clean, scannable ones. All QR processing stays in the browser, so never send images or codes to a server. Next.js 16 static export (`output: "export"`) on Cloudflare Pages, React 19, Tailwind 4. There is no backend or database, except one Pages Function for ratings. Package manager is npm.

shadcn/ui here is still on **Radix** (`radix-ui`), not Base UI. Follow the components in `components/ui/`.

## Commands

| Command | Purpose |
|---------|---------|
| `npm run dev` | Dev server. Doesn't run Pages Functions |
| `npm run lint` | ESLint. `react-hooks/set-state-in-effect` errors and `no-img-element` warnings already exist: don't add new ones |
| `npm test` | Vitest |
| `npm run test:core` | Tests for `packages/qr-core` |
| `npm run build` | Static site in `out/` |

## Layout

- `packages/qr-core` (`@tukarqr/qr-core`) is an npm workspace that exports TypeScript source with no build step. `lib/emvco.ts`, `lib/qr-render.ts` and `lib/duitnow-acquirer-ids.ts` use it.
- `functions/api/rating.ts` sends star ratings to Discord. To test it locally, run `npm run build`, then `npx wrangler pages dev out`.

## Environment

- `DISCORD_RATING_WEBHOOK_URL`: runtime secret in Cloudflare Pages. The function falls back to `NEXT_PUBLIC_DISCORD_RATING_WEBHOOK_URL`. Never use either one in client code.
- `NEXT_PUBLIC_SITE_URL`: optional, defaults to `https://tukarqr.my`.
- `NEXT_PUBLIC_GA_MEASUREMENT_ID`: optional, has a default in code.

## Analytics

Events live in `lib/analytics.ts` and fire only in production. Each one also sends `locale`, `page` and `theme`. Consent Mode defaults to analytics granted and ads denied. When you add or change an event, update [`docs/analytics.md`](docs/analytics.md).

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
