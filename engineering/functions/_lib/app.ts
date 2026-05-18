import { Hono } from "hono";
import {
  AWS_TERRAIN_TILES_URL,
  NOMINATIM_REVERSE_URL,
  NOMINATIM_SEARCH_URL,
  OPEN_METEO_ELEVATION_URL,
  OPENTOPOGRAPHY_DEFAULT_DEMTYPE,
  OPENTOPOGRAPHY_GLOBALDEM_URL,
} from "./upstreams";
import { fetchUpstream, proxyOverpass, relay } from "./proxy";
import { decodeGeoTiff, resampleRasterToGrid } from "./cog";
import {
  bboxCacheKey,
  quantiseGrid,
  readCachedGrid,
  writeCachedGrid,
} from "./elevationCache";
import { buildGlobaldemUrl, parseElevationQuery } from "./elevationQuery";
import {
  fetchOvertureBuildings,
  fetchOvertureRoads,
  fetchOvertureBase,
} from "./overtureSource";

// `@cloudflare/workers-types` is global via tsconfig.functions.json, so
// R2Bucket / KVNamespace are referenced unimported.
type Bindings = {
  // OpenTopography key — a Pages environment SECRET, never committed (ADR-052 /
  // OMC non-negotiable). Absent in dev/prod until provisioned → the
  // opentopography route 503s and the client falls back to keyless AWS.
  OPENTOPOGRAPHY_API_KEY?: string;
  ELEV_CACHE?: R2Bucket;
  ELEV_META?: KVNamespace;
};

// Phase 1 routes are transparent proxies (forward + relay unchanged). Phase 2
// adds ONE non-proxy route — /elevation/opentopography — which holds the key,
// decodes + resamples server-side, and caches. Everything stays scoped under
// /api so Pages static/SPA serving is untouched.
export const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

app.get("/health", (c) =>
  c.json({ ok: true, service: "maquett-api", phase: 1 }),
);

// POST /api/osm — Overpass passthrough (+ server-side mirror/retry).
app.post("/osm", async (c) => {
  const body = await c.req.text(); // `data=<url-encoded Overpass QL>`
  return proxyOverpass(body);
});

// Elevation passthroughs. The routes mirror the upstream URL shape so the
// client only swaps a URL prefix (pure, no per-provider request rebuilding):
//   open-meteo: `${base}?latitude=..&longitude=..`
//   aws:        `${base}/${z}/${x}/${y}.png`

app.get("/elevation/openmeteo", async (c) => {
  const res = await fetchUpstream(
    `${OPEN_METEO_ELEVATION_URL}${new URL(c.req.url).search}`,
  );
  return relay(res);
});

// `:y` arrives as "<y>.png" (client builds `${base}/${z}/${x}/${y}.png`);
// strip the suffix before forwarding to the terrarium bucket.
app.get("/elevation/aws/:z/:x/:y", async (c) => {
  const z = c.req.param("z");
  const x = c.req.param("x");
  const y = c.req.param("y").replace(/\.png$/, "");
  const res = await fetchUpstream(`${AWS_TERRAIN_TILES_URL}/${z}/${x}/${y}.png`);
  return relay(res);
});

// GET /api/elevation/opentopography?south&north&west&east&cols&rows&demtype
// Backend Phase 2 — the only keyed, non-proxy route. Holds the OpenTopography
// key server-side, fetches the bbox-clipped GeoTIFF, decodes + resamples to the
// adaptive grid, caches in R2/KV. On no-key / upstream / decode failure it
// returns a non-2xx and the CLIENT falls back to the keyless AWS path
// (BACKEND_PHASE_2 SPEC Step-0 refinement). The key-bearing URL is never logged.
app.get("/elevation/opentopography", async (c) => {
  const q = parseElevationQuery(
    new URL(c.req.url).searchParams,
    OPENTOPOGRAPHY_DEFAULT_DEMTYPE,
  );
  if (!q) {
    return c.json({ error: "bad bbox/grid params" }, 400);
  }
  const { bbox, cols, rows, demtype } = q;

  const key = c.env.OPENTOPOGRAPHY_API_KEY;
  if (!key) {
    return c.json({ error: "opentopography unavailable (no key)" }, 503);
  }

  const cacheKey = bboxCacheKey("opentopography", demtype, bbox, cols, rows);
  const attribution = `Elevation: OpenTopography globaldem (${demtype}).`;

  try {
    const cached = await readCachedGrid(
      c.env.ELEV_CACHE,
      c.env.ELEV_META,
      cacheKey,
    );
    if (cached) {
      return c.json({ ...cached, attribution, cached: true });
    }

    const url = buildGlobaldemUrl(
      OPENTOPOGRAPHY_GLOBALDEM_URL,
      demtype,
      bbox,
      key,
    );
    const res = await fetchUpstream(url);
    if (!res.ok) {
      // Bad / unauthorised key surfaces here as 401/403 (NOT the catch). Log
      // status only — never `url`, it carries the API_Key.
      console.warn(
        `[api/elevation/opentopography] upstream error ${res.status} — serving keyless AWS fallback`,
      );
      return c.json(
        { error: "opentopography upstream error", upstreamStatus: res.status },
        502,
      );
    }
    const raster = await decodeGeoTiff(await res.arrayBuffer());
    const grid = resampleRasterToGrid(raster, bbox, cols, rows);
    const payload = { width: cols, height: rows, data: quantiseGrid(grid) };

    await writeCachedGrid(
      c.env.ELEV_CACHE,
      c.env.ELEV_META,
      cacheKey,
      payload,
      {
        ts: Date.now(),
        provider: "opentopography",
        demtype,
        attribution,
      },
    );

    return c.json({ ...payload, attribution, cached: false });
  } catch (err) {
    // Decode/resample/network failure (incl. a missing nodejs_compat flag
    // breaking geotiff.js). Log `err` + static context only — never `url`,
    // it carries the API_Key. Without this the failure is invisible: the
    // client falls back to keyless AWS and Phase 2 looks "working".
    console.error("[api/elevation/opentopography] clip failed — serving keyless AWS fallback", err);
    return c.json({ error: "opentopography clip failed" }, 502);
  }
});

// GET /api/buildings/overture?south&north&west&east
// Backend Phase 4 — keyless: HTTP-range-reads Overture's public buildings
// PMTiles, decodes the covering MVT tiles, clips to the bbox, returns a compact
// feature list. Backend Phase 6 — the SAME tile pass also reads the
// `building_part` layer (Simple-3D stacked massing) and returns it as the
// additive `parts` field; `features` + `count` are unchanged so a Phase-4
// client keeps working. On ANY failure the CLIENT falls back to OSM (the
// orchestrator fetches OSM in parallel, so the fallback is zero-cost). No key;
// nothing sensitive to log — the console.error mirrors Phase 3's observability rule.
app.get("/buildings/overture", async (c) => {
  const u = new URL(c.req.url);
  const num = (k: string) => Number(u.searchParams.get(k));
  const south = num("south");
  const north = num("north");
  const west = num("west");
  const east = num("east");
  if (![south, north, west, east].every((v) => Number.isFinite(v))) {
    return c.json({ error: "bad bbox params" }, 400);
  }
  try {
    const { buildings, parts } = await fetchOvertureBuildings({
      south,
      north,
      west,
      east,
    });
    return c.json({
      features: buildings,
      parts,
      count: buildings.length,
      attribution: "Buildings: Overture Maps.",
    });
  } catch (err) {
    console.error(
      "[api/buildings/overture] failed — client falls back to OSM",
      err,
    );
    return c.json({ error: "overture buildings failed" }, 502);
  }
});

// GET /api/roads/overture?south&north&west&east
// Backend Phase 5 — keyless: range-reads Overture's `transportation` PMTiles,
// returns road centrelines + class. ANY failure → CLIENT falls back to the OSM
// road stream (orchestrator fetches OSM in parallel; zero-cost). Same shape +
// observability rule as /buildings/overture.
app.get("/roads/overture", async (c) => {
  const u = new URL(c.req.url);
  const num = (k: string) => Number(u.searchParams.get(k));
  const south = num("south");
  const north = num("north");
  const west = num("west");
  const east = num("east");
  if (![south, north, west, east].every((v) => Number.isFinite(v))) {
    return c.json({ error: "bad bbox params" }, 400);
  }
  try {
    const features = await fetchOvertureRoads({ south, north, west, east });
    return c.json({
      features,
      count: features.length,
      attribution: "Roads: Overture Maps, © OpenStreetMap contributors.",
    });
  } catch (err) {
    console.error(
      "[api/roads/overture] failed — client falls back to OSM",
      err,
    );
    return c.json({ error: "overture roads failed" }, 502);
  }
});

// GET /api/base/overture?south&north&west&east
// Backend Phase 5 — keyless: ONE range-read pass over Overture's `base`
// PMTiles yields both landscape (water + land_use parks/plazas) and walls
// (infrastructure barriers) — archive-aligned endpoint (BACKEND_PHASE_5 SPEC).
// ANY failure → CLIENT falls back to the OSM landscape + walls streams.
app.get("/base/overture", async (c) => {
  const u = new URL(c.req.url);
  const num = (k: string) => Number(u.searchParams.get(k));
  const south = num("south");
  const north = num("north");
  const west = num("west");
  const east = num("east");
  if (![south, north, west, east].every((v) => Number.isFinite(v))) {
    return c.json({ error: "bad bbox params" }, 400);
  }
  try {
    const { landscape, walls } = await fetchOvertureBase({
      south,
      north,
      west,
      east,
    });
    return c.json({
      landscape,
      walls,
      count: landscape.length + walls.length,
      attribution:
        "Base (water/land/walls): Overture Maps, © OpenStreetMap contributors.",
    });
  } catch (err) {
    console.error(
      "[api/base/overture] failed — client falls back to OSM",
      err,
    );
    return c.json({ error: "overture base failed" }, 502);
  }
});

// GET /api/geocode — Nominatim /search passthrough (forward geocoding).
app.get("/geocode", async (c) => {
  const res = await fetchUpstream(
    `${NOMINATIM_SEARCH_URL}${new URL(c.req.url).search}`,
  );
  return relay(res);
});

// GET /api/reverse — Nominatim /reverse passthrough (best-effort place name).
app.get("/reverse", async (c) => {
  const res = await fetchUpstream(
    `${NOMINATIM_REVERSE_URL}${new URL(c.req.url).search}`,
  );
  return relay(res);
});
