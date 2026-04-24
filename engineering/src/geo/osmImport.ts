import type { Building } from "../scene/buildings";
import { polygonToBuilding, lonLatToWorld } from "./coordinateConvert";
import type { BBox, Projection, RoadPath } from "./types";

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

const EXCLUDED_HIGHWAY_TAGS = new Set([
  "footway",
  "path",
  "cycleway",
  "pedestrian",
  "steps",
  "service",
  "track",
  "proposed",
  "construction",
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
  // [out:json] ensures JSON response; bbox filter applied globally
  return `[out:json][bbox:${south},${west},${north},${east}];
(
  way["building"];
  way["highway"];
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

    const path: RoadPath = [];
    for (const nodeId of el.nodes) {
      const node = nodeMap.get(nodeId);
      if (node) path.push(lonLatToWorld(node.lon, node.lat, proj));
    }

    if (path.length >= 2) paths.push(path);
  }

  return paths;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
