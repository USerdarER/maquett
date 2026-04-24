import type { Building } from "../scene/buildings";
import { polygonToBuilding, lonLatToWorld } from "./coordinateConvert";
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

type OsmElement = OsmNode | OsmWay;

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
  // trees — same call so we keep request count flat.
  return `[out:json][bbox:${south},${west},${north},${east}];
(
  way["building"];
  way["highway"];
  way["landuse"~"forest|grass|meadow|recreation_ground|village_green|cemetery"];
  way["leisure"~"park|garden|pitch|nature_reserve"];
  way["natural"~"wood|scrub|heath|water"];
  way["water"];
  way["waterway"~"riverbank|dock"];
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
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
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
        // Network error (DNS, CORS, connection refused) — try the mirror
        lastError = err;
        break;
      }
    }
  }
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

// ---------------------------------------------------------------------------
// OSM → Buildings
// ---------------------------------------------------------------------------

const DEFAULT_FLOORS = 3;

/**
 * Convert an Overpass response to Maquett Building objects.
 * Only way elements tagged `building` are processed.
 */
export function osmFeaturesToBuildings(
  resp: OsmResponse,
  proj: Projection,
): Building[] {
  const nodeMap = buildNodeMap(resp.elements);
  const buildings: Building[] = [];

  for (const el of resp.elements) {
    if (el.type !== "way") continue;
    const tags = el.tags ?? {};
    if (!tags["building"]) continue;

    // Reconstruct polygon ring from node refs
    const ring: Array<[number, number]> = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) ring.push([node.lon, node.lat]);
    }

    const building = polygonToBuilding(ring, proj, tags, DEFAULT_FLOORS);
    if (building) buildings.push(building);
  }

  return buildings;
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

/**
 * Convert an Overpass response into landscape polygons.
 * Multipolygon relations are not handled — outer ring only.
 */
export function osmFeaturesToLandscape(
  resp: OsmResponse,
  proj: Projection,
): LandscapeArea[] {
  const nodeMap = buildNodeMap(resp.elements);
  const out: LandscapeArea[] = [];

  for (const el of resp.elements) {
    if (el.type !== "way") continue;
    const tags = el.tags ?? {};

    let kind: LandscapeArea["kind"] | null = null;
    if (tags["landuse"] && PARK_LANDUSE.has(tags["landuse"])) kind = "park";
    else if (tags["leisure"] && PARK_LEISURE.has(tags["leisure"])) kind = "park";
    else if (tags["natural"] && PARK_NATURAL.has(tags["natural"])) kind = "park";
    else if (tags["natural"] && WATER_NATURAL.has(tags["natural"])) kind = "water";
    else if (tags["water"]) kind = "water";
    else if (tags["waterway"] && WATER_WATERWAY.has(tags["waterway"])) kind = "water";
    if (!kind) continue;

    const ring: Array<[number, number]> = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) ring.push(lonLatToWorld(node.lon, node.lat, proj));
    }
    if (ring.length >= 3) {
      // Drop closing duplicate so ExtrudeGeometry / ShapeGeometry doesn't see a degenerate edge.
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (first[0] === last[0] && first[1] === last[1]) ring.pop();
    }
    if (ring.length < 3) continue;
    if (polygonAreaSqM(ring) < MIN_LANDSCAPE_AREA) continue;

    out.push({ kind, ring });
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
