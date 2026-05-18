// Pure mapping from a decoded MVT transportation feature (GeoJSON geometry +
// properties) to Maquett's compact road wire feature, plus a cheap line-bbox
// overlap clip. No MVT/PMTiles imports here — that decode is the thin runtime
// adapter (overtureSource.ts). Pure + unit-tested (overtureBuildings.ts pattern).

/** The compact road feature the /api/roads/overture route returns. */
export type OvertureRoadFeature = {
  /** Centreline, lon/lat (WGS84). */
  coords: [number, number][];
  /** Overture road `class` (motorway/primary/residential/…) — drives width
   *  client-side via the same ROAD_WIDTH_BY_CLASS table the OSM path uses. */
  class?: string;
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
  // A drawable centreline needs ≥2 distinct points.
  return line.length >= 2 ? line : null;
}

/**
 * Extract road centreline feature(s) from one MVT transportation feature's
 * GeoJSON. LineString → one feature; MultiLineString → one per line. Only
 * road-carrying segments are kept: Overture's transportation `subtype` is
 * `road | rail | water` — anything not `road` (when a subtype is present) is
 * dropped so railways / ferry routes don't render as streets. `class` is read
 * defensively (the exact tile property keys are confirmed in the runtime
 * spike); it is normalised client-side. Pure.
 */
export function extractOvertureRoads(
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
): OvertureRoadFeature[] {
  const subtype = str(props.subtype);
  if (subtype && subtype !== "road") return [];
  const cls = str(props.class) ?? str(props.subclass);

  const out: OvertureRoadFeature[] = [];
  if (geometry.type === "LineString") {
    const line = toLine(geometry.coordinates);
    if (line) out.push({ coords: line, class: cls });
  } else if (geometry.type === "MultiLineString") {
    for (const seg of (geometry.coordinates as unknown[]) ?? []) {
      const line = toLine(seg);
      if (line) out.push({ coords: line, class: cls });
    }
  }
  return out;
}

/**
 * Cheap keep-test: true when the line's AABB overlaps the query bbox. A road
 * straddling the import edge is kept (massing wants the partial centreline —
 * the client clips it precisely). Pure.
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
