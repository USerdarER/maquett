import { describe, it, expect, vi, afterEach } from "vitest";
import {
  estimateMaxSideMeters,
  pickPlaceName,
  reverseGeocodeName,
} from "./reverseGeocode";
import type { BBox } from "./types";

// Istanbul (Cankurtaran) — the real case from the bug report. A ~1.9 km
// import was labelled "Cankurtaran Mahallesi" (a neighbourhood), which is
// too granular; it should read as the district/city at that size.
const ISTANBUL = {
  display_name:
    "Cankurtaran Mahallesi, Fatih, İstanbul, Marmara Region, Türkiye",
  address: {
    neighbourhood: "Cankurtaran Mahallesi",
    suburb: "Cankurtaran",
    city_district: "Fatih",
    city: "İstanbul",
    country: "Türkiye",
  },
};

describe("estimateMaxSideMeters", () => {
  it("returns the larger side and is within ~5% of the true span", () => {
    // ~0.018° latitude at 41°N ≈ 2004 m; longitude span is 0 here.
    const bbox: BBox = { north: 41.018, south: 41.0, east: 28.98, west: 28.98 };
    expect(estimateMaxSideMeters(bbox)).toBeGreaterThan(1900);
    expect(estimateMaxSideMeters(bbox)).toBeLessThan(2100);
  });

  it("applies a cos(lat) correction so longitude metres shrink toward the poles", () => {
    const atEquator: BBox = { north: 0, south: 0, east: 0.01, west: 0 };
    const atHighLat: BBox = { north: 60, south: 60, east: 0.01, west: 0 };
    expect(estimateMaxSideMeters(atHighLat)).toBeLessThan(
      estimateMaxSideMeters(atEquator),
    );
  });
});

describe("pickPlaceName — granularity scales with imported area", () => {
  it("small import keeps the neighbourhood-level name", () => {
    expect(pickPlaceName(ISTANBUL, 300)).toBe("Cankurtaran Mahallesi, Türkiye");
  });

  it("medium import skips the neighbourhood, lands on the suburb", () => {
    expect(pickPlaceName(ISTANBUL, 800)).toBe("Cankurtaran, Türkiye");
  });

  it("large import abstracts up to the district (the reported fix)", () => {
    expect(pickPlaceName(ISTANBUL, 1900)).toBe("Fatih, Türkiye");
  });

  it("large import with no district falls through to the city", () => {
    const data = {
      address: { neighbourhood: "Cankurtaran", city: "İstanbul", country: "Türkiye" },
    };
    expect(pickPlaceName(data, 1900)).toBe("İstanbul, Türkiye");
  });

  it("prefers state over country as the region when present", () => {
    const data = {
      address: { city_district: "Fatih", state: "Marmara Region", country: "Türkiye" },
    };
    expect(pickPlaceName(data, 1900)).toBe("Fatih, Marmara Region");
  });
});

describe("pickPlaceName — fallbacks", () => {
  it("does not lose the name when only a too-fine key exists", () => {
    // Large import (min tier = district) but the response only carries a
    // neighbourhood — better a slightly-too-local label than none.
    const data = { address: { neighbourhood: "Tiny Hamlet", country: "Nowhere" } };
    expect(pickPlaceName(data, 1900)).toBe("Tiny Hamlet, Nowhere");
  });

  it("dedupes when locality equals region", () => {
    const data = { address: { city: "Monaco", country: "Monaco" } };
    expect(pickPlaceName(data, 1900)).toBe("Monaco");
  });

  it("falls back to display_name when there is no address object", () => {
    expect(pickPlaceName({ display_name: "Somewhere, Earth" }, 1900)).toBe(
      "Somewhere, Earth",
    );
  });

  it("returns undefined when there is nothing usable", () => {
    expect(pickPlaceName({}, 1900)).toBeUndefined();
    expect(pickPlaceName({ address: {} }, 1900)).toBeUndefined();
  });
});

describe("reverseGeocodeName — best-effort contract", () => {
  afterEach(() => vi.unstubAllGlobals());

  const BBOX: BBox = { north: 41.018, south: 41.0, east: 28.99, west: 28.98 };

  it("returns undefined (never throws) on a non-OK response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    await expect(reverseGeocodeName(BBOX)).resolves.toBeUndefined();
  });

  it("returns undefined (never throws) on a network error", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    await expect(reverseGeocodeName(BBOX)).resolves.toBeUndefined();
  });

  it("returns undefined on Nominatim's 'unable to geocode' payload", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ error: "Unable to geocode" }), {
            status: 200,
          }),
      ),
    );
    await expect(reverseGeocodeName(BBOX)).resolves.toBeUndefined();
  });

  it("parses a success payload at the size-appropriate granularity", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify(ISTANBUL), { status: 200 }),
      ),
    );
    // BBOX above is ~2 km on its larger side → district-level label.
    await expect(reverseGeocodeName(BBOX)).resolves.toBe("Fatih, Türkiye");
  });
});
