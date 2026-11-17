# Touch Manager — TouchDesigner Web UI

Content management, show control, and monitoring for permanent TouchDesigner installations.

## Stack

- **shared** — Zod schemas + TypeScript types
- **server** — Fastify, WebSocket, OSC, SQLite, scheduler
- **web** — React + Vite dashboard
- **touchdesigner** — HandoffBridge Python extension + example project notes

## Quick start

```bash
pnpm install
pnpm dev
```

- Web UI: http://localhost:5173
- API: http://localhost:8787

Open the example TouchDesigner network (see `touchdesigner/README.md`), point the Bridge at the server, and operators control Looks / Config / Status from the browser without opening the TD network.

## Production

```bash
pnpm build
pnpm --filter @handoff/server start
```

On Windows, use `apps/server/scripts/install-service.ps1` and `touchdesigner/scripts/launch-touchplayer.ps1`.
