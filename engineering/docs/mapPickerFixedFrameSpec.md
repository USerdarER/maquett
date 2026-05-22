# Map Picker — Fixed 2 km Frame — Spec

**Status:** Draft → Implemented
**Date:** 2026-05-22
**Owner:** ugur serdar er
**Decision:** [ADR-054](../DECISIONS.md#adr-054)

## Problem

The "Import from Map" picker let the user select a site by **drawing** a rectangle: left-drag drew the box, left-drag (in view mode) rotated/tilted the map into a 3D preview, and right-drag panned. For architecture students this was unintuitive — three different drag behaviours, a mode toggle, and a freehand box that could be any size or position, frequently tripping the 2 km import cap or yielding sparse data. The 3D building preview added visual complexity that never fed the export.

## Goal

Replace freehand drawing with a single, obvious selector:

- A **2 km × 2 km frame** sits in the **middle of the screen** from the moment the picker opens.
- The frame is **resizable** by dragging its corners and sides (left mouse), capped at 2 km.
- The user **pans the map with left-drag** to slide their site under the frame; **scroll** zooms.
- The map is **always north-up** and **flat (top-down)** — no rotation, no tilt, no 3D preview.

The same `BBox` is produced, so the import pipeline is unchanged. The `GENERATION MODE` (3D / Flat) control — which decides whether the *imported model* gets terrain elevation — is **kept**; only the picker's own 3D *preview* is removed.

## UX

- The frame is a warm-tinted rectangle with a dark hairline border and 8 small white **handles** (4 corners + 4 edge midpoints) with directional resize cursors.
- **Resize:** drag a handle — the opposite edge stays anchored (standard resize). Dragging outward grows the frame and **stops exactly at 2 km**; it cannot collapse below a small minimum or leave the map.
- **Pan:** left-drag anywhere on the map (the frame body is click-through). **Zoom:** scroll wheel.
- **Reset frame:** a top-right button re-centres a fresh 2 km frame.
- The sidebar Width/Height readout and the existing "up to 2 km" warning update live as the frame is resized or the map is panned/zoomed.
- Default frame is rendered at ~1980 m (0.99× the cap) so it is immediately importable; the user can drag out to exactly 2 km.

## Behavioural contract

| Concern | Behaviour |
|---|---|
| Selection shape | Axis-aligned `BBox {north,south,east,west}` (unchanged) |
| Frame storage | Screen-space pixels; bbox derived by unprojecting the frame's screen corners |
| Recompute triggers | Map `move` (pan + zoom) and every resize step |
| Map rotation | Disabled — `dragRotate`, touch rotation, keyboard rotation all off; bearing stays 0 |
| Map tilt / 3D | `maxPitch: 0`; the `building-3d` extrusion preview is removed |
| Pan gesture | Left-drag (maplibre default `dragPan`) |
| Size cap | Clamped to 2 km on resize; zoom-out past 2 km is caught by the existing readout warning + disabled Import |
| Generation mode / elevation / map-data / detail controls | Unchanged |

## Out of scope

- Geo-pinned or movable (non-centred) frames.
- Keyboard-driven resize (mouse/pointer only).
- Any change to the import pipeline, `BBox`, or `coordinateConvert`.

## Notes / gotchas

- Frame initialisation is seeded by a short **`setTimeout` poll** (waits for the map ref + a non-zero container size), **not** `requestAnimationFrame`, and is **not** gated on `isStyleLoaded()`: `unproject` only needs the camera transform (set at map construction), and a timer fires even when the tab/preview is not painting. rAF and `isStyleLoaded()` proved unreliable in a non-painting context and left the frame uninitialised.
