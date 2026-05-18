// Pure mapping from decoded MVT `base` features (water + land_use) to Maquett's
// compact landscape wire feature, plus a cheap bbox-overlap clip. No MVT/PMTiles
// imports here — that decode is the thin runtime adapter (overtureSource.ts).
// Pure + unit-tested (overtureBuildings.ts pattern).
//
// `subKind` (small vs large water) is NOT decided here: it depends on the
// polygon's area in *projected metres²*, which only the client knows (the
// server returns lon/lat). The client converter computes it with the same
// thresholds the OSM path uses. The server only classifies `kind`.

/** The compact landscape feature the /api/base/overture route returns. */
export type OvertureAreaFeature = {
  /** Outer ring, lon/lat (WGS84). */
  ring: [number, number][];
  /** "water" (any Overture water subtype), "park" (green land_use), or
   *  "plaza" (pedestrian land_use — the client drops these unless the
   *  `plazas` detail flag is on, mirroring the OSM path). */
  kind: "water" | "park" | "plaza";
};

/** Minimal GeoJSON geometry shape (avoids a hard @types/geojson dependency). */
export type MinimalGeometry = {
  type: string;
  coordinates: unknown;
};

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function toRing(raw: unknown): [number, number][] | null {
  if (!Array.isArray(raw)) return null;
  const ring: [number, number][] = [];
  for (const pt of raw) {
    if (
      Array.isArray(pt) &&
      typeof pt[0] === "number" &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
    ) {
      ring.push([pt[0], pt[1]]);
    }
  }
  return ring.length >= 3 ? ring : null;
}

function emitPolygons(
  geometry: MinimalGeometry,
  kind: OvertureAreaFeature["kind"],
  out: OvertureAreaFeature[],
): void {
  // Polygon → outer ring; MultiPolygon → one feature per outer ring. Holes are
  // dropped — v1 is footprint massing (same call as overtureBuildings.ts).
  if (geometry.type === "Polygon") {
    const ring = toRing((geometry.coordinates as unknown[])?.[0]);
    if (ring) out.push({ ring, kind });
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of (geometry.coordinates as unknown[]) ?? []) {
      const ring = toRing((poly as unknown[])?.[0]);
      if (ring) out.push({ ring, kind });
    }
  }
}

/**
 * Extract water polygon feature(s) from one MVT `base.water` feature. Every
 * water subtype (river / lake / ocean / pond / canal / reservoir / …) becomes
 * `kind="water"`; ocean is a real polygon in Overture, so there is no
 * coastline-synthesis path (unlike the OSM import). Pure.
 */
export function extractOvertureWater(
  geometry: MinimalGeometry,
): OvertureAreaFeature[] {
  const out: OvertureAreaFeature[] = [];
  emitPolygons(geometry, "water", out);
  return out;
}

// Overture `base.land_use` subtypes that read as a green/open massing slab
// (the analogue of the OSM PARK_LANDUSE / PARK_LEISURE / PARK_NATURAL sets).
// Defensive Set — the exact tile subtype strings are confirmed in the runtime
// spike; an unknown subtype is simply skipped (not mis-tinted).
const PARK_SUBTYPES = new Set([
  "park",
  "grass",
  "recreation",
  "forest",
  "meadow",
  "cemetery",
  "golf",
  "protected",
  "managed",
  "horticulture",
  "village_green",
  "nature_reserve",
]);
// Pedestrian-ish land_use → plaza (the client only keeps these when the
// `plazas` detail flag is on, mirroring OSM `detectLandscapeKind`).
const PLAZA_SUBTYPES = new Set(["pedestrian", "plaza", "square"]);

/**
 * Extract park / plaza polygon feature(s) from one MVT `base.land_use`
 * feature. Only the green + pedestrian subtypes are emitted — `land_cover` /
 * `land` (global raster-derived coverage) are deliberately NOT read: they would
 * carpet the whole site, which is wrong for a block-scale massing scene. Pure.
 */
export function extractOvertureLandUse(
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
): OvertureAreaFeature[] {
  const subtype = str(props.subtype) ?? str(props.class);
  const out: OvertureAreaFeature[] = [];
  if (!subtype) return out;
  if (PARK_SUBTYPES.has(subtype)) emitPolygons(geometry, "park", out);
  else if (PLAZA_SUBTYPES.has(subtype)) emitPolygons(geometry, "plaza", out);
  return out;
}

/**
 * Cheap keep-test: true when the ring's AABB overlaps the query bbox. A
 * feature straddling the import edge is kept (the client clips precisely).
 * Pure.
 */
export function ringIntersectsBbox(
  ring: [number, number][],
  bbox: { south: number; north: number; west: number; east: number },
): boolean {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of ring) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  return (
    minLon <= bbox.east &&
    maxLon >= bbox.west &&
    minLat <= bbox.north &&
    maxLat >= bbox.south
  );
}
