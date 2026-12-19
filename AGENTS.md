# AGENTS.md

## Cursor Cloud specific instructions

- **Stack**: Next.js 16 (App Router, static export), React 19, TypeScript 5, Tailwind CSS 4, shadcn/ui. Fully client-side — no backend, no database.
- **Package manager**: npm (`package-lock.json`). Run `npm install` to restore dependencies.
- **Dev server**: `npm run dev` starts on `localhost:3000`.
- **Scripts**: `npm run lint` (ESLint), `npm run test` (Vitest), `npm run build` (static export).
- **Pre-existing lint errors**: The repo has ~9 `react-hooks/set-state-in-effect` errors and a few `@next/next/no-img-element` warnings. These are pre-existing and not caused by agent changes.
- **Env vars**: Optional `NEXT_PUBLIC_SITE_URL` (defaults to `https://tukarqr.my`) and `NEXT_PUBLIC_GA_MEASUREMENT_ID` (defaults to `G-HNKBBJPS5M`). Star ratings use a Pages Function at `/api/rating`; set the runtime secret `DISCORD_RATING_WEBHOOK_URL` in Cloudflare Pages. The function also falls back to `NEXT_PUBLIC_DISCORD_RATING_WEBHOOK_URL` (Pages setting); never reference it in client code. Local `npm run dev` does not run Pages Functions, so rating submit fails until you use `npx wrangler pages dev out` after a production build, or deploy.
- **Analytics**: Client events live in `lib/analytics.ts` (`tukarqr_decode`, `tukarqr_download`, `tukarqr_share`, `tukarqr_copy`, `tukarqr_app_share`, plus fail/rating/locale events). They fire only when `NODE_ENV` is production. Catalog and GA4 admin checklist: `docs/analytics.md`. Every event also sends `locale`, `page`, and `theme`. Consent Mode defaults to analytics granted and ads denied.
- **Static export**: `next build` produces a fully static site (`output: "export"` in `next.config.ts`). No server runtime needed.
