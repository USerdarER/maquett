# Map Picker — Fixed 2 km Frame — Spec

**Status:** Draft → Implemented
**Date:** 2026-05-22
**Owner:** ugur serdar er
**Decision:** [ADR-054](../DECISIONS.md#adr-054), refreshed by [ADR-055](../DECISIONS.md#adr-055), [ADR-056](../DECISIONS.md#adr-056) & [ADR-057](../DECISIONS.md#adr-057)

## Problem

The "Import from Map" picker let the user select a site by **drawing** a rectangle: left-drag drew the box, left-drag (in view mode) rotated/tilted the map into a 3D preview, and right-drag panned. For architecture students this was unintuitive — three different drag behaviours, a mode toggle, and a freehand box that could be any size or position, frequently tripping the 2 km import cap or yielding sparse data. The 3D building preview added visual complexity that never fed the export.

## Goal

Replace freehand drawing with a single, obvious selector:

- A **2 km × 2 km frame** sits in the **middle of the screen** from the moment the picker opens.
- The frame is **resizable** by dragging its **corners** (left mouse), capped at 2 km.
- The user **pans the map with left-drag** to slide their site under the frame; **scroll** zooms.
- The map is **always north-up** and **flat (top-down)** — no rotation, no tilt, no 3D preview.

The same `BBox` is produced, so the import pipeline is unchanged. The `GENERATION MODE` (3D / Flat) control — which decides whether the *imported model* gets terrain elevation — is **kept**; only the picker's own 3D *preview* is removed.

## UX

- The frame is a **warm-tinted** rectangle with a dark hairline border; the basemap stays light (no exterior dim).
- **Handles (ADR-055):** 4 dark square **corner** handles with diagonal resize cursors. The edge-midpoint handles were dropped because the top-/left-centre positions now carry the dimension readouts; corners still resize both axes at once.
- **On-frame readouts (ADR-055):** the **width** is centred **on** the top border (the border line crosses the pill) and the **height** centred **on** the left border (vertical pill, reads bottom-to-top). **Corner coordinates** (6-decimal lat/lon) sit just outside the NW and SE corners, and a small crosshair marks the map centre. All update live on resize / pan / zoom.
- **Resize:** drag a corner — the opposite corner stays anchored (standard resize). Dragging outward grows the frame and **stops exactly at 2 km**; it cannot collapse below a small minimum or leave the map.
- **Pan:** left-drag the **exposed map** (outside the frame). **Move (ADR-056):** left-drag **inside the frame** to slide it and re-select the area under it. **Zoom:** scroll wheel.
- **Reframe:** a square panel **icon button** (the four-corner "frame" glyph, styled like the legacy *draw site boundary* control) anchored just **outside the frame's right border, vertically centred** — it tracks the frame as it moves/resizes. Clicking it re-centres a fresh 2 km frame.
- The sidebar Width/Height readout and the existing "up to 2 km" warning update live alongside the on-frame readouts.
- Default frame opens at the full **2 km** (the import cap), so it starts at the maximum importable size. A shrink-to-fit guard plus a 1 m tolerance on the Import-disable check keep it importable despite sub-metre projection/FP noise at the boundary.

## Behavioural contract

| Concern | Behaviour |
|---|---|
| Selection shape | Axis-aligned `BBox {north,south,east,west}` (unchanged) |
| Frame storage | Screen-space pixels; bbox derived by unprojecting the frame's screen corners |
| Recompute triggers | Map `move` (pan + zoom) and every resize step |
| Map rotation | Disabled — `dragRotate`, touch rotation, keyboard rotation all off; bearing stays 0 |
| Map tilt / 3D | `maxPitch: 0`; the `building-3d` extrusion preview is removed |
| Pan gesture | Left-drag the exposed map (maplibre default `dragPan`); a drag starting inside the frame moves the frame instead (ADR-056) |
| Frame move (ADR-056) | Drag the frame body → translate it (size unchanged), clamped to the container; bbox recomputed live; corner handles `stopPropagation` so resize wins; wheel events forwarded to the map so scroll-zoom still works over the frame |
| Size cap | Clamped to 2 km on resize; default opens at 2 km; a 1 m tolerance on the Import-disable check absorbs sub-metre projection/FP noise at the boundary; zoom-out past the cap is caught by the readout warning + disabled Import |
| Handles (ADR-055) | 4 dark corner handles only; each drives two edges (resizes both axes); opposite corner anchored |
| Selection fill (ADR-055) | Faint warm tint inside the frame; basemap un-dimmed (a crop-tool exterior dim was prototyped and reverted) |
| On-frame readouts (ADR-055) | Width (centred on top border), height (centred on left border, rotated), NW + SE corner lat/lon; derived from `dims`/`bbox`, click-through |
| Generation mode / elevation / map-data / detail controls | Unchanged |

## Out of scope

- Geo-pinned frames that scroll with the map during a pan (the frame is screen-space; ADR-056 lets the user drag it to reposition, but it never moves on its own).
- Keyboard-driven resize (mouse/pointer only).
- Any change to the import pipeline, `BBox`, or `coordinateConvert`.

## Notes / gotchas

- Frame initialisation is seeded by a short **`setTimeout` poll** (waits for the map ref + a non-zero container size), **not** `requestAnimationFrame`, and is **not** gated on `isStyleLoaded()`: `unproject` only needs the camera transform (set at map construction), and a timer fires even when the tab/preview is not painting. rAF and `isStyleLoaded()` proved unreliable in a non-painting context and left the frame uninitialised.
