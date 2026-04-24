# Import from Map — Design Spec

**Date:** 2026-04-24  
**Status:** Implemented (feature/import-from-map branch)

---

## Problem

Maquett uses procedural (Perlin noise) terrain with hardcoded seed buildings and roads. Architecture students need to work on real sites — they want to pick a location, have the real topography and surrounding buildings load, and then use the existing editing tools on that data.

---

## Solution

A map-selection overlay (MapLibre GL JS) lets the user search for a location and draw a bounding box. On confirm, three data fetches run in sequence:

1. **Elevation grid** — Open-Meteo Elevation API (Copernicus DEM GLO-30 dataset), 10×10 sample grid, GET batches of 25 points. Covers ~200 m at ~22 m sample spacing — well above the ~30 m native DEM resolution, so denser sampling would be cosmetic only.
2. **OSM buildings + roads** — Overpass API, single POST, returns all `building` and `highway` ways within the bbox.

The fetched data is converted to Maquett's internal types and dispatched into the editor state. The existing `rebuildBuildingsGroup` and the new terrain hot-swap path handle scene reconstruction.

**All sources are free and require no API keys.**

---

## Data sources and rationale

| Layer | Source | Why |
|---|---|---|
| Map picker | MapLibre GL + OpenFreeMap | Open-source renderer, shows building outlines in basemap, no key |
| Terrain elevation | Open-Meteo (Copernicus DEM GLO-30) | ~2 m vertical accuracy vs ~16 m for Mapbox/SRTM; free; no key; CORS-enabled |
| Buildings + roads | OSM Overpass API | Same data TopoExport uses globally; free; no key |

See ADR-011 for full alternatives analysis.

---

## Coordinate system

```
bbox { north, south, east, west } in WGS84 lat/lon
  worldX = (lon - west)  / (east - west)  × 100
  worldZ = (lat - south) / (north - south) × 100
  worldY = getHeight(worldX, worldZ)   [bilinear interpolation of elevation grid]
```

Elevation is normalised: the minimum elevation in the grid becomes 0, and the range is scaled to ~8 world units — matching the procedural terrain's typical vertical feel.

---

## Architecture

### New files

| File | Purpose |
|---|---|
| `src/geo/types.ts` | Shared types: BBox, Projection, ElevationGrid, RoadPath, ImportedScene, ImportError |
| `src/geo/coordinateConvert.ts` | Pure projection math: bboxToProjection, lonLatToWorld, bboxMetres, polygonToBuilding |
| `src/geo/osmImport.ts` | Overpass API client; OSM → Building[] and RoadPath[] |
| `src/geo/elevationImport.ts` | Open-Meteo client; batched GET fetch; bilinear interpolation |
| `src/geo/importOrchestrator.ts` | Sequences fetches, assembles ImportedScene, throws typed ImportError |
| `src/ui/MapPicker.tsx` | Full-screen overlay: MapLibre map, Nominatim search, bbox draw, confirm/cancel |

### Modified files

| File | What changed |
|---|---|
| `src/scene/terrain.ts` | `getHeight` now delegates to a swappable function; `setHeightFn` / `resetHeightFn` exported |
| `src/scene/roads.ts` | `buildRoadGroup(externalPaths?)` accepts imported road paths |
| `src/editing/useEditState.ts` | New state: `importedScene`, `isImporting`; new actions: `startImport`, `cancelImport`, `importScene` |
| `src/scene/TopoModel.tsx` | New `useEffect([importedScene])` hot-swaps terrain + rebuilds contours + roads |
| `src/App.tsx` | Wires MapPicker, orchestrator calls, dispatch, error banner |
| `src/ui/Toolbar.tsx` | Import button with loading state |

---

## Building footprint conversion

OSM building polygons may be rotated. Strategy: project all polygon vertices to world XZ, take centroid and axis-aligned min/max extents. This oversizes angled buildings — acceptable for massing studies (consistent with v1 draw tool which also produces axis-aligned rectangles).

Height resolution order: `building:height` (metres ÷ 3.2) → `building:levels` (integer) → default 3 floors.

Buildings with either footprint dimension < 0.5 world units are discarded.

---

## Key constraints respected

- `setHeightFn` is called before terrain/contour/building geometry is rebuilt (effect order matters)
- `resetHeightFn()` is called in the effect cleanup so noise terrain restores on unmount
- Terrain mesh geometry and material are disposed before rebuilding (avoids GPU memory leaks)
- Overpass retries once on 429/504 with 3s delay, then tries a mirror endpoint
- Open-Meteo elevation batched to 25 locations per GET request (URL length budget; coords rounded to 5 dp / ~1 m precision)
- Null elevations from Open-Meteo (e.g. open ocean) coerced to 0 so they don't poison the min/max range
- MapLibre JS is dynamically imported (code-split; only loads when the picker opens)
- TypeScript strict mode: all response types narrowed, no `any`

---

## Not in scope (v1)

- LOD2 roof shapes (only in TopoExport for DE/CH; adds sovereign data integrations)
- Country-specific sovereign data (deferred; see ADR-011)
- Polygonal/rotated building footprints (existing tool only supports axis-aligned; tracked in ROADMAP.md)
- Persisting imported scene across sessions
- Resetting to procedural terrain via UI (available from browser console: `resetHeightFn()`)
