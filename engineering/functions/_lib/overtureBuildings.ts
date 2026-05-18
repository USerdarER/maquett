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

/**
 * The compact building-PART feature the /api/buildings/overture route returns
 * ALONGSIDE `features`. Overture's buildings theme carries a separate
 * `building_part` feature type — Simple-3D-style stacked massing, the analogue
 * of OSM `building:part` (ADR-043). `height` is the top above ground,
 * `minHeight` the bottom; the client extrudes the difference and runs the same
 * spatial cover-test the OSM path uses (BACKEND_PHASE_6 SPEC).
 */
export type OvertureBuildingPartFeature = {
  /** Outer ring, lon/lat (WGS84). */
  ring: [number, number][];
  /** Metres to the top of the part above ground, when carried. */
  height?: number;
  /** Metres to the bottom of the part above ground (Simple-3D `min_height`). */
  minHeight?: number;
  /** Part floor count, when carried (height fallback). */
  numFloors?: number;
  /** Raw Overture `roof_shape` string — the client maps the cone family. */
  roofShape?: string;
  /** Roof cap height in metres, when carried. */
  roofHeight?: number;
  /** Primary name, when present (rare on parts). */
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
 * Extract outer-ring building-PART feature(s) from one MVT `building_part`
 * feature's GeoJSON. Same Polygon/MultiPolygon → outer-ring(s) shape as
 * `extractOvertureFeatures` (holes dropped — v1 footprint massing). Overture
 * property names (`height`, `min_height`, `num_floors`, `roof_shape`,
 * `roof_height`, `name`/`@name`) are read defensively; the exact tile property
 * keys + the `building_part` layer name are confirmed in the runtime spike.
 * Pure. `min_height` is read via `num` (0 / absent both → undefined → the
 * client treats it as ground level, `baseY = 0`).
 */
export function extractOvertureParts(
  geometry: MinimalGeometry,
  props: Record<string, unknown>,
): OvertureBuildingPartFeature[] {
  const height = num(props.height);
  const minHeight = num(props.min_height);
  const numFloors = num(props.num_floors);
  const roofShape = str(props.roof_shape);
  const roofHeight = num(props.roof_height);
  const name = str(props.name) ?? str(props["@name"]);
  const base = { height, minHeight, numFloors, roofShape, roofHeight, name };

  const out: OvertureBuildingPartFeature[] = [];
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
