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

## Installing on a show PC (offline)

On the dev machine:

```bash
pnpm package        # -> dist-release/Handoff-<version>.zip
```

Copy the zip to the show PC, extract it, and double-click `Install.cmd`. The same command updates an existing install. The zip bundles Node, the server with its dependencies, the web UI, the Windows service wrapper and the TouchDesigner files, so the PC needs no internet, Node or pnpm. See `scripts/release/README.txt` for what it installs, where data lives (`C:\ProgramData\Handoff`) and how to configure it.

`apps/server/scripts/install-service.ps1` (node-windows) is the older dev-machine route and is replaced by the bundle for show PCs.
