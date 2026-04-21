# Maquett — Project Vision

**Product:** Maquett — a web tool for architecture students that turns a topographic site plan into an editable 3D massing model.

**This directory (`maquett-base/`):** the base for the **real Maquett app**. It was seeded from the shipped editing prototype and is being built out toward the full product scope. The earlier `~/OMC/maquett/engineering/` Next.js track (which explored Mapbox terrain) is a separate, prior effort.

---

## Full product scope
1. Upload a topographic site plan image → generate a 3D massing model.
2. Edit the model: toggle visibility, adjust sun, select/delete buildings, draw new buildings, edit terrain.
3. AI-assisted edits.
4. Export to modeling tools (OBJ / STL / DXF) or as images.

## Current foundation (inherited from the editing prototype)
- Pre-generated procedural terrain + contours + roads + seed buildings (ported from `~/Downloads/topo-model.jsx`).
- **Working today:** toggle visibility, sun position, select building, delete building, draw new building (axis-aligned rectangle + floor count).
- **Not yet built (real-app work ahead):** upload → terrain generation, export, AI assist, polygonal/rotated footprints, multi-select, edit existing buildings, terrain editing, persistence, Mapbox-backed terrain.

---

## Non-negotiables (from `~/OMC/CLAUDE.md`)
- No hardcoded secrets.
- English for all deliverables.
- Spec-before-work — every feature has a short spec before code.
- camelCase for files/folders (pragmatic: PascalCase for React components, UPPERCASE for always-read docs).

## Where things live
- Engineering code: `engineering/src/`
- Docs: project-level `*.md` at root, engineering-level under `engineering/` and `engineering/docs/`.
- See `engineering/CLAUDE.md` for team-level rules.

## Quick start
`cd engineering && npm install && npm run dev` → open `http://localhost:5173`.
