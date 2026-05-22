# Maquett — Engineering

Vite + React 19 + TypeScript + Three.js codebase for the real Maquett app. Editing foundation (select / delete / draw / measure / map-import) shipped through Phase 3; Phase 4 (upload, terrain generation, export, AI) is the forward work.

---

## Quick start

```bash
npm install
npm run dev
# open http://localhost:5173
```

## Commands

| Command | Description |
|---|---|
| `npm run dev` | Start Vite dev server on `http://localhost:5173` |
| `npm run build` | Production build (runs `tsc -b` then `vite build`) |
| `npm run type-check` | TypeScript check only |
| `npm run lint` | ESLint |
| `npm run preview` | Serve the built bundle for verification |

## Tech stack

| Layer | Choice | Reason |
|---|---|---|
| Bundler | Vite 8 | Fast scaffold, HMR survives Three.js scene edits |
| UI | React 19 + hooks | Matches reference; smallest translation cost |
| Language | TypeScript (strict, via `tsconfig.app.json`) | Catches mode/selection/draw-state bugs |
| 3D | Three.js 0.184 (raw — no React Three Fiber) | Reference uses raw Three.js; R3F would force a rewrite |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) | Per ADR-010 (2026-04-21) |
| Lint | ESLint (Vite default) | |

See `DECISIONS.md` for the reasoning behind each choice.

## Folder map

`src/` is split into `scene/` (Three.js geometry + render loop), `editing/` (edit-mode state + raycasting), `geo/` (map-based import), and `ui/` (React UI — `shell/`, `workspaces/`, `panels/`, `widgets/`, `icons/`).

Authoritative listing in `CLAUDE.md` → "Folder map".

## Current phase

**Phase 3 — UI redesign (shipped 2026-04-27).** The editor frame is the production shell (top chrome, workspace switcher, icon rail, viewport controls, status bar, redesigned right panels). The no-op placeholders it originally carried and the `design/` hand-off folder were removed in ADR-053.

**Phase 4 — Upload → terrain generation, export, AI assist.** Up next.

- Current status: see `PROGRESS.md`.
- Phase specs: see `docs/PHASE_1/SPEC.md` and `docs/PHASE_3/SPEC.md`.
- Architecture decisions: see `DECISIONS.md`.
- Team-level rules: see `CLAUDE.md`.

## Roadmap (project-level)

See `../ROADMAP.md` for the step-by-step build checklist.
