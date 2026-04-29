# Maquett

The real Maquett app for architecture students — a web tool that turns a topographic site plan into an editable 3D massing model.

This repo is the base for the production app. It starts from the shipped editing prototype (pre-generated 3D site with select / delete / draw-new-building) and is being built out toward the full product scope: upload → generate, edit, AI-assisted edits, and export.

---

## Quick start

```bash
cd engineering
npm install
npm run dev
# open http://localhost:5173
```

See `engineering/README.md` for build commands, tech stack, and folder map.

## Roadmap

The delivery is broken into ordered phases — see `ROADMAP.md`. Phases 1 → 3 shipped; Phase 4 candidates listed at the bottom of the roadmap.

## Documentation

- `CLAUDE.md` — project vision and scope.
- `ROADMAP.md` — the step-by-step build checklist.
- `design/handoff/editorPrototype/FEATURE_AUDIT.md` — full feature audit of the production design with feasibility grades.
- `engineering/CLAUDE.md` — engineering conventions for this codebase.
- `engineering/PROGRESS.md` — living weekly tracker.
- `engineering/DECISIONS.md` — architecture decision log.
- `engineering/docs/PHASE_1/SPEC.md` — detailed spec for the edit features.
- `engineering/docs/PHASE_3/SPEC.md` — UI redesign spec (current planned phase).

## Sibling project

`~/OMC/maquett/engineering/` is an earlier Next.js track that explored real Mapbox terrain. This repo is the active track going forward; lessons from the sibling may be pulled in as the terrain-loading work lands.
