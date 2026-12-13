# Contributing

1. `npm install`, then `npm run dev`.
2. Keep changes small and focused. Run `npm run typecheck && npm test` before pushing.
3. Anything touching WebRTC, sync or room logic needs a test: server logic in `apps/server/test`, browser behaviour in `e2e/` (Playwright with fake devices).
4. UI: use the design tokens and `mat-*` material classes, animate with transform/opacity, and respect `prefers-reduced-motion`.
5. Never add a control for something the current browser can't do. Use `capabilities()` in `lib/media.ts`.
6. Never commit secrets or personal media. `.env*` files are ignored.
