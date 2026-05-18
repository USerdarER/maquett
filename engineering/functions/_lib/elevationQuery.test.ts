import { describe, it, expect } from "vitest";
import { buildGlobaldemUrl, parseElevationQuery } from "./elevationQuery";

const valid = "south=41&north=41.018&west=28.9&east=28.9238&cols=25&rows=25";

describe("parseElevationQuery", () => {
  it("parses a valid query and applies the demtype default", () => {
    const q = parseElevationQuery(new URLSearchParams(valid), "COP30");
    expect(q).toEqual({
      bbox: { south: 41, north: 41.018, west: 28.9, east: 28.9238 },
      cols: 25,
      rows: 25,
      demtype: "COP30",
    });
  });

  it("honours an explicit demtype over the default", () => {
    const q = parseElevationQuery(
      new URLSearchParams(`${valid}&demtype=SRTMGL1`),
      "COP30",
    );
    expect(q?.demtype).toBe("SRTMGL1");
  });

  it("rejects a non-numeric coordinate", () => {
    expect(
      parseElevationQuery(
        new URLSearchParams("south=abc&north=1&west=0&east=1&cols=25&rows=25"),
        "COP30",
      ),
    ).toBeNull();
  });

  it("rejects a degenerate grid (cols/rows < 2)", () => {
    expect(
      parseElevationQuery(
        new URLSearchParams("south=0&north=1&west=0&east=1&cols=1&rows=25"),
        "COP30",
      ),
    ).toBeNull();
    expect(
      parseElevationQuery(
        new URLSearchParams("south=0&north=1&west=0&east=1&cols=25&rows=0"),
        "COP30",
      ),
    ).toBeNull();
  });
});

describe("buildGlobaldemUrl", () => {
  const bbox = { south: 41, north: 41.018, west: 28.9, east: 28.9238 };

  it("assembles the exact upstream contract", () => {
    expect(
      buildGlobaldemUrl(
        "https://portal.opentopography.org/API/globaldem",
        "COP30",
        bbox,
        "SECRET",
      ),
    ).toBe(
      "https://portal.opentopography.org/API/globaldem?demtype=COP30" +
        "&south=41&north=41.018&west=28.9&east=28.9238" +
        "&outputFormat=GTiff&API_Key=SECRET",
    );
  });

  it("URL-encodes the demtype and the secret key", () => {
    const url = buildGlobaldemUrl("https://x/api", "a b", bbox, "k/e+y=1");
    expect(url).toContain("demtype=a%20b");
    expect(url).toContain("API_Key=k%2Fe%2By%3D1");
  });
});
