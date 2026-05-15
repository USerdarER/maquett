import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { importFromBbox, type ImportStep } from "./importOrchestrator";
import { ImportError } from "./types";
import type { BBox } from "./types";

const BBOX: BBox = { north: 41.0009, south: 41.0, west: 28.9, east: 28.9009 };

// Open-Meteo elevation responses are an `{ elevation: [...] }` shape.
function elevationResponse(values: number[]): Response {
  return new Response(JSON.stringify({ elevation: values }), { status: 200 });
}

// Overpass responses are an `{ elements: [...] }` shape. Empty elements is
// the canonical "we got a clean response but the bbox is empty" state — every
// converter (`osmFeaturesToBuildings`, …) tolerates it and returns `[]`.
function overpassResponse(elements: unknown[] = []): Response {
  return new Response(JSON.stringify({ elements }), { status: 200 });
}

// Default 3D import does 10x10 = 100 elevation samples in 25-batch chunks → 4
// Open-Meteo GETs. Returns a fresh mock each call so test scenarios can mix
// in their own per-URL behaviour.
function defaultElevationBatches(): Response[] {
  return [
    elevationResponse(Array.from({ length: 25 }, () => 0)),
    elevationResponse(Array.from({ length: 25 }, () => 0)),
    elevationResponse(Array.from({ length: 25 }, () => 0)),
    elevationResponse(Array.from({ length: 25 }, () => 0)),
  ];
}

/**
 * Set up `globalThis.fetch` so it dispatches by URL substring:
 *   - "open-meteo"  → next item from the elevation queue
 *   - "overpass"    → next item from the overpass queue
 * Queue items can be a Response or a thrown value (Error / DOMException).
 */
function installFetchRouter(
  elevation: Array<Response | Error | DOMException>,
  overpass: Array<Response | Error | DOMException>,
): ReturnType<typeof vi.fn> {
  const elevationQueue = [...elevation];
  const overpassQueue = [...overpass];
  const mock = vi.fn(async (url: string) => {
    const queue = url.includes("open-meteo")
      ? elevationQueue
      : url.includes("overpass")
        ? overpassQueue
        : null;
    if (!queue) throw new Error(`fetch router: unexpected URL ${url}`);
    const next = queue.shift();
    if (next === undefined) throw new Error(`fetch router: queue empty for ${url}`);
    if (next instanceof Response) return next;
    throw next;
  });
  vi.stubGlobal("fetch", mock);
  return mock;
}

describe("importFromBbox — success paths", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("3D mode: fetches elevation + OSM and returns a fully-shaped ImportedScene", async () => {
    installFetchRouter(defaultElevationBatches(), [overpassResponse([])]);

    const scene = await importFromBbox(BBOX);

    expect(scene.bbox).toEqual(BBOX);
    expect(scene.mode).toBe("3d");
    expect(scene.elevationGrid.width).toBe(10);
    expect(scene.elevationGrid.height).toBe(10);
    expect(scene.elevationGrid.data.length).toBe(100);
    // Real converters with empty OSM produce empty collections — exercises
    // every converter without needing OSM fixtures.
    expect(scene.buildings).toEqual([]);
    expect(scene.roadPaths).toEqual([]);
    expect(scene.landscape).toEqual([]);
    expect(scene.trees).toEqual([]);
    expect(scene.walls).toEqual([]);
    expect(scene.monuments).toEqual([]);
    // Projection-derived world dimensions are stamped on the scene.
    expect(scene.worldWidth).toBeGreaterThan(0);
    expect(scene.worldHeight).toBeGreaterThan(0);
  });

  it("Flat mode: skips the Open-Meteo fetch entirely (synthesises a 2x2 zero grid)", async () => {
    // Queue ONLY the Overpass response — if the orchestrator tried Open-Meteo
    // the router would throw "queue empty for …" and the test would fail.
    const mock = installFetchRouter([], [overpassResponse([])]);

    const scene = await importFromBbox(BBOX, { mode: "flat" });

    expect(scene.mode).toBe("flat");
    expect(scene.elevationGrid.width).toBe(2);
    expect(scene.elevationGrid.height).toBe(2);
    expect(Array.from(scene.elevationGrid.data)).toEqual([0, 0, 0, 0]);
    // Confirm via the mock's calls that no Open-Meteo URL was ever hit.
    const urls = mock.mock.calls.map((c) => c[0] as string);
    expect(urls.some((u) => u.includes("open-meteo"))).toBe(false);
    expect(urls.some((u) => u.includes("overpass"))).toBe(true);
  });

  it("invokes onProgress in order: elevation → osm → building", async () => {
    installFetchRouter(defaultElevationBatches(), [overpassResponse([])]);
    const steps: ImportStep[] = [];
    const onProgress = vi.fn((step: ImportStep) => steps.push(step));

    await importFromBbox(BBOX, { onProgress });

    expect(steps).toEqual(["elevation", "osm", "building"]);
  });

  it("elevationProvider='aws-terrain-tiles' routes through AWS S3 instead of Open-Meteo", async () => {
    // The AWS path decodes terrarium PNGs via createImageBitmap +
    // OffscreenCanvas — both browser-only APIs that jsdom lacks. Stub them so
    // the decode step short-circuits to an all-zero tile; pixel correctness is
    // covered by awsTerrainImport.test.ts. This test only verifies *routing*.
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(async () => ({ width: 256, height: 256, close: () => {} })),
    );
    class StubOffscreenCanvas {
      width: number;
      height: number;
      constructor(width: number, height: number) {
        this.width = width;
        this.height = height;
      }
      getContext(): {
        drawImage: () => void;
        getImageData: () => { data: Uint8ClampedArray };
      } {
        return {
          drawImage: () => {},
          getImageData: () => ({ data: new Uint8ClampedArray(256 * 256 * 4) }),
        };
      }
    }
    vi.stubGlobal("OffscreenCanvas", StubOffscreenCanvas);

    // Per-URL router: AWS PNG GETs respond with an empty body (the stubbed
    // decoder ignores it); Overpass gets the canonical empty-elements response.
    // Any other URL — including Open-Meteo — explodes the test loudly.
    const mock = vi.fn(async (url: string) => {
      if (url.includes("elevation-tiles-prod")) {
        return new Response(new Uint8Array(0), { status: 200 });
      }
      if (url.includes("overpass")) {
        return overpassResponse([]);
      }
      throw new Error(`fetch router: unexpected URL ${url}`);
    });
    vi.stubGlobal("fetch", mock);

    const scene = await importFromBbox(BBOX, {
      elevationProvider: "aws-terrain-tiles",
    });

    // Grid shape stays identical regardless of provider — that's the load-
    // bearing contract.
    expect(scene.elevationGrid.width).toBe(10);
    expect(scene.elevationGrid.height).toBe(10);
    expect(scene.elevationGrid.data.length).toBe(100);

    const urls = mock.mock.calls.map((c) => c[0] as string);
    expect(urls.some((u) => u.includes("elevation-tiles-prod/terrarium/12/"))).toBe(true);
    expect(urls.some((u) => u.includes("open-meteo"))).toBe(false);
  });

  it("detail.walls=true keeps walls in the converter path; default detail leaves walls empty for empty OSM", async () => {
    // Both runs use the same empty Overpass response, so walls.length must be
    // 0 either way — but the `detail.walls ? … : []` branch on line 163 of
    // the orchestrator is exercised on both sides.
    installFetchRouter(defaultElevationBatches(), [overpassResponse([])]);
    const sceneA = await importFromBbox(BBOX, {
      detail: {
        walls: true,
        plazas: false,
        terrainHugging: false,
      },
    });
    expect(sceneA.walls).toEqual([]);

    installFetchRouter(defaultElevationBatches(), [overpassResponse([])]);
    const sceneB = await importFromBbox(BBOX, {
      detail: {
        walls: false,
        plazas: false,
        terrainHugging: false,
      },
    });
    expect(sceneB.walls).toEqual([]);
  });
});

describe("importFromBbox — error wrapping", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("elevation network error → ImportError('Could not fetch elevation data…')", async () => {
    // First Open-Meteo GET rejects with a generic Error. Overpass is wired up
    // anyway so Promise.all's loser branch is the elevation side.
    const networkErr = new TypeError("Failed to fetch");
    installFetchRouter(
      [networkErr, ...defaultElevationBatches().slice(1)],
      [overpassResponse([])],
    );

    const err = await importFromBbox(BBOX).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect((err as ImportError).message).toMatch(/Could not fetch elevation data/);
    // cause is preserved for diagnostics.
    expect((err as ImportError).cause).toBe(networkErr);
  });

  it("elevation timeout → ImportError('Elevation request timed out…')", async () => {
    // `fetchWithTimeout` translates a slow-fetch abort into this DOMException;
    // for the orchestrator-level test it's enough to throw it directly.
    const timeout = new DOMException("Request timed out after 30000 ms", "TimeoutError");
    installFetchRouter(
      [timeout, ...defaultElevationBatches().slice(1)],
      [overpassResponse([])],
    );

    const err = await importFromBbox(BBOX).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect((err as ImportError).message).toMatch(/Elevation request timed out/);
    expect((err as ImportError).cause).toBe(timeout);
  });

  it("OSM exhaustion → ImportError('Could not fetch map data…')", async () => {
    // fetchOsmData tries 2 endpoints × 2 attempts. A `TypeError` (non-timeout)
    // breaks immediately to the next mirror, so 2 errors total — no sleeps.
    const networkErr = new TypeError("Failed to fetch");
    installFetchRouter(defaultElevationBatches(), [networkErr, networkErr]);

    const err = await importFromBbox(BBOX).catch((e) => e);
    expect(err).toBeInstanceOf(ImportError);
    expect((err as ImportError).message).toMatch(/Could not fetch map data/);
  });

  it("OSM timeout exhaustion → ImportError('OpenStreetMap request timed out…')", async () => {
    // Every Overpass attempt times out. 2 endpoints × 2 attempts = 4 throws,
    // with a 3 s sleep between attempts on each endpoint. Fake timers fast-
    // forward the sleeps so the test runs in milliseconds.
    vi.useFakeTimers();
    const timeout = new DOMException("Request timed out after 30000 ms", "TimeoutError");
    installFetchRouter(defaultElevationBatches(), [timeout, timeout, timeout, timeout]);

    // Attach the catch handler synchronously, BEFORE draining timers — the
    // rejection lands during `runAllTimersAsync`, and a late `.catch` would
    // surface as an unhandled rejection in vitest.
    const errPromise = importFromBbox(BBOX).catch((e: unknown) => e);
    // `await runAllTimersAsync` drains both 3 s sleeps without wall-clock cost.
    await vi.runAllTimersAsync();
    const err = await errPromise;

    expect(err).toBeInstanceOf(ImportError);
    expect((err as ImportError).message).toMatch(/OpenStreetMap request timed out/);
    // cause should be the re-thrown TimeoutError DOMException.
    expect((err as ImportError).cause).toBeInstanceOf(DOMException);
    expect(((err as ImportError).cause as DOMException).name).toBe("TimeoutError");
  });
});
