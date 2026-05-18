import type { Building, RoofShape } from "../scene/buildings";
import {
  polygonToBuilding,
  lonLatToWorld,
  type BuildingOptions,
} from "./coordinateConvert";
import { fetchWithTimeout, isTimeoutError, MAQUETT_USER_AGENT } from "./httpClient";
import type {
  BBox,
  DetailFlags,
  LandscapeArea,
  MonumentMarker,
  Projection,
  RoadPath,
  TreePoint,
  WallSegment,
} from "./types";
import { polygonAreaXZ } from "../scene/geometry";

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

function buildOverpassQuery(bbox: BBox, detail: DetailFlags): string {
  const { south, west, north, east } = bbox;
  // [out:json] ensures JSON response; bbox filter applied globally.
  // Phase E adds landscape (parks/forests/grass), water bodies, and standalone
  // trees. Multipolygon support (issue #22): relations carry the geometry for
  // mosques, cathedrals, palaces, large parks etc. The trailing `>;` recurses
  // into relation members so member ways and their nodes ride back in `out
  // skel qt;` — no `out geom;` needed.
  //
  // Phase B (ADR-036): per-feature toggles append optional segments. Each
  // toggle's segments are gated so OFF imports don't pay any extra Overpass
  // payload cost. The order of segments is irrelevant for the engine; we
  // append in the same order as the DETAIL_FLAGS registry so the query string
  // reads in the same order as the UI rows.
  const parts: string[] = [
    `way["building"];`,
    `relation["building"];`,
    `way["building:part"];`,
    `relation["building:part"];`,
    `way["highway"];`,
    `way["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"];`,
    `relation["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"];`,
    `way["leisure"~"park|garden|pitch|nature_reserve"];`,
    `relation["leisure"~"park|garden|pitch|nature_reserve"];`,
    `way["natural"~"wood|scrub|heath|water"];`,
    `relation["natural"~"wood|scrub|heath|water"];`,
    `way["water"];`,
    `relation["water"];`,
    `way["waterway"~"riverbank|dock"];`,
    `relation["waterway"~"riverbank|dock"];`,
    `way["leisure"="swimming_pool"];`,
    `relation["leisure"="swimming_pool"];`,
    `way["amenity"="fountain"];`,
    `relation["amenity"="fountain"];`,
    `way["man_made"="reflecting_pool"];`,
    `relation["man_made"="reflecting_pool"];`,
    `way["natural"="coastline"];`,
    `node["natural"="tree"];`,
    // ADR-040: landmark + monument segments are unconditional. Historic /
    // tourism ways arrive as buildings; way-tagged towers / obelisks /
    // chimneys arrive as buildings; node-tagged memorials / obelisks /
    // towers arrive as monument markers.
    `way["historic"];`,
    `relation["historic"];`,
    `way["tourism"="attraction"];`,
    `relation["tourism"="attraction"];`,
    `way["man_made"~"tower|obelisk|chimney"];`,
    `node["historic"~"memorial|monument"];`,
    `node["man_made"~"obelisk|tower"];`,
  ];
  if (detail.walls) {
    parts.push(
      `way["barrier"~"wall|city_wall|fence|retaining_wall"];`,
      `relation["barrier"~"wall|city_wall"];`,
    );
  }
  if (detail.plazas) {
    parts.push(
      `way["place"="square"];`,
      `way["highway"="pedestrian"]["area"="yes"];`,
      `way["amenity"="marketplace"];`,
    );
  }
  return `[out:json][bbox:${south},${west},${north},${east}];
(
  ${parts.join("\n  ")}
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
 *
 * Phase B (ADR-036): `detail` gates extra Overpass query segments — landmarks,
 * monuments, walls, plazas — without changing retry/fallover behaviour.
 */
export async function fetchOsmData(
  bbox: BBox,
  detail: DetailFlags,
  endpoints: readonly string[] = OVERPASS_ENDPOINTS,
): Promise<OsmResponse> {
  const query = buildOverpassQuery(bbox, detail);
  const body = `data=${encodeURIComponent(query)}`;
  let lastError: unknown = null;

  for (const url of endpoints) {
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
 * Resolve a multipolygon relation's member ways into closed outer + inner
 * rings of [lon, lat] vertices. Each role assembles independently so a
 * relation with two outer ways and one inner way produces two outers and
 * one inner, not three rings of mixed roles.
 *
 * Phase C (ADR-036) added the inner pass — pre-Phase-C this returned
 * outers only and the function was named `relationOuterRings`. Inners
 * feed `Building.holes` (ADR-039 made this unconditional); landscape
 * consumers still ignore inners (separate ADR if we want park-with-pond
 * holes).
 *
 * Members with role !== "outer" / "inner" / "" are skipped. Empty role
 * on multipolygons is rare but legal — treated as outer (the existing
 * convention pre-Phase-C).
 */
function relationRings(
  rel: OsmRelation,
  wayMap: Map<number, OsmWay>,
  nodeMap: Map<number, { lat: number; lon: number }>,
): {
  outers: Array<Array<[number, number]>>;
  inners: Array<Array<[number, number]>>;
} {
  const outerSegments: number[][] = [];
  const innerSegments: number[][] = [];
  for (const m of rel.members) {
    if (m.type !== "way") continue;
    const w = wayMap.get(m.ref);
    if (!w) continue;
    if (m.role === "outer" || m.role === "") outerSegments.push(w.nodes);
    else if (m.role === "inner") innerSegments.push(w.nodes);
  }

  const ctx = `relation ${rel.id}${rel.tags?.["name"] ? ` (${rel.tags["name"]})` : ""}`;

  const ringsFromSegments = (
    segments: number[][],
    label: string,
  ): Array<Array<[number, number]>> => {
    if (segments.length === 0) return [];
    const ringsIds = assembleRings(segments, `${ctx} ${label}`);
    const out: Array<Array<[number, number]>> = [];
    for (const ringIds of ringsIds) {
      const ring: Array<[number, number]> = [];
      for (const nodeId of ringIds) {
        const node = nodeMap.get(nodeId);
        if (node) ring.push([node.lon, node.lat]);
      }
      if (ring.length >= 3) out.push(ring);
    }
    return out;
  };

  return {
    outers: ringsFromSegments(outerSegments, "outer"),
    inners: ringsFromSegments(innerSegments, "inner"),
  };
}

// ---------------------------------------------------------------------------
// OSM → Buildings (and Simple-3D-Buildings parts)
// ---------------------------------------------------------------------------

const DEFAULT_FLOORS = 3;
const DEFAULT_PART_HEIGHT = 6; // metres — used only when a part lacks every height tag

// Pre-Phase-C shapes — radius-driven cone family. Always recognised on parts;
// pre-Phase-C, parents weren't given roof shapes at all.
// Cone-family `roof:shape` values applied to `building:part` features. Other
// values fall through as `undefined` so the renderer leaves the part cap-less.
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

function roofShapeFromTags(tags: Record<string, string>): RoofShape | undefined {
  const raw = tags["roof:shape"]?.toLowerCase();
  if (!raw) return undefined;
  return ROOF_SHAPE_MAP[raw];
}

// ADR-040: way-tagged towers / obelisks / chimneys are admitted into the
// buildings stream alongside any `building=*` feature so the unified
// Buildings layer carries them. The set drives the `man_made` admission
// fallback in `osmFeaturesToBuildings` — historic / tourism ways already
// admit through the `building=*` / multipolygon paths.
const TOWER_TAG_VALUES = new Set(["tower", "obelisk", "chimney"]);

/**
 * Standard ray-casting point-in-polygon for world XZ coordinates.
 * Polygon is open (last vertex != first); we close it implicitly.
 * Exported for the shared `assembleParentsAndParts` cover-test (also used by
 * the Overture building_part path — BACKEND_PHASE_6 SPEC).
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

/**
 * A parent building outline + its world-XZ AABB, fed to the shared
 * `assembleParentsAndParts` cover-test. Exported so the Overture
 * `building_part` path produces the identical input shape (BACKEND_PHASE_6).
 */
export type ParentCandidate = {
  building: Building;
  bbox: [number, number, number, number];
};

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
 *
 * ADR-040: every imported building is generic — historic / religious /
 * landmark / tower kinds were dropped from the data model along with the
 * warm-sandstone tint. Way-tagged towers / obelisks / chimneys are still
 * admitted as buildings (they carry no `building` tag normally) so the
 * unified Buildings layer covers them.
 */
export function osmFeaturesToBuildings(
  resp: OsmResponse,
  proj: Projection,
  detail: DetailFlags,
): Building[] {
  const nodeMap = buildNodeMap(resp.elements);
  const wayMap = buildWayMap(resp.elements);

  const parts: Building[] = [];
  const parents: ParentCandidate[] = [];

  const handleRing = (
    ring: Array<[number, number]>,
    tags: Record<string, string>,
    isPart: boolean,
    relationInners: Array<Array<[number, number]>>,
  ): void => {
    if (isPart) {
      // OSM Simple-3D-Buildings: `height` is the top of the part above ground,
      // `min_height` is where it starts. The part's own extrusion is the
      // difference. Clamp so a malformed `min_height >= height` feature
      // collapses to ground-level rather than going negative.
      const topY = partHeight(tags);
      const baseY = partMinHeight(tags);
      const extrusionH = Math.max(0.1, topY - baseY);
      // Parts carry cone-family `roof:shape` values (pyramidal / dome / etc.).
      // ADR-041 retired the broader bbox-based set; non-cone tags resolve
      // to `undefined` and leave the part cap-less.
      const roofShape = roofShapeFromTags(tags);
      const roofHeight = parseMetres(tags["roof:height"]) ?? undefined;
      const b = polygonToBuilding(ring, proj, tags, DEFAULT_FLOORS, {
        baseY,
        height: extrusionH,
        roofShape,
        roofHeight,
      });
      if (b) {
        parts.push(b);
      }
      return;
    }
    // Assemble parent options from `detail` flags. Each is independently
    // gated, so toggling one off does not affect the others.
    const opts: BuildingOptions = {};
    if (relationInners.length > 0) {
      // ADR-039: courtyards are unconditional default behaviour. Multipolygon
      // inner rings always cut holes through the extruded geometry — no
      // import-time flag.
      opts.holes = relationInners;
    }
    if (detail.terrainHugging) {
      opts.terrainHug = true;
    }
    const b = polygonToBuilding(ring, proj, tags, DEFAULT_FLOORS, opts);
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
    // OSM convention: `building:part=no` is the explicit opt-out used on
    // Simple-3D-Buildings parent envelopes ("this is NOT a part"). Any
    // other value — `yes`, `roof` (skillion sections of complex parts,
    // 8 of these on the Tour Eiffel alone), or future variants — is a
    // part. A naive `!!tags["building:part"]` was truthy for the literal
    // "no" and routed envelopes (Tour Eiffel way 5013364: `=no`,
    // `height=330`, `tourism=attraction`) into the part branch, where
    // they bypassed the cover test and overlapped their real parts. A
    // strict `=== "yes"` swung too far the other way and dropped `=roof`
    // entirely (no `building` tag → skipped by the gate below), removing
    // the Tour Eiffel's 4–115 m skirts and leaving its upper hourglass
    // visibly floating.
    const partTag = tags["building:part"];
    const isPart = partTag !== undefined && partTag !== "no";
    const isBuilding = !!tags["building"];
    // ADR-040: way-tagged towers / obelisks / chimneys carry no `building`
    // tag normally, so admit them here as ordinary buildings — the unified
    // Buildings layer covers them and there's no longer a kind distinction.
    const isTowerWay =
      el.type === "way" &&
      !!tags["man_made"] &&
      TOWER_TAG_VALUES.has(tags["man_made"].toLowerCase());
    if (!isPart && !isBuilding && !isTowerWay) continue;

    if (el.type === "way") {
      const ring: Array<[number, number]> = [];
      for (const nodeId of el.nodes) {
        const node = nodeMap.get(nodeId);
        if (node) ring.push([node.lon, node.lat]);
      }
      // Single-way buildings have no multipolygon inners; pass `[]` so the
      // courtyard branch in `handleRing` is a no-op.
      handleRing(ring, tags, isPart, []);
      continue;
    }

    if (el.type === "relation") {
      if (tags["type"] !== "multipolygon") continue;
      const { outers, inners } = relationRings(el, wayMap, nodeMap);
      // Phase C (ADR-036) / ADR-039: inners apply only to parent buildings
      // — parts are stand-alone volumes, not multipolygons. Inner rings
      // flow through `handleRing` directly to `Building.holes` (no flag
      // gate after ADR-039).
      for (const ring of outers) {
        handleRing(ring, tags, isPart, isPart ? [] : inners);
      }
    }
  }

  // Shared cover-test + name propagation — factored so the Overture
  // building_part path runs the IDENTICAL logic (the subtle Eiffel
  // bbox-vs-polygon nuance cannot diverge — BACKEND_PHASE_6 SPEC). Behaviour
  // is unchanged from the inlined version (guarded by the Eiffel/Test-Tower
  // regression test in osmImport.test.ts).
  return assembleParentsAndParts(parents, parts);
}

/**
 * Cover-test + parent-name propagation, shared by the OSM and Overture
 * building/`building:part` paths.
 *
 * Drop parents whose bbox contains any part centroid AND whose polygon also
 * contains it. Bbox pre-filter keeps this O(P + B) on average. Name
 * propagation: when the parent is dropped, propagate its `name` to any part
 * whose centroid lands inside the parent's BBOX — looser than the polygon test
 * by design. Some landmark envelopes (Eiffel Tower: 129-vertex outline tracing
 * tightly around the 4 legs, hollow center) have parts whose centroids sit in
 * the bbox but outside the polygon — the leg-skirts spanning the central
 * cavity. The strict pointInRing test misses them and they fall back to
 * `Building #N`. Bbox containment catches them. We still use the polygon test
 * to GATE the drop (so we don't drop a parent whose bbox merely brushes an
 * unrelated part), but once the parent is confirmed covered, every part inside
 * its bbox is assumed to belong to it.
 *
 * Pure except it mutates `parts[i].name` in place to propagate the parent
 * name (the established semantics — the caller owns freshly-built parts).
 * Returns `[...uncoveredParents, ...parts]`.
 */
export function assembleParentsAndParts(
  parents: ParentCandidate[],
  parts: Building[],
): Building[] {
  const partsCentroids = parts.map((p) => [p.x, p.z] as const);
  const uncoveredParents: Building[] = [];
  for (const parent of parents) {
    const [minX, minZ, maxX, maxZ] = parent.bbox;
    const bboxIndices: number[] = [];
    let coveredByPolygon = false;
    for (let i = 0; i < partsCentroids.length; i++) {
      const [px, pz] = partsCentroids[i];
      if (px < minX || px > maxX || pz < minZ || pz > maxZ) continue;
      bboxIndices.push(i);
      if (
        !coveredByPolygon &&
        parent.building.footprint &&
        pointInRing(px, pz, parent.building.footprint)
      ) {
        coveredByPolygon = true;
      }
    }
    if (!coveredByPolygon) {
      uncoveredParents.push(parent.building);
      continue;
    }
    // Parent is dropped — propagate its name to every part in its bbox
    // that has none of its own. First-parent wins for overlapping bboxes
    // (rare; matches the existing break-on-first-cover semantics). A part
    // with its own explicit OSM name (e.g. "Pilier Nord") is preserved.
    const parentName = parent.building.name;
    if (parentName) {
      for (const i of bboxIndices) {
        if (parts[i].name === undefined) parts[i].name = parentName;
      }
    }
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

// Exported (additive — no behaviour change) so the Overture road converter
// reuses the exact same bbox clip the OSM road converter uses (BACKEND_PHASE_5).
export function clipPolylineToBbox(coords: Pt[], W: number, H: number): Pt[][] {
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

// Exported (additive) so the Overture landscape converter applies the exact
// same area floor + small/large-water threshold (BACKEND_PHASE_5).
export const MIN_LANDSCAPE_AREA = 25; // m² — drop tiny slivers (pixel-noise OSM polys)
// Water polygons smaller than this are classified as "small": they still render
// as a flat slab, but they don't carve a basin into the terrain mesh. Tag-based
// "always small" kinds (pools, fountains, reflecting pools) bypass this check.
export const SMALL_WATER_AREA_M2 = 500;

function detectLandscapeKind(
  tags: Record<string, string>,
  detail: DetailFlags,
): LandscapeArea["kind"] | null {
  if (tags["landuse"] && PARK_LANDUSE.has(tags["landuse"])) return "park";
  if (tags["leisure"] && PARK_LEISURE.has(tags["leisure"])) return "park";
  if (tags["natural"] && PARK_NATURAL.has(tags["natural"])) return "park";
  if (tags["natural"] && WATER_NATURAL.has(tags["natural"])) return "water";
  if (tags["water"]) return "water";
  if (tags["waterway"] && WATER_WATERWAY.has(tags["waterway"])) return "water";
  if (tags["leisure"] === "swimming_pool") return "water";
  if (tags["amenity"] === "fountain") return "water";
  if (tags["man_made"] === "reflecting_pool") return "water";
  // Phase B (ADR-036): plaza recognition. Three OSM tag patterns cover the
  // vast majority of real-world plazas — `place=square` (Sultanahmet), the
  // pedestrian-area combo (Time Square / Trafalgar / etc.), and the
  // marketplace tag. Each one gates on `detail.plazas` so an OFF import
  // doesn't accidentally tint a footway.
  if (detail.plazas) {
    if (tags["place"] === "square") return "plaza";
    if (tags["highway"] === "pedestrian" && tags["area"] === "yes") return "plaza";
    if (tags["amenity"] === "marketplace") return "plaza";
  }
  return null;
}

// OSM frequently maps rooftop pools as a `leisure=swimming_pool` polygon
// stacked on a `building=*` polygon — we have no z-resolution for that, so
// rooftop pools currently plant their slab at ground elevation. Acceptable
// limitation; ground-level pools are the visually important case.
function isAlwaysSmallWater(tags: Record<string, string>): boolean {
  return (
    tags["leisure"] === "swimming_pool" ||
    tags["amenity"] === "fountain" ||
    tags["man_made"] === "reflecting_pool"
  );
}

function pushLandscapeRing(
  out: LandscapeArea[],
  kind: LandscapeArea["kind"],
  ringLonLat: Array<[number, number]>,
  proj: Projection,
  tags: Record<string, string>,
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
  const area = polygonAreaXZ(ring);
  if (area < MIN_LANDSCAPE_AREA) return;
  if (kind === "water") {
    const subKind: "small" | "large" =
      isAlwaysSmallWater(tags) || area < SMALL_WATER_AREA_M2 ? "small" : "large";
    out.push({ kind, subKind, ring });
    return;
  }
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
 *
 * Phase B (ADR-036): when `detail.plazas` is on, `place=square` /
 * `highway=pedestrian + area=yes` / `amenity=marketplace` features emit
 * `LandscapeArea.kind="plaza"` for the renderer's stone-slab branch.
 */
export function osmFeaturesToLandscape(
  resp: OsmResponse,
  proj: Projection,
  detail: DetailFlags,
): LandscapeArea[] {
  const nodeMap = buildNodeMap(resp.elements);
  const wayMap = buildWayMap(resp.elements);
  const out: LandscapeArea[] = [];

  for (const el of resp.elements) {
    if (el.type === "way") {
      const tags = el.tags ?? {};
      const kind = detectLandscapeKind(tags, detail);
      if (!kind) continue;

      const ringLonLat: Array<[number, number]> = [];
      for (const nodeId of el.nodes) {
        const node = nodeMap.get(nodeId);
        if (node) ringLonLat.push([node.lon, node.lat]);
      }
      pushLandscapeRing(out, kind, ringLonLat, proj, tags);
      continue;
    }

    if (el.type === "relation") {
      const tags = el.tags ?? {};
      const kind = detectLandscapeKind(tags, detail);
      if (!kind) continue;
      if (tags["type"] !== "multipolygon") continue;

      // Landscape currently uses outer rings only — inner rings (water-in-park,
      // park-with-pond) would need slab subtraction beyond `THREE.Shape.holes`
      // since the slabs render as draped meshes, not extrusions. Separate ADR
      // if we want it.
      const { outers } = relationRings(el, wayMap, nodeMap);
      for (const ring of outers) {
        pushLandscapeRing(out, kind, ring, proj, tags);
      }
    }
  }

  const seaPolygons = synthesiseSeaPolygons(resp, proj);
  for (const sea of seaPolygons) out.push(sea);

  const parkCount = out.filter((a) => a.kind === "park").length;
  const plazaCount = out.filter((a) => a.kind === "plaza").length;
  const waterAreas = out.filter((a) => a.kind === "water");
  const waterLarge = waterAreas.filter((a) => a.subKind !== "small").length;
  const waterSmall = waterAreas.filter((a) => a.subKind === "small").length;
  console.debug(
    `[osmImport] landscape: ${parkCount} park, ${plazaCount} plaza, ${waterAreas.length} water (large=${waterLarge}, small=${waterSmall}) — ${out.length} total, ${seaPolygons.length} synthesised from coastline`,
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
//   3. project + clip each chain to the bbox, then REVERSE each projected
//      chain (see orientation note below),
//   4. walk each open reversed arc forward (sea on math-RIGHT) and traverse
//      the bbox boundary CW between arcs (CW around bbox in (x, z) keeps the
//      interior — i.e. the sea — on math-RIGHT) to close one polygon per
//      disconnected sea region.
//
// Orientation note: coordinateConvert.ts projects +lat → −z (the data
// convention is `+Z = south`, so the camera's lean toward +Z places south at
// the bottom of the screen). The lon→X axis is preserved, so projection from
// WGS84 to (x, z) is a Z-axis REFLECTION — orientation-reversing. OSM's
// "land-on-left, sea-on-right" walking semantics flip across that reflection,
// so a forward-projected coastline puts sea on the math-LEFT. We reverse the
// projected node order before clipping, which flips left/right back, restoring
// "sea on math-right" in the (x, z) plane — and that matches the bbox CW
// traversal (which keeps the bbox interior on math-right throughout).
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

export function synthesiseSeaPolygons(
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

  // 3. Project + clip each open chain to the bbox. Reverse the projected
  //    array before clipping so the walk direction has sea on the math-right
  //    (see orientation note above) — the projection is a Z-axis reflection
  //    that flipped left/right, and reversing the walk order flips them back.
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
    projected.reverse();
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

      // Find next arc CW from this arc's exit. Self-pairing (e === cur) is
      // allowed: a coastline that crosses the bbox 4+ times produces arcs
      // whose own sStart is sometimes the closest CW from their sExit. Both
      // cur and seed are exempt from the visited filter (cur was just marked
      // visited at the top of this iteration) so the loop can close.
      let next: ArcEntry | null = null;
      let bestD = Infinity;
      for (const e of entries) {
        if (visited.has(e.idx) && e.idx !== seed.idx && e.idx !== cur.idx) continue;
        let d = e.sStart - cur.sExit;
        if (d <= 0) d += PERIMETER;
        if (d < bestD) {
          bestD = d;
          next = e;
        }
      }

      if (!next) {
        // Defensive: cur is always a candidate, so this is unreachable.
        walkBboxCWAddCorners(cur.sExit, seed.sStart, PERIMETER, corners, ring);
        break;
      }

      // Mid-chain self-loop (cur ≠ seed, next === cur): close back to
      // seed.sStart so the partial chain doesn't orphan. The seed-self case
      // (cur === seed === next) has next.sStart === seed.sStart and falls
      // through to the natural `next.idx === seed.idx` break below.
      if (next.idx === cur.idx && cur.idx !== seed.idx) {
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
    if (ring.length >= 3 && polygonAreaXZ(ring) >= MIN_LANDSCAPE_AREA) {
      polygons.push({ kind: "water", subKind: "large", ring });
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
// OSM → Wall segments  (Phase B, ADR-036)
// ---------------------------------------------------------------------------
//
// Walks `way["barrier"~"wall|city_wall|fence|retaining_wall"]` features into
// projected polylines. The renderer (`scene/walls.ts`) extrudes one box per
// consecutive node pair along `path`, so we leave clipping to the renderer
// and just hand back full projected polylines here. (Walls outside the bbox
// are extremely rare since the Overpass bbox filter applies to nodes; the
// occasional clipped poly looks fine as a low extrusion.)

const WALL_BARRIER_VALUES = new Set([
  "wall",
  "city_wall",
  "fence",
  "retaining_wall",
]);

// Exported (additive) so Overture barriers get byte-identical default
// height/thickness per kind as OSM walls (BACKEND_PHASE_5).
export function defaultWallHeight(kind: WallSegment["kind"]): number {
  return kind === "wall" || kind === "city_wall" ? 3.0 : 2.0;
}

export function defaultWallThickness(kind: WallSegment["kind"]): number {
  if (kind === "wall" || kind === "city_wall") return 0.4;
  if (kind === "retaining_wall") return 0.4;
  return 0.15; // fence
}

export function osmFeaturesToWalls(
  resp: OsmResponse,
  proj: Projection,
): WallSegment[] {
  const nodeMap = buildNodeMap(resp.elements);
  const out: WallSegment[] = [];

  for (const el of resp.elements) {
    if (el.type !== "way") continue;
    const tags = el.tags ?? {};
    const barrier = tags["barrier"]?.toLowerCase();
    if (!barrier || !WALL_BARRIER_VALUES.has(barrier)) continue;

    const path: Array<[number, number]> = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) path.push(lonLatToWorld(node.lon, node.lat, proj));
    }
    if (path.length < 2) continue;

    // Drop a closing duplicate if present — the renderer walks node pairs and
    // a duplicate pair produces a zero-length box geometry.
    const first = path[0];
    const last = path[path.length - 1];
    if (first[0] === last[0] && first[1] === last[1]) path.pop();
    if (path.length < 2) continue;

    const kind = barrier as WallSegment["kind"];
    const height = parseMetres(tags["height"]) ?? defaultWallHeight(kind);
    const thickness = parseMetres(tags["thickness"]) ?? defaultWallThickness(kind);
    out.push({
      id: crypto.randomUUID(),
      path,
      height,
      thickness,
      kind,
    });
  }

  console.debug(`[osmImport] walls: ${out.length} segments`);
  return out;
}

// ---------------------------------------------------------------------------
// OSM → Monument markers  (Phase B, ADR-036)
// ---------------------------------------------------------------------------
//
// Walks `node["historic"~"memorial|monument"]` and `node["man_made"="obelisk"]`
// features into projected point markers. Way-tagged towers go through the
// buildings converter with `kind="tower"` instead — those carry a real
// footprint and get extruded as buildings; this converter is just for true
// point features. Way `man_made=obelisk` is rare (Cleopatra's Needle in
// London is one) and currently flows through the buildings path; we don't
// double-emit a marker for it.

function deriveMonumentKind(
  tags: Record<string, string>,
): MonumentMarker["kind"] | null {
  const historic = tags["historic"]?.toLowerCase();
  if (historic === "memorial") return "memorial";
  if (historic === "monument") return "monument";
  const manMade = tags["man_made"]?.toLowerCase();
  if (manMade === "obelisk") return "obelisk";
  return null;
}

export function osmFeaturesToMonumentMarkers(
  resp: OsmResponse,
  proj: Projection,
): MonumentMarker[] {
  const out: MonumentMarker[] = [];
  for (const el of resp.elements) {
    if (el.type !== "node") continue;
    const tags = el.tags ?? {};
    const kind = deriveMonumentKind(tags);
    if (!kind) continue;
    const [x, z] = lonLatToWorld(el.lon, el.lat, proj);
    const marker: MonumentMarker = {
      id: crypto.randomUUID(),
      x,
      z,
      kind,
    };
    if (tags["name"]) marker.name = tags["name"];
    out.push(marker);
  }
  console.debug(`[osmImport] monuments: ${out.length} markers`);
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
