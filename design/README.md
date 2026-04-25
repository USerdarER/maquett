# Maquett — Design

This folder is the source of truth for Maquett's design work. It lives alongside `engineering/` so designs and specs travel with the codebase.

## Folder structure

```
design/
  tokens/          Design tokens — colors, typography, spacing, shadows (JSON + CSS vars)
  screens/         Per-screen or per-flow design exports and annotations
    onboarding/    Upload flow (site plan → model generation)
    editor/        Main 3D editor interface (toolbar, panels, viewport)
    export/        Export modal and format selection
    aiAssist/      AI-assisted editing UX
  components/      Component-level specs (anatomy, states, variants)
  assets/          Static assets ready for use in engineering
    icons/         SVG icons (named to match engineering usage)
    illustrations/ Onboarding and empty-state illustrations
  handoff/         Engineering-ready specs — one subfolder per feature/sprint
```

## How handoff works

When a design is ready for engineering:

1. Export the relevant screens/components into `handoff/<featureName>/`.
2. Include a short `SPEC.md` in that subfolder describing:
   - What's being built and why
   - Key interaction notes that aren't obvious from visuals
   - Any open questions or deferred states
3. In the engineering CLAUDE.md or a PR description, point to the handoff path so Claude Code knows where to look.

## Status legend used in SPEC.md files

| Status | Meaning |
|--------|---------|
| `ready` | Engineering can build from this |
| `review` | Design complete, awaiting feedback |
| `wip` | Work in progress, not for engineering yet |
| `deferred` | Designed but not in current scope |
