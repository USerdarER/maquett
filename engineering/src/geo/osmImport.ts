import type { Building, RoofShape } from "../scene/buildings";
import { polygonToBuilding, lonLatToWorld } from "./coordinateConvert";
import { fetchWithTimeout, isTimeoutError, MAQUETT_USER_AGENT } from "./httpClient";
import type { BBox, LandscapeArea, Polygon, Projection, RoadPath, TreePoint } from "./types";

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

// Keep service roads, footways, paths, cycleways, and pedestrian streets — for
// park/campus/old-town sites these are the dominant network and need to read.
// Drop only non-walkable, speculative, or non-typical-path features.
const EXCLUDED_HIGHWAY_TAGS = new Set([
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

/**
 * Convert a [lon, lat] ring to the Overpass `poly:` filter argument
 * ("lat lon lat lon …"). The ring is auto-closed (last == first).
 */
function polyFilterArg(ring: Polygon): string {
  if (ring.length === 0) return "";
  const first = ring[0];
  const last = ring[ring.length - 1];
  const closed = first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
  return closed.map(([lon, lat]) => `${lat} ${lon}`).join(" ");
}

// Per-statement template list. Either the [bbox:…] global filter (rectangle
// mode) OR a per-statement (poly:"…") suffix (polygon mode) is applied —
// `poly:` is NOT a valid Overpass global setting (returns 400 Bad Request).
const OSM_STATEMENTS = [
  'way["building"]',
  'relation["building"]',
  'way["building:part"]',
  'relation["building:part"]',
  'way["highway"]',
  'way["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"]',
  'relation["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"]',
  'way["leisure"~"park|garden|pitch|nature_reserve"]',
  'relation["leisure"~"park|garden|pitch|nature_reserve"]',
  'way["natural"~"wood|scrub|heath|water"]',
  'relation["natural"~"wood|scrub|heath|water"]',
  'way["water"]',
  'relation["water"]',
  'way["waterway"~"riverbank|dock"]',
  'relation["waterway"~"riverbank|dock"]',
  'way["natural"="coastline"]',
  'node["natural"="tree"]',
];

function buildOverpassQuery(bbox: BBox, polygonLonLat?: Polygon): string {
  // Phase E adds landscape (parks/forests/grass), water bodies, and standalone
  // trees. Multipolygon support (issue #22): relations carry the geometry for
  // mosques, cathedrals, palaces, large parks etc. The trailing `>;` recurses
  // into relation members so member ways and their nodes ride back in `out
  // skel qt;` — no `out geom;` needed.
  const usePoly = polygonLonLat && polygonLonLat.length >= 3;
  const polySuffix = usePoly ? `(poly:"${polyFilterArg(polygonLonLat)}")` : "";
  const globalFilter = usePoly
    ? ""
    : `[bbox:${bbox.south},${bbox.west},${bbox.north},${bbox.east}]`;
  const body = OSM_STATEMENTS.map((s) => `  ${s}${polySuffix};`).join("\n");
  return `[out:json]${globalFilter};
(
${body}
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
export async function fetchOsmData(bbox: BBox, polygonLonLat?: Polygon): Promise<OsmResponse> {
  const query = buildOverpassQuery(bbox, polygonLonLat);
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
 * by walking ways end-to-end, reversing where needed.
 *
 * If the greedy walk leaves an open chain (a single way of the relation was
 * truncated or its tail node isn't in the response — Overpass can do this on
 * very large multipolygons), force-close it by appending the head. A small
 * gap on a long perimeter is invisible at world scale, and graceful
 * degradation beats silently dropping the entire feature. A console.warn
 * surfaces the topology issue for diagnosis.
 */
function assembleRings(segments: number[][], context?: string): number[][] {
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

    if (current.length < 4) continue;

    if (current[0] !== current[current.length - 1]) {
      // Open chain — force-close so large multipolygons (e.g. a reservoir
      // perimeter) survive a missing member node from Overpass.
      console.warn(
        `[osmImport] ring did not close${context ? ` for ${context}` : ""}; force-closing ${current.length}-vertex chain`,
      );
      current.push(current[0]);
    }

    rings.push(current);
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

  const ctx = `relation ${rel.id}${rel.tags?.["name"] ? ` (${rel.tags["name"]})` : ""}`;
  const rings = assembleRings(outerSegments, ctx);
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
export function pointInRing(px: number, pz: number, ring: Array<[number, number]>): boolean {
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
// Polyline clipping (Liang–Barsky)
// ---------------------------------------------------------------------------
//
// Overpass returns full ways whose nodes touch the query bbox, but a way's
// nodes can extend far outside it. Without clipping, imported roads radiate
// well past the terrain block (most visible since the terrain became a
// finite volumetric solid). Clip each polyline to the AABB [0, 0]×[W, H]
// before emitting RoadPath; sub-paths that exit and re-enter the bbox split
// into multiple paths.

type Pt = [number, number];

function clipSegmentToBbox(
  a: Pt,
  b: Pt,
  W: number,
  H: number,
): { a2: Pt; b2: Pt; aClipped: boolean; bClipped: boolean } | null {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  let tEnter = 0;
  let tExit = 1;
  const ps = [-dx, dx, -dz, dz];
  const qs = [a[0], W - a[0], a[1], H - a[1]];
  for (let i = 0; i < 4; i++) {
    if (ps[i] === 0) {
      if (qs[i] < 0) return null;
      continue;
    }
    const t = qs[i] / ps[i];
    if (ps[i] < 0) {
      if (t > tExit) return null;
      if (t > tEnter) tEnter = t;
    } else {
      if (t < tEnter) return null;
      if (t < tExit) tExit = t;
    }
  }
  if (tEnter > tExit) return null;
  return {
    a2: [a[0] + tEnter * dx, a[1] + tEnter * dz],
    b2: [a[0] + tExit * dx, a[1] + tExit * dz],
    aClipped: tEnter > 0,
    bClipped: tExit < 1,
  };
}

function clipPolylineToBbox(coords: Pt[], W: number, H: number): Pt[][] {
  const out: Pt[][] = [];
  let current: Pt[] = [];
  for (let i = 0; i < coords.length - 1; i++) {
    const seg = clipSegmentToBbox(coords[i], coords[i + 1], W, H);
    if (!seg) {
      if (current.length >= 2) out.push(current);
      current = [];
      continue;
    }
    if (current.length === 0 || seg.aClipped) {
      if (current.length >= 2) out.push(current);
      current = [seg.a2];
    }
    current.push(seg.b2);
    if (seg.bClipped) {
      if (current.length >= 2) out.push(current);
      current = [];
    }
  }
  if (current.length >= 2) out.push(current);
  return out;
}

/**
 * Segment-vs-segment intersection in world XZ. Both parameters constrained
 * to [0, 1]; parallel/collinear pairs return null. The returned `t` is the
 * parameter along (a, b), used by clipPolylineToPolygon to order crossings.
 */
function segmentSegmentIntersectXZ(
  a: Pt,
  b: Pt,
  c: Pt,
  d: Pt,
): { x: number; z: number; t: number } | null {
  const rx = b[0] - a[0];
  const rz = b[1] - a[1];
  const sx = d[0] - c[0];
  const sz = d[1] - c[1];
  const denom = rx * sz - rz * sx;
  if (Math.abs(denom) < 1e-10) return null;
  const t = ((c[0] - a[0]) * sz - (c[1] - a[1]) * sx) / denom;
  const u = ((c[0] - a[0]) * rz - (c[1] - a[1]) * rx) / denom;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: a[0] + t * rx, z: a[1] + t * rz, t };
}

/**
 * Clip an open polyline (ordered points in world XZ) against a polygon
 * ring (open; last vertex != first; we close it implicitly). Returns
 * 0..N sub-paths covering the portions of the polyline inside the polygon.
 *
 * Handles concave polygons. Algorithm — midpoint sampling:
 *   For each polyline segment, find every crossing against polygon edges
 *   (segment-vs-segment, both parameters in [0, 1]). Sort crossings by
 *   parameter along the polyline segment. Each consecutive pair of
 *   parameters defines a span; sample its midpoint with pointInRing and
 *   emit the span if inside. Adjacent inside spans across segments stay
 *   connected (we don't double-add the shared vertex).
 *
 * Sampling per span (instead of toggling state on each crossing) makes
 * this immune to parity bugs from polyline segments that graze a polygon
 * vertex — both half-edges report a near-duplicate crossing, and the
 * spans on either side classify themselves correctly.
 */
export function clipPolylineToPolygon(coords: Pt[], polygon: Pt[]): Pt[][] {
  if (coords.length < 2 || polygon.length < 3) return [];

  const out: Pt[][] = [];
  let current: Pt[] = [];

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];

    const crossings: Array<{ x: number; z: number; t: number }> = [];
    for (let j = 0; j < polygon.length; j++) {
      const c = polygon[j];
      const d = polygon[(j + 1) % polygon.length];
      const hit = segmentSegmentIntersectXZ(a, b, c, d);
      if (hit) crossings.push(hit);
    }
    crossings.sort((x, y) => x.t - y.t);

    const points: Pt[] = [a];
    for (const c of crossings) points.push([c.x, c.z]);
    points.push(b);

    for (let s = 0; s < points.length - 1; s++) {
      const p0 = points[s];
      const p1 = points[s + 1];
      const xMid = (p0[0] + p1[0]) / 2;
      const zMid = (p0[1] + p1[1]) / 2;
      if (pointInRing(xMid, zMid, polygon)) {
        if (current.length === 0) {
          current.push(p0);
        } else {
          const last = current[current.length - 1];
          if (last[0] !== p0[0] || last[1] !== p0[1]) current.push(p0);
        }
        current.push(p1);
      } else {
        if (current.length >= 2) out.push(current);
        current = [];
      }
    }
  }

  if (current.length >= 2) out.push(current);
  return out;
}

// ---------------------------------------------------------------------------
// OSM → Road paths
// ---------------------------------------------------------------------------

/**
 * Convert an Overpass response to arrays of projected [worldX, worldZ] tuples.
 * Each way's polyline is clipped against the bbox AABB; ways outside the
 * bbox are dropped, ways that straddle the edge produce one sub-path per
 * inside-interval. Filters out non-driveable highway types (steps, tracks).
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

    if (coords.length < 2) continue;
    const subPaths = clipPolylineToBbox(coords, proj.worldWidth, proj.worldHeight);
    for (const sub of subPaths) {
      paths.push({ coords: sub, class: highway });
    }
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

  const seaPolygons = synthesiseSeaPolygons(resp, proj);
  for (const sea of seaPolygons) out.push(sea);

  const parkCount = out.filter((a) => a.kind === "park").length;
  const waterCount = out.filter((a) => a.kind === "water").length;
  console.debug(
    `[osmImport] landscape: ${parkCount} park, ${waterCount} water (${out.length} total, ${seaPolygons.length} synthesised from coastline)`,
  );
  return out;
}

// ---------------------------------------------------------------------------
// OSM coastline → synthesised sea polygons
// ---------------------------------------------------------------------------
//
// OSM models the open sea as the implied right-hand side of `natural=coastline`
// ways (land on left, sea on right). To render the sea as a polygon we
//   1. pull all coastline ways from the response,
//   2. concatenate adjacent ways into longer chains via shared end nodes,
//   3. project + clip each chain to the bbox,
//   4. walk each open clipped arc forward (sea on math-RIGHT) and traverse
//      the bbox boundary CW between arcs (CW around bbox in (x, z) keeps the
//      interior — i.e. the sea — on math-RIGHT) to close one polygon per
//      disconnected sea region.
//
// Orientation note: coordinateConvert.ts projects +lat → +z, so +Z is north
// in this codebase. OSM's "land-on-left, sea-on-right" rule for ways therefore
// means sea is on the math-right of the projected way direction (rotate way
// direction 90° CW). CW around the bbox keeps the bbox interior on math-right
// throughout, so arc and bbox traversals contribute consistently.
//
// Closed island chains (closed loops entirely inside the bbox) are skipped
// in v1 — without inner-ring support the sea polygon will cover them. See
// the "out of scope" section of the plan.

const COASTLINE_BBOX_EPS = 1e-3; // metres — float tolerance for "on bbox edge"

type CoastlineChain = {
  /** OSM node ids in chain order. */
  nodeIds: number[];
  /** Whether nodeIds[0] === nodeIds[last] (a closed loop / island). */
  closed: boolean;
};

/**
 * Greedy head/tail merge of coastline ways into longer chains. Mirrors
 * `assembleRings` but does NOT force-close — open chains stay open (typical
 * case: a coastline that extends well beyond our bbox).
 */
function concatenateCoastlineWays(ways: OsmWay[]): CoastlineChain[] {
  const pool: number[][] = ways.map((w) => w.nodes.slice());
  const out: CoastlineChain[] = [];

  while (pool.length > 0) {
    let current = pool.shift()!;
    if (current.length < 2) continue;

    let progressed = true;
    while (progressed) {
      progressed = false;
      // Stop extending if already a closed loop.
      if (current[0] === current[current.length - 1]) break;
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

    out.push({
      nodeIds: current,
      closed: current[0] === current[current.length - 1],
    });
  }
  return out;
}

/**
 * Cyclic parameter on the bbox boundary, going CW from the (0, 0) corner.
 *
 *   W edge (x=0,  z 0→H)  →  s ∈ [0,         H]
 *   N edge (z=H,  x 0→W)  →  s ∈ [H,         H+W]
 *   E edge (x=W,  z H→0)  →  s ∈ [H+W,       2H+W]
 *   S edge (z=0,  x W→0)  →  s ∈ [2H+W,      2H+2W]
 *
 * Returns -1 if the point is not on the bbox boundary (within tolerance).
 */
function bboxParam(p: Pt, W: number, H: number): number {
  if (Math.abs(p[0]) < COASTLINE_BBOX_EPS) {
    return Math.max(0, Math.min(H, p[1]));
  }
  if (Math.abs(p[1] - H) < COASTLINE_BBOX_EPS) {
    return H + Math.max(0, Math.min(W, p[0]));
  }
  if (Math.abs(p[0] - W) < COASTLINE_BBOX_EPS) {
    return H + W + (H - Math.max(0, Math.min(H, p[1])));
  }
  if (Math.abs(p[1]) < COASTLINE_BBOX_EPS) {
    return 2 * H + W + (W - Math.max(0, Math.min(W, p[0])));
  }
  return -1;
}

/**
 * Append bbox corners that fall strictly between fromS and toS (CW) to `ring`.
 * Special case `fromS === toS`: walk the entire perimeter (all four corners).
 * That happens when a single arc starts and ends at the same boundary point —
 * the sea wraps the bbox.
 */
function walkBboxCWAddCorners(
  fromS: number,
  toS: number,
  perimeter: number,
  corners: Array<{ p: Pt; s: number }>,
  ring: Pt[],
): void {
  let d = toS - fromS;
  if (d < COASTLINE_BBOX_EPS) d += perimeter;
  // Collect candidates with their wrap-adjusted CW distance from `fromS`,
  // then push in ascending-distance order. Iterating `corners` in source-
  // array order would emit them as `[(0,0), (0,H), (W,H), (W,0)]` regardless
  // of where on the perimeter we started — for any walk that crosses 2+
  // corners, that produces a self-intersecting ring (e.g. arc on the E edge
  // walking back to its start: the four corners must enter the ring as
  // (W,0) → (0,0) → (0,H) → (W,H), not in source order).
  const queued: Array<{ cd: number; p: Pt }> = [];
  for (const c of corners) {
    let cd = c.s - fromS;
    if (cd < COASTLINE_BBOX_EPS) cd += perimeter;
    if (cd > 0 && cd < d) queued.push({ cd, p: c.p });
  }
  queued.sort((a, b) => a.cd - b.cd);
  for (const q of queued) ring.push([q.p[0], q.p[1]]);
}

function synthesiseSeaPolygons(
  resp: OsmResponse,
  proj: Projection,
): LandscapeArea[] {
  const W = proj.worldWidth;
  const H = proj.worldHeight;

  // 1. Collect coastline ways.
  const coastlineWays: OsmWay[] = [];
  for (const el of resp.elements) {
    if (el.type !== "way") continue;
    if ((el.tags ?? {})["natural"] === "coastline") coastlineWays.push(el);
  }
  if (coastlineWays.length === 0) return [];

  // 2. Concatenate by shared end nodes.
  const chains = concatenateCoastlineWays(coastlineWays);

  // 3. Project + clip each open chain to the bbox.
  const nodeMap = buildNodeMap(resp.elements);
  const arcs: Pt[][] = [];
  for (const chain of chains) {
    if (chain.closed) continue; // island — skipped in v1
    const projected: Pt[] = [];
    for (const id of chain.nodeIds) {
      const node = nodeMap.get(id);
      if (node) projected.push(lonLatToWorld(node.lon, node.lat, proj));
    }
    if (projected.length < 2) continue;
    const subs = clipPolylineToBbox(projected, W, H);
    for (const sub of subs) {
      if (sub.length >= 2) arcs.push(sub);
    }
  }
  if (arcs.length === 0) return [];

  // 4. Walk arcs + bbox edges CW to form sea polygons.
  const PERIMETER = 2 * (W + H);
  const corners: Array<{ p: Pt; s: number }> = [
    { p: [0, 0], s: 0 },
    { p: [0, H], s: H },
    { p: [W, H], s: H + W },
    { p: [W, 0], s: 2 * H + W },
  ];

  type ArcEntry = { idx: number; sStart: number; sExit: number };
  const entries: ArcEntry[] = [];
  for (let i = 0; i < arcs.length; i++) {
    const a = arcs[i];
    const sStart = bboxParam(a[0], W, H);
    const sExit = bboxParam(a[a.length - 1], W, H);
    // Defensive: clip should always place endpoints on the boundary; drop
    // arcs that don't (e.g. a coastline way that terminates mid-bbox due to
    // truncated OSM data). Surface a warn so a real-world regression here is
    // debuggable — mirrors the diagnostic added to assembleRings.
    if (sStart < 0 || sExit < 0) {
      console.warn(
        `[osmImport] sea-polygon arc has off-boundary endpoint (sStart=${sStart}, sExit=${sExit}); dropping arc`,
      );
      continue;
    }
    entries.push({ idx: i, sStart, sExit });
  }
  if (entries.length === 0) return [];

  const visited = new Set<number>();
  const polygons: LandscapeArea[] = [];

  for (const seed of entries) {
    if (visited.has(seed.idx)) continue;
    const ring: Pt[] = [];
    let cur: ArcEntry = seed;
    const SAFETY = entries.length * 4 + 10;
    let steps = 0;
    while (steps++ < SAFETY) {
      visited.add(cur.idx);
      const arc = arcs[cur.idx];
      for (let i = 0; i < arc.length; i++) ring.push(arc[i]);

      // Find next arc CW from this arc's exit. Allow seed to be revisited so
      // the loop can close.
      let next: ArcEntry | null = null;
      let bestD = Infinity;
      for (const e of entries) {
        if (e.idx === cur.idx) continue;
        if (visited.has(e.idx) && e.idx !== seed.idx) continue;
        let d = e.sStart - cur.sExit;
        if (d <= 0) d += PERIMETER;
        if (d < bestD) {
          bestD = d;
          next = e;
        }
      }

      if (!next) {
        // Single-arc case: close the polygon by walking bbox CW back to seed.
        walkBboxCWAddCorners(cur.sExit, seed.sStart, PERIMETER, corners, ring);
        break;
      }

      walkBboxCWAddCorners(cur.sExit, next.sStart, PERIMETER, corners, ring);

      if (next.idx === seed.idx) break;
      cur = next;
    }

    // Drop a closing duplicate if walkBboxCWAddCorners happened to land exactly
    // on the start vertex (unusual but possible).
    if (ring.length >= 2) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] === last[0] && first[1] === last[1]) ring.pop();
    }
    if (ring.length >= 3 && polygonAreaSqM(ring) >= MIN_LANDSCAPE_AREA) {
      polygons.push({ kind: "water", ring });
    }
  }

  return polygons;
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
