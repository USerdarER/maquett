# Maquett — Engineering

Rules for any agent touching this codebase.

## Scope
This is the engineering base for the **real Maquett app**. It ships with the editing foundation (select / delete / draw on a pre-generated 3D massing model) inherited from the prototype, and is being built out toward upload → terrain generation, export, and AI-assisted edits. When in doubt about whether a feature is in scope, check `../CLAUDE.md` and `../ROADMAP.md`.

## Tech stack
| Layer | Choice |
|---|---|
| Bundler | Vite 8 |
| UI | React 19 + hooks |
| Language | TypeScript (strict) |
| 3D | Three.js 0.184 (raw — no React Three Fiber) |
| Styling | Tailwind CSS v4 (`@tailwindcss/vite`) |
| Lint | ESLint (Vite default) |

## Conventions
- **Files:** camelCase for utilities (`terrain.ts`), PascalCase for React components (`TopoModel.tsx`), UPPERCASE for always-read docs (`CLAUDE.md`).
- **Single source of truth for buildings:** `useEditState`. When `buildings` changes, `TopoModel.tsx` rebuilds the `buildingGroup` — the renderer, camera, terrain, and roads do NOT rebuild.
- **Scene code is not React.** `src/scene/*.ts` modules are pure geometry builders. `TopoModel.tsx` is the React glue around them.
- **Role-keyed shared materials.** Per ADR-008, `materialCache` ref-counts two shared `MeshStandardMaterial`s (`default`, `selected`); selection swaps the role on the mesh instead of mutating colour.
- **Raycasting identity.** Each top-level building mesh carries `userData.buildingId`.
- **English only** in code, comments, and docs.

## Folder map
```
src/
├── main.tsx               # React root
├── App.tsx                # Layout shell, providers, state
├── index.css              # Body reset
├── theme.ts               # Color tokens
├── scene/                 # Three.js geometry + render loop
│   ├── TopoModel.tsx
│   ├── terrain.ts
│   ├── buildings.ts
│   ├── roads.ts
│   ├── landscape.ts
│   ├── lighting.ts
│   ├── materialCache.ts
│   ├── geometry.ts
│   ├── cameraControls.ts
│   └── frameClock.ts
├── editing/               # Edit-mode state + raycasting
│   ├── useEditState.ts
│   ├── useSceneInteraction.ts
│   ├── selection.ts
│   ├── drawMode.ts
│   ├── measureMode.ts
│   └── keybindings.ts
├── geo/                   # Map-based import (Phase 2)
│   ├── importOrchestrator.ts
│   ├── osmImport.ts
│   ├── elevationImport.ts
│   ├── coordinateConvert.ts
│   └── types.ts
└── ui/                    # React UI
    ├── MapPicker.tsx
    ├── toolMode.ts
    ├── format.ts
    ├── icons/             # SVG icon set
    │   └── index.tsx
    ├── shell/             # Frame chrome around the workspace
    │   ├── TopChrome.tsx
    │   ├── StatusBar.tsx
    │   ├── IconRail.tsx
    │   ├── ViewportControls.tsx
    │   ├── ContextHint.tsx
    │   └── workspaceTab.ts
    ├── workspaces/        # 3D / 2D / Export surfaces
    │   ├── Workspace3D.tsx
    │   ├── Workspace2D.tsx
    │   └── WorkspaceExport.tsx
    ├── panels/            # Right-side context + per-tool panels
    │   ├── PanelShell.tsx
    │   ├── DefaultPanel.tsx
    │   ├── SelectionPanel.tsx
    │   ├── ToolPanel.tsx
    │   └── tools/         # One panel per tool (Draw, Measure, Extrude, …)
    └── widgets/           # Form controls
        ├── Slider.tsx
        ├── Toggle.tsx
        ├── NumberField.tsx
        ├── RowToggle.tsx
        ├── SectionLabel.tsx
        ├── Kbd.tsx
        └── KeybindingCard.tsx
```

## Commands
```bash
npm run dev           # Dev server (http://localhost:5173)
npm run build         # Production build (tsc + vite build)
npm run type-check    # TypeScript only
npm run lint          # ESLint
npm run preview       # Serve built bundle
```

## Non-negotiables
- No hardcoded secrets.
- Spec before work — see `docs/PHASE_1/SPEC.md` before adding features.
- Decisions get logged — see `DECISIONS.md`.
- PROGRESS.md gets updated weekly.
