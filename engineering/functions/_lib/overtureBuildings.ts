// Pure mapping from a decoded MVT building feature (GeoJSON geometry +
// properties) to Maquett's compact wire feature, plus a cheap bbox-overlap
// clip. No MVT/PMTiles imports here — that decode is the thin runtime adapter
// (overtureSource.ts). Pure + unit-tested (cog.ts / elevationQuery.ts pattern).

/** The compact building feature the /api/buildings/overture route returns. */
export type OvertureBuildingFeature = {
  /** Outer ring, lon/lat (WGS84). */
  ring: [number, number][];
  /** Metres to the tallest point, when Overture carries it. */
  height?: number;
  /** Building floor count, when Overture carries it. */
  numFloors?: number;
  /** Primary name, when present. */
  name?: string;
};

/** Minimal GeoJSON geometry shape (avoids a hard @types/geojson dependency). */
export type MinimalGeometry = {
  type: string;
  coordinates: unknown;
};

function num(v: unknown): number | undefined {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined;
}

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

/**
 * Extract outer-ring building feature(s) from one MVT feature's GeoJSON.
 * Polygon → one feature; MultiPolygon → one per polygon. Holes are dropped —
 * v1 is footprint massing (BACKEND_PHASE_4 SPEC). Overture property names
 * (`height`, `num_floors`, `names`/`@name`) are read defensively; the exact
 * tile property keys are confirmed in the runtime spike. Pure.
 */
export function extractOvertureFeatures(
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
): OvertureBuildingFeature[] {
  const height = num(props.height);
  const numFloors = num(props.num_floors);
  const name = str(props.name) ?? str(props["@name"]);
  const base = { height, numFloors, name };

  const out: OvertureBuildingFeature[] = [];
  if (geometry.type === "Polygon") {
    const ring = toRing((geometry.coordinates as unknown[])?.[0]);
    if (ring) out.push({ ring, ...base });
  } else if (geometry.type === "MultiPolygon") {
    for (const poly of (geometry.coordinates as unknown[]) ?? []) {
      const ring = toRing((poly as unknown[])?.[0]);
      if (ring) out.push({ ring, ...base });
    }
  }
  return out;
}

/**
 * Cheap keep-test: true when the ring's AABB overlaps the query bbox. A
 * building straddling the import edge is kept (massing wants the partial
 * footprint). Pure.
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
