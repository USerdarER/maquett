import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  adaptiveGridSize,
  fetchElevationGrid,
  flatElevationGrid,
  makeGetHeightFromGrid,
  MAX_GRID,
  MIN_GRID,
  OPEN_METEO_MAX_GRID,
  TARGET_SPACING_M,
} from "./elevationImport";
import type { BBox, ElevationGrid } from "./types";

const BBOX: BBox = { north: 41.1, south: 41.0, west: 28.9, east: 29.0 };

// Open-Meteo elevation responses are a single field — an array allowed to
// contain numbers or nulls (the API returns null for points outside the
// dataset's coverage). Inline factory keeps each test self-documenting and
// avoids a fixture file for what is effectively a 1-D list of doubles.
function elevationResponse(values: Array<number | null>): Response {
  return new Response(JSON.stringify({ elevation: values }), { status: 200 });
}

describe("flatElevationGrid", () => {
  it("returns a 2x2 zero grid carrying the bbox", () => {
    const grid = flatElevationGrid(BBOX);
    expect(grid.width).toBe(2);
    expect(grid.height).toBe(2);
    expect(grid.data).toBeInstanceOf(Float32Array);
    expect(grid.data.length).toBe(4);
    expect(Array.from(grid.data)).toEqual([0, 0, 0, 0]);
    expect(grid.bbox).toEqual(BBOX);
  });
});

describe("adaptiveGridSize", () => {
  it("clamps tiny sites to MIN_GRID (preserves the legacy ~10×10 small-site grid)", () => {
    expect(adaptiveGridSize(50)).toBe(MIN_GRID);
    // ~200 m — the historical "typical site"; must stay at the old fixed 10.
    expect(adaptiveGridSize(200)).toBe(MIN_GRID);
  });

  it("clamps very large sites to MAX_GRID", () => {
    expect(adaptiveGridSize(5000)).toBe(MAX_GRID);
    // 2 km bbox cap → 68, just under MAX_GRID (not yet clamped).
    expect(adaptiveGridSize(2000)).toBe(68);
  });

  it("keeps realised spacing ≈ TARGET_SPACING_M in the unclamped range", () => {
    const n = adaptiveGridSize(900);
    expect(n).toBe(31);
    // n points span n-1 intervals — spacing = side / (n-1).
    expect(900 / (n - 1)).toBeCloseTo(TARGET_SPACING_M, 5);
  });

  it("honours a lower per-provider cap (Open-Meteo)", () => {
    expect(adaptiveGridSize(3000, OPEN_METEO_MAX_GRID)).toBe(OPEN_METEO_MAX_GRID);
    // Below the cap it behaves identically to the default.
    expect(adaptiveGridSize(300, OPEN_METEO_MAX_GRID)).toBe(adaptiveGridSize(300));
  });
});

describe("fetchElevationGrid", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    // Silence the `[perf elevation] …` traces so test output stays signal.
    vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("returns a single-batch grid (≤25 points) in one fetch", async () => {
    // 5×5 = 25 points exactly → fits in one batch.
    const elevations = Array.from({ length: 25 }, (_, i) => i + 100);
    fetchMock.mockResolvedValueOnce(elevationResponse(elevations));

    const grid = await fetchElevationGrid(BBOX, 5, 5);

    expect(fetchMock).toHaveBeenCalledOnce();
    expect(grid.width).toBe(5);
    expect(grid.height).toBe(5);
    expect(Array.from(grid.data)).toEqual(elevations);
    expect(grid.bbox).toEqual(BBOX);
  });

  it("splits a 10x10 grid into 4 serial batches of 25, preserving order", async () => {
    // Each batch returns its own contiguous range [25*k, 25*(k+1)), so the
    // concatenated grid should be exactly [0..99] if batches are stitched
    // in the order they were issued.
    fetchMock
      .mockResolvedValueOnce(elevationResponse(Array.from({ length: 25 }, (_, i) => i)))
      .mockResolvedValueOnce(elevationResponse(Array.from({ length: 25 }, (_, i) => 25 + i)))
      .mockResolvedValueOnce(elevationResponse(Array.from({ length: 25 }, (_, i) => 50 + i)))
      .mockResolvedValueOnce(elevationResponse(Array.from({ length: 25 }, (_, i) => 75 + i)));

    const grid = await fetchElevationGrid(BBOX, 10, 10);

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(grid.data.length).toBe(100);
    expect(Array.from(grid.data)).toEqual(Array.from({ length: 100 }, (_, i) => i));
  });

  it("coerces null elevation values to 0 (Open-Meteo gap sentinel)", async () => {
    // Open-Meteo returns `null` for points outside the dataset coverage
    // (open ocean for some sources). The wrapper must NOT throw — it must
    // coerce to 0 so makeGetHeightFromGrid's min/max range isn't poisoned.
    fetchMock.mockResolvedValueOnce(elevationResponse([12, null, null, null]));

    const grid = await fetchElevationGrid(BBOX, 2, 2);

    // Integer values round-trip through Float32 exactly; the assertion below
    // is about null-coercion, not float fidelity.
    expect(Array.from(grid.data)).toEqual([12, 0, 0, 0]);
  });

  it("throws when the HTTP response is non-2xx", async () => {
    fetchMock.mockResolvedValueOnce(new Response("rate-limited", { status: 429 }));
    await expect(fetchElevationGrid(BBOX, 2, 2)).rejects.toThrow(/HTTP 429/);
  });

  it("throws on malformed response shape (no `elevation` array)", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ wrong: true }), { status: 200 }),
    );
    await expect(fetchElevationGrid(BBOX, 2, 2)).rejects.toThrow(
      /Unexpected Open-Meteo elevation response shape/,
    );
  });

  it("sends latitude / longitude params rounded to ≤5 dp on the GET URL", async () => {
    fetchMock.mockResolvedValueOnce(elevationResponse([0, 0, 0, 0]));

    await fetchElevationGrid(BBOX, 2, 2);

    const [calledUrl] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toContain("https://api.open-meteo.com/v1/elevation");
    const u = new URL(calledUrl);
    const lats = (u.searchParams.get("latitude") ?? "").split(",");
    const lons = (u.searchParams.get("longitude") ?? "").split(",");
    expect(lats).toHaveLength(4);
    expect(lons).toHaveLength(4);
    for (const v of [...lats, ...lons]) {
      const dp = v.includes(".") ? v.split(".")[1].length : 0;
      expect(dp).toBeLessThanOrEqual(5);
    }
  });

  it("builds a north-first sample grid (row 0 sits at bbox.north)", async () => {
    // Row 0 must sit at the NORTH edge so the bilinear lookup in
    // makeGetHeightFromGrid (fr = (z/H)*(rows-1), with +Z = south) maps into
    // the right elevation sample. Read the lat list back from the GET URL
    // and assert the first/last entries are north/south.
    fetchMock.mockResolvedValueOnce(elevationResponse([0, 0, 0, 0]));

    await fetchElevationGrid(BBOX, 2, 2);

    const [calledUrl] = fetchMock.mock.calls[0] as [string, RequestInit];
    const lats = (new URL(calledUrl).searchParams.get("latitude") ?? "")
      .split(",")
      .map(parseFloat);
    expect(lats[0]).toBeCloseTo(BBOX.north, 4);
    expect(lats[lats.length - 1]).toBeCloseTo(BBOX.south, 4);
  });

  it("forwards the User-Agent header", async () => {
    fetchMock.mockResolvedValueOnce(elevationResponse([0, 0, 0, 0]));

    await fetchElevationGrid(BBOX, 2, 2);

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toMatchObject({ "User-Agent": expect.stringMatching(/^Maquett\//) });
  });
});

describe("makeGetHeightFromGrid", () => {
  function grid(width: number, height: number, values: number[]): ElevationGrid {
    if (values.length !== width * height) {
      throw new Error("test setup: values length must equal width*height");
    }
    return {
      width,
      height,
      data: Float32Array.from(values),
      bbox: { north: 1, south: 0, west: 0, east: 1 },
    };
  }

  it("flat grid → returns 0 everywhere (height is relative to minElev)", () => {
    const sampler = makeGetHeightFromGrid(grid(2, 2, [5, 5, 5, 5]), 100, 100);
    expect(sampler(0, 0)).toBe(0);
    expect(sampler(50, 50)).toBe(0);
    expect(sampler(100, 100)).toBe(0);
  });

  it("north-high / south-low slope → bilinear interpolation matches at midpoint", () => {
    // Row 0 (north, z=0) = 100; row 1 (south, z=worldHeight) = 0.
    const sampler = makeGetHeightFromGrid(grid(2, 2, [100, 100, 0, 0]), 100, 100);
    expect(sampler(50, 0)).toBeCloseTo(100, 5);
    expect(sampler(50, 100)).toBeCloseTo(0, 5);
    expect(sampler(50, 50)).toBeCloseTo(50, 5);
  });

  it("clamps out-of-bounds x and z to the nearest edge", () => {
    const sampler = makeGetHeightFromGrid(grid(2, 2, [100, 100, 0, 0]), 100, 100);
    expect(sampler(-1000, 0)).toBeCloseTo(100, 5);
    expect(sampler(10_000, 100)).toBeCloseTo(0, 5);
  });

  it("falls back to minElev=0 when the entire grid is non-finite", () => {
    // Defensive branch: if every value is NaN, `minElev` stays Infinity,
    // which is not finite, so the wrapper resets it to 0. The sampler
    // remains callable (returns NaN for any sample, but doesn't throw).
    const sampler = makeGetHeightFromGrid(grid(2, 2, [NaN, NaN, NaN, NaN]), 100, 100);
    expect(Number.isNaN(sampler(50, 50))).toBe(true);
  });

  it("guards against worldWidth=0 / worldHeight=0 (no division by zero)", () => {
    // safeW/safeH clamp to 1 → fc/fr = 0 → samples top-left only.
    const sampler = makeGetHeightFromGrid(grid(2, 2, [10, 20, 30, 40]), 0, 0);
    expect(sampler(0, 0)).toBe(0);
  });
});
