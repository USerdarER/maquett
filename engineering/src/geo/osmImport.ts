import type { Building, RoofShape } from "../scene/buildings";
import { polygonToBuilding, lonLatToWorld } from "./coordinateConvert";
import { fetchWithTimeout, isTimeoutError, MAQUETT_USER_AGENT } from "./httpClient";
import type { BBox, LandscapeArea, Projection, RoadPath, TreePoint } from "./types";

// ---------------------------------------------------------------------------
// Typed Overpass response shapes
// ---------------------------------------------------------------------------

type OsmNode = {
  type: "node";
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
};

type OsmWay = {
  type: "way";
  id: number;
  nodes: number[];
  tags?: Record<string, string>;
};

type OsmRelationMember =
  | { type: "node"; ref: number; role: string }
  | { type: "way"; ref: number; role: string }
  | { type: "relation"; ref: number; role: string };

type OsmRelation = {
  type: "relation";
  id: number;
  members: OsmRelationMember[];
  tags?: Record<string, string>;
};

type OsmElement = OsmNode | OsmWay | OsmRelation;

type OsmResponse = {
  elements: OsmElement[];
};

// ---------------------------------------------------------------------------
// Road tag exclusions
// ---------------------------------------------------------------------------

// Keep service roads (alleys, driveways) — Phase D renders them at 3.5 m so
// they read as fine detail. Drop only non-carriageway and non-existent ways.
const EXCLUDED_HIGHWAY_TAGS = new Set([
  "footway",
  "path",
  "cycleway",
  "pedestrian",
  "steps",
  "bridleway",
  "track",
  "proposed",
  "construction",
  "abandoned",
  "raceway",
]);

// ---------------------------------------------------------------------------
// Overpass API
// ---------------------------------------------------------------------------

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

function buildOverpassQuery(bbox: BBox): string {
  const { south, west, north, east } = bbox;
  // [out:json] ensures JSON response; bbox filter applied globally.
  // Phase E adds landscape (parks/forests/grass), water bodies, and standalone
  // trees. Multipolygon support (issue #22): relations carry the geometry for
  // mosques, cathedrals, palaces, large parks etc. The trailing `>;` recurses
  // into relation members so member ways and their nodes ride back in `out
  // skel qt;` — no `out geom;` needed.
  return `[out:json][bbox:${south},${west},${north},${east}];
(
  way["building"];
  relation["building"];
  way["building:part"];
  relation["building:part"];
  way["highway"];
  way["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"];
  relation["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"];
  way["leisure"~"park|garden|pitch|nature_reserve"];
  relation["leisure"~"park|garden|pitch|nature_reserve"];
  way["natural"~"wood|scrub|heath|water"];
  relation["natural"~"wood|scrub|heath|water"];
  way["water"];
  relation["water"];
  way["waterway"~"riverbank|dock"];
  relation["waterway"~"riverbank|dock"];
  node["natural"="tree"];
);
out body;
>;
out skel qt;`;
}

/**
 * Fetch OSM data for a bounding box from the Overpass API.
 *
 * Per endpoint: retry once on transient failures (429/504 or network error)
 * with a 3 s delay. On any non-recoverable HTTP error, network rejection, or
 * after the retry is exhausted, fall over to the next mirror. Only throw once
 * every endpoint has been tried.
 */
export async function fetchOsmData(bbox: BBox): Promise<OsmResponse> {
  const query = buildOverpassQuery(bbox);
  const body = `data=${encodeURIComponent(query)}`;
  let lastError: unknown = null;

  for (const url of OVERPASS_ENDPOINTS) {
    for (let attempt = 0; attempt < 2; attempt++) {
      if (attempt > 0) await sleep(3000);
      try {
        const res = await fetchWithTimeout(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": MAQUETT_USER_AGENT,
          },
          body,
        });
        if (res.ok) {
          const json: unknown = await res.json();
          return validateOsmResponse(json);
        }
        // Transient — retry on this same endpoint, then fall through to mirror
        if (res.status === 429 || res.status === 504) {
          lastError = new Error(`Overpass returned HTTP ${res.status}`);
          continue;
        }
        // Non-retryable HTTP — skip remaining attempts on this endpoint
        lastError = new Error(`Overpass returned HTTP ${res.status}`);
        break;
      } catch (err) {
        // Hard timeout — treat as transient (retry once on this endpoint, then
        // fall over to the next mirror).
        if (isTimeoutError(err)) {
          lastError = err;
          continue;
        }
        // Network error (DNS, CORS, connection refused) — try the mirror
        lastError = err;
        break;
      }
    }
  }
  // Re-throw the timeout DOMException as-is so the orchestrator can recognise
  // it via isTimeoutError() and surface a timeout-specific banner.
  if (isTimeoutError(lastError)) throw lastError;
  throw new Error(
    `Overpass API unavailable after retries${lastError instanceof Error ? `: ${lastError.message}` : ""}`,
  );
}

function validateOsmResponse(json: unknown): OsmResponse {
  if (
    typeof json !== "object" ||
    json === null ||
    !Array.isArray((json as Record<string, unknown>)["elements"])
  ) {
    throw new Error("Unexpected Overpass response shape");
  }
  return json as OsmResponse;
}

// ---------------------------------------------------------------------------
// Node resolution
// ---------------------------------------------------------------------------

function buildNodeMap(elements: OsmElement[]): Map<number, { lat: number; lon: number }> {
  const map = new Map<number, { lat: number; lon: number }>();
  for (const el of elements) {
    if (el.type === "node") {
      map.set(el.id, { lat: el.lat, lon: el.lon });
    }
  }
  return map;
}

function buildWayMap(elements: OsmElement[]): Map<number, OsmWay> {
  const map = new Map<number, OsmWay>();
  for (const el of elements) {
    if (el.type === "way") map.set(el.id, el);
  }
  return map;
}

// ---------------------------------------------------------------------------
// Multipolygon ring assembly
// ---------------------------------------------------------------------------

/**
 * Greedy head/tail join of way segments into closed rings of node ids.
 *
 * OSM multipolygon relations carry their outer boundary as one or more member
 * ways. Each member way is a polyline (open or closed); a closed ring is built
 * by walking ways end-to-end, reversing where needed. Open leftovers (broken
 * multipolygons) are dropped silently.
 */
function assembleRings(segments: number[][]): number[][] {
  const rings: number[][] = [];
  const pool: number[][] = segments.map((s) => s.slice());

  while (pool.length > 0) {
    let current = pool.shift()!;
    if (current.length < 2) continue;

    let progressed = true;
    while (progressed && current[0] !== current[current.length - 1]) {
      progressed = false;
      for (let i = 0; i < pool.length; i++) {
        const seg = pool[i];
        if (seg.length < 2) {
          pool.splice(i, 1);
          i--;
          continue;
        }
        const head = current[0];
        const tail = current[current.length - 1];
        const segHead = seg[0];
        const segTail = seg[seg.length - 1];
        if (tail === segHead) {
          current = current.concat(seg.slice(1));
          pool.splice(i, 1);
          progressed = true;
          break;
        }
        if (tail === segTail) {
          current = current.concat(seg.slice().reverse().slice(1));
          pool.splice(i, 1);
          progressed = true;
          break;
        }
        if (head === segTail) {
          current = seg.slice().concat(current.slice(1));
          pool.splice(i, 1);
          progressed = true;
          break;
        }
        if (head === segHead) {
          current = seg.slice().reverse().concat(current.slice(1));
          pool.splice(i, 1);
          progressed = true;
          break;
        }
      }
    }
    if (current.length >= 4 && current[0] === current[current.length - 1]) {
      rings.push(current);
    }
  }

  return rings;
}

/**
 * Resolve a multipolygon relation's outer member ways into one or more closed
 * rings of [lon, lat] vertices. Members with role !== "outer" are skipped
 * (inner rings would need Shape.holes plumbing — out of scope for v1).
 */
function relationOuterRings(
  rel: OsmRelation,
  wayMap: Map<number, OsmWay>,
  nodeMap: Map<number, { lat: number; lon: number }>,
): Array<Array<[number, number]>> {
  const outerSegments: number[][] = [];
  for (const m of rel.members) {
    if (m.type !== "way") continue;
    // Empty role on multipolygons is rare but legal — treat as outer.
    if (m.role !== "outer" && m.role !== "") continue;
    const w = wayMap.get(m.ref);
    if (w) outerSegments.push(w.nodes);
  }
  if (outerSegments.length === 0) return [];

  const rings = assembleRings(outerSegments);
  const out: Array<Array<[number, number]>> = [];
  for (const ringIds of rings) {
    const ring: Array<[number, number]> = [];
    for (const nodeId of ringIds) {
      const node = nodeMap.get(nodeId);
      if (node) ring.push([node.lon, node.lat]);
    }
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}

// ---------------------------------------------------------------------------
// OSM → Buildings (and Simple-3D-Buildings parts)
// ---------------------------------------------------------------------------

const DEFAULT_FLOORS = 3;
const DEFAULT_PART_HEIGHT = 6; // metres — used only when a part lacks every height tag

const ROOF_SHAPE_MAP: Record<string, RoofShape> = {
  pyramidal: "pyramidal",
  conical: "conical",
  cone: "conical",
  dome: "dome",
  onion: "onion",
};

/**
 * Tolerant parser for OSM dimension strings: `"54"`, `"54 m"`, `"54m"`,
 * `"177'4\""` etc. Strips trailing units; treats apostrophes as feet.
 */
function parseMetres(v: string | undefined): number | null {
  if (!v) return null;
  const trimmed = v.trim();
  if (trimmed.endsWith("'") || trimmed.includes("'")) {
    // Feet — uncommon in Europe but cheap to support.
    const feet = parseFloat(trimmed);
    return Number.isFinite(feet) && feet > 0 ? feet * 0.3048 : null;
  }
  const n = parseFloat(trimmed);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function partHeight(tags: Record<string, string>): number {
  return (
    parseMetres(tags["height"]) ??
    parseMetres(tags["building:height"]) ??
    (parseMetres(tags["building:levels"]) ? parseMetres(tags["building:levels"])! * 3.2 : null) ??
    DEFAULT_PART_HEIGHT
  );
}

function partMinHeight(tags: Record<string, string>): number {
  return (
    parseMetres(tags["min_height"]) ??
    parseMetres(tags["building:min_height"]) ??
    0
  );
}

function partRoofShape(tags: Record<string, string>): RoofShape | undefined {
  const raw = tags["roof:shape"]?.toLowerCase();
  if (!raw) return undefined;
  return ROOF_SHAPE_MAP[raw];
}

/**
 * Standard ray-casting point-in-polygon for world XZ coordinates.
 * Polygon is open (last vertex != first); we close it implicitly.
 */
function pointInRing(px: number, pz: number, ring: Array<[number, number]>): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    const intersects =
      zi > pz !== zj > pz &&
      px < ((xj - xi) * (pz - zi)) / (zj - zi || Number.EPSILON) + xi;
    if (intersects) inside = !inside;
  }
  return inside;
}

type ParentCandidate = { building: Building; bbox: [number, number, number, number] };

/**
 * Convert an Overpass response to Maquett Building objects.
 *
 * Three passes:
 *  1. **Parts** (`building:part=*`): emit an extruded volume per outer ring,
 *     using `min_height`/`height`/`roof:shape` directly. Parts always carry
 *     `Building.height`, so the renderer skips per-floor outlines and respects
 *     the metric extrusion.
 *  2. **Parents** (`building=*`, no `:part`): collected as candidates with
 *     their projected bbox. Each parent carries its own outline as a fallback.
 *  3. **Cover-test**: any parent whose bbox contains a part centroid is
 *     dropped — the parts are the visual mass and the parent outline would
 *     z-fight on top of them. Uncovered parents are emitted as before.
 *
 * Both passes handle `way` and `type=multipolygon` `relation` elements via
 * the same `relationOuterRings` machinery added in #22.
 */
export function osmFeaturesToBuildings(
  resp: OsmResponse,
  proj: Projection,
): Building[] {
  const nodeMap = buildNodeMap(resp.elements);
  const wayMap = buildWayMap(resp.elements);

  const parts: Building[] = [];
  const parents: ParentCandidate[] = [];

  const handleRing = (
    ring: Array<[number, number]>,
    tags: Record<string, string>,
    isPart: boolean,
  ): void => {
    if (isPart) {
      // OSM Simple-3D-Buildings: `height` is the top of the part above ground,
      // `min_height` is where it starts. The part's own extrusion is the
      // difference. Clamp so a malformed `min_height >= height` feature
      // collapses to ground-level rather than going negative.
      const topY = partHeight(tags);
      const baseY = partMinHeight(tags);
      const extrusionH = Math.max(0.1, topY - baseY);
      const roofShape = partRoofShape(tags);
      const roofHeight = parseMetres(tags["roof:height"]) ?? undefined;
      const b = polygonToBuilding(ring, proj, tags, DEFAULT_FLOORS, {
        baseY,
        height: extrusionH,
        roofShape,
        roofHeight,
      });
      if (b) parts.push(b);
      return;
    }
    const b = polygonToBuilding(ring, proj, tags, DEFAULT_FLOORS);
    if (!b || !b.footprint) return;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of b.footprint) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    parents.push({ building: b, bbox: [minX, minZ, maxX, maxZ] });
  };

  for (const el of resp.elements) {
    const tags = el.tags ?? {};
    const isPart = !!tags["building:part"];
    const isBuilding = !!tags["building"];
    if (!isPart && !isBuilding) continue;

    if (el.type === "way") {
      const ring: Array<[number, number]> = [];
      for (const nodeId of el.nodes) {
        const node = nodeMap.get(nodeId);
        if (node) ring.push([node.lon, node.lat]);
      }
      handleRing(ring, tags, isPart);
      continue;
    }

    if (el.type === "relation") {
      if (tags["type"] !== "multipolygon") continue;
      const rings = relationOuterRings(el, wayMap, nodeMap);
      for (const ring of rings) {
        handleRing(ring, tags, isPart);
      }
    }
  }

  // Cover test: drop parents whose bbox contains any part centroid AND whose
  // polygon also contains it. Bbox pre-filter keeps this O(P + B) on average.
  const partsCentroids = parts.map((p) => [p.x, p.z] as const);
  const uncoveredParents: Building[] = [];
  for (const parent of parents) {
    const [minX, minZ, maxX, maxZ] = parent.bbox;
    let covered = false;
    for (const [px, pz] of partsCentroids) {
      if (px < minX || px > maxX || pz < minZ || pz > maxZ) continue;
      if (parent.building.footprint && pointInRing(px, pz, parent.building.footprint)) {
        covered = true;
        break;
      }
    }
    if (!covered) uncoveredParents.push(parent.building);
  }

  return [...uncoveredParents, ...parts];
}

// ---------------------------------------------------------------------------
// OSM → Road paths
// ---------------------------------------------------------------------------

/**
 * Convert an Overpass response to arrays of projected [worldX, worldZ] tuples.
 * Filters out non-driveable highway types (footways, paths, service roads etc.).
 */
export function osmFeaturesToRoadPaths(
  resp: OsmResponse,
  proj: Projection,
): RoadPath[] {
  const nodeMap = buildNodeMap(resp.elements);
  const paths: RoadPath[] = [];

  for (const el of resp.elements) {
    if (el.type !== "way") continue;
    const tags = el.tags ?? {};
    const highway = tags["highway"];
    if (!highway) continue;
    if (EXCLUDED_HIGHWAY_TAGS.has(highway)) continue;

    const coords: Array<[number, number]> = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) coords.push(lonLatToWorld(node.lon, node.lat, proj));
    }

    if (coords.length >= 2) paths.push({ coords, class: highway });
  }

  return paths;
}

// ---------------------------------------------------------------------------
// OSM → Landscape areas (parks, forests, water)
// ---------------------------------------------------------------------------

const PARK_LANDUSE = new Set([
  "forest",
  "grass",
  "meadow",
  "recreation_ground",
  "village_green",
  "cemetery",
]);
const PARK_LEISURE = new Set([
  "park",
  "garden",
  "pitch",
  "nature_reserve",
]);
const PARK_NATURAL = new Set(["wood", "scrub", "heath"]);
const WATER_NATURAL = new Set(["water"]);
const WATER_WATERWAY = new Set(["riverbank", "dock"]);

const MIN_LANDSCAPE_AREA = 25; // m² — drop tiny slivers (pixel-noise OSM polys)

function detectLandscapeKind(tags: Record<string, string>): LandscapeArea["kind"] | null {
  if (tags["landuse"] && PARK_LANDUSE.has(tags["landuse"])) return "park";
  if (tags["leisure"] && PARK_LEISURE.has(tags["leisure"])) return "park";
  if (tags["natural"] && PARK_NATURAL.has(tags["natural"])) return "park";
  if (tags["natural"] && WATER_NATURAL.has(tags["natural"])) return "water";
  if (tags["water"]) return "water";
  if (tags["waterway"] && WATER_WATERWAY.has(tags["waterway"])) return "water";
  return null;
}

function pushLandscapeRing(
  out: LandscapeArea[],
  kind: LandscapeArea["kind"],
  ringLonLat: Array<[number, number]>,
  proj: Projection,
): void {
  const ring: Array<[number, number]> = ringLonLat.map(([lon, lat]) =>
    lonLatToWorld(lon, lat, proj),
  );
  if (ring.length >= 2) {
    // Drop closing duplicate so ExtrudeGeometry / ShapeGeometry doesn't see a degenerate edge.
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) ring.pop();
  }
  if (ring.length < 3) return;
  if (polygonAreaSqM(ring) < MIN_LANDSCAPE_AREA) return;
  out.push({ kind, ring });
}

/**
 * Convert an Overpass response into landscape polygons.
 *
 * Way path: walk node refs into a ring directly.
 * Relation path: gate on `type=multipolygon`, assemble outer rings via
 * `relationOuterRings`. One LandscapeArea per outer ring. Inner rings
 * (water-in-park, park-with-pond) are not subtracted — landscape renders as
 * flat slabs, so a future park slab simply gets overpainted by a water slab
 * if both are tagged.
 */
export function osmFeaturesToLandscape(
  resp: OsmResponse,
  proj: Projection,
): LandscapeArea[] {
  const nodeMap = buildNodeMap(resp.elements);
  const wayMap = buildWayMap(resp.elements);
  const out: LandscapeArea[] = [];

  for (const el of resp.elements) {
    if (el.type === "way") {
      const tags = el.tags ?? {};
      const kind = detectLandscapeKind(tags);
      if (!kind) continue;

      const ringLonLat: Array<[number, number]> = [];
      for (const nodeId of el.nodes) {
        const node = nodeMap.get(nodeId);
        if (node) ringLonLat.push([node.lon, node.lat]);
      }
      pushLandscapeRing(out, kind, ringLonLat, proj);
      continue;
    }

    if (el.type === "relation") {
      const tags = el.tags ?? {};
      const kind = detectLandscapeKind(tags);
      if (!kind) continue;
      if (tags["type"] !== "multipolygon") continue;

      const rings = relationOuterRings(el, wayMap, nodeMap);
      for (const ring of rings) {
        pushLandscapeRing(out, kind, ring, proj);
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// OSM → Tree points
// ---------------------------------------------------------------------------

const DEFAULT_TREE_RADIUS = 2.5;

export function osmFeaturesToTrees(
  resp: OsmResponse,
  proj: Projection,
): TreePoint[] {
  const out: TreePoint[] = [];
  for (const el of resp.elements) {
    if (el.type !== "node") continue;
    const tags = el.tags ?? {};
    if (tags["natural"] !== "tree") continue;
    const [x, z] = lonLatToWorld(el.lon, el.lat, proj);
    let radius = DEFAULT_TREE_RADIUS;
    const diam = tags["diameter_crown"];
    if (diam) {
      const d = parseFloat(diam);
      if (Number.isFinite(d) && d > 0) radius = d / 2;
    }
    out.push({ x, z, radius });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function polygonAreaSqM(ring: Array<[number, number]>): number {
  // Shoelace formula. World units are metres so result is m².
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  }
  return Math.abs(a) / 2;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
