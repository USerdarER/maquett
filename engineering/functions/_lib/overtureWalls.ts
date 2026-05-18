// Pure mapping from a decoded MVT `base.infrastructure` (barrier) feature to
// Maquett's compact wall wire feature, plus a cheap line-bbox clip. No
// MVT/PMTiles imports here — that decode is the thin runtime adapter
// (overtureSource.ts). Pure + unit-tested (overtureBuildings.ts pattern).

/** The compact wall feature the /api/base/overture route returns. */
export type OvertureWallFeature = {
  /** Open polyline, lon/lat (WGS84). */
  path: [number, number][];
  /** Barrier class — one of WallSegment["kind"]; the client applies the same
   *  default height/thickness the OSM path uses for each. */
  class: "wall" | "city_wall" | "fence" | "retaining_wall";
};

/** Minimal GeoJSON geometry shape (avoids a hard @types/geojson dependency). */
export type MinimalGeometry = {
  type: string;
  coordinates: unknown;
};

function str(v: unknown): string | undefined {
  return typeof v === "string" && v.length > 0 ? v : undefined;
}

function toLine(raw: unknown): [number, number][] | null {
  if (!Array.isArray(raw)) return null;
  const line: [number, number][] = [];
  for (const pt of raw) {
    if (
      Array.isArray(pt) &&
      typeof pt[0] === "number" &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1])
    ) {
      line.push([pt[0], pt[1]]);
    }
  }
  return line.length >= 2 ? line : null;
}

// The barrier classes Maquett's wall renderer supports — exactly the OSM
// WALL_BARRIER_VALUES set, so Overture and OSM walls extrude identically.
const WALL_CLASSES = new Set([
  "wall",
  "city_wall",
  "fence",
  "retaining_wall",
]);

/**
 * Extract barrier polyline feature(s) from one MVT `base.infrastructure`
 * feature. Only `subtype=barrier` with a supported `class` is kept (the
 * analogue of OSM `barrier=wall|city_wall|fence|retaining_wall`).
 * LineString → one feature; MultiLineString → one per line. Polygon barriers
 * are dropped for v1 — Maquett walls are polylines, matching the OSM path
 * which only walks `way` barriers. Pure.
 */
export function extractOvertureBarriers(
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
): OvertureWallFeature[] {
  const subtype = str(props.subtype);
  if (subtype && subtype !== "barrier") return [];
  const cls = str(props.class);
  if (!cls || !WALL_CLASSES.has(cls)) return [];
  const wallClass = cls as OvertureWallFeature["class"];

  const out: OvertureWallFeature[] = [];
  if (geometry.type === "LineString") {
    const line = toLine(geometry.coordinates);
    if (line) out.push({ path: line, class: wallClass });
  } else if (geometry.type === "MultiLineString") {
    for (const seg of (geometry.coordinates as unknown[]) ?? []) {
      const line = toLine(seg);
      if (line) out.push({ path: line, class: wallClass });
    }
  }
  return out;
}

/**
 * Cheap keep-test: true when the line's AABB overlaps the query bbox. Pure.
 */
export function lineIntersectsBbox(
  coords: [number, number][],
  bbox: { south: number; north: number; west: number; east: number },
): boolean {
  let minLon = Infinity;
  let maxLon = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of coords) {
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
