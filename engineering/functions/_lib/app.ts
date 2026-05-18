import { Hono } from "hono";
import {
  AWS_TERRAIN_TILES_URL,
  NOMINATIM_REVERSE_URL,
  NOMINATIM_SEARCH_URL,
  OPEN_METEO_ELEVATION_URL,
} from "./upstreams";
import { fetchUpstream, proxyOverpass, relay } from "./proxy";

// Backend Phase 1 — transparent proxy. Every route forwards to the same
// upstream the client hits today and relays the response unchanged. No caching,
// no keys, no provider logic (those are Backend Phase 2). Scoped under /api so
// Pages static/SPA serving is untouched.
export const app = new Hono().basePath("/api");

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
