# Relapse · web

The front end for **Relapse**, the on-call agent that remembers which fixes failed. See the [root README](../README.md) for the full product, architecture and the explanation of how Hindsight memory is used.

React 19 · Vite · TypeScript · Tailwind v4 · d3-force · lucide-react.

## Scripts

```bash
npm run dev        # Vite dev server on :5173, proxies /api to :8787
npm run build      # type-check (tsc -b) + build the SPA into dist/
npm run preview    # preview the production build
npm run typecheck  # tsc -b
npm run lint       # oxlint
```

During `npm run dev` the API must be running (`npm run dev` from the repo root starts both). The Vite dev server proxies `/api/*` to `http://localhost:8787` — see [vite.config.ts](./vite.config.ts).

In production the SPA is served by the Fastify API itself (`npm start` from the repo root serves `web/dist`), so no separate static host is needed.

## Layout

```
src/
├─ components/
│  ├─ landing/   Hero + story sections (problem → memory → how → demo → why)
│  ├─ console/   Simulator, ScenarioView, MemoryGraph, MetricsBoard, Decision, Lessons
│  ├─ ui/        glass primitives, charts, skeletons
│  ├─ Nav.tsx    top navigation + dark/light theme toggle
│  └─ Background.tsx / PhysicsField.tsx   ambient visuals
├─ lib/          api client, shared types, theme + hooks
└─ index.css     the design system (tokens, glass, motion, skeletons)
```

Theming is class/attribute based: `:root[data-theme='light']` overrides the token set, so the dark/light toggle works regardless of OS preference.
