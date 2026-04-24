import { useState } from "react";
import type { Bbox } from "./geoTransform";
import { bboxAreaKm2 } from "./geoTransform";
import { fetchTerrainGrid, type HeightGrid } from "./terrainClient";
import { fetchBuildings, fetchRoads } from "./overpassClient";
import { parseBuildings, parseRoads } from "./osmParsers";
import type { Building } from "../scene/buildings";

export type ImportResult = {
  terrain: HeightGrid;
  roads: Array<[number, number][]>;
  buildings: Building[];
};

type ImportStatus =
  | { phase: "idle" }
  | { phase: "confirm-large" }
  | { phase: "loading"; step: string }
  | { phase: "error"; message: string }
  | { phase: "done"; result: ImportResult };

export function useMapImport() {
  const [status, setStatus] = useState<ImportStatus>({ phase: "idle" });

  async function runImport(bbox: Bbox, token: string) {
    setStatus({ phase: "loading", step: "Fetching terrain…" });
    try {
      const [terrainResult, buildingsResult, roadsResult] = await Promise.all([
        fetchTerrainGrid(bbox, token).catch((err: unknown) => {
          throw new Error(
            `Terrain: ${err instanceof Error ? err.message : String(err)}`
          );
        }),
        (async () => {
          const raw = await fetchBuildings(bbox);
          return parseBuildings(raw, bbox);
        })(),
        (async () => {
          const raw = await fetchRoads(bbox);
          return parseRoads(raw, bbox);
        })(),
      ]);

      setStatus({
        phase: "done",
        result: {
          terrain: terrainResult,
          roads: roadsResult,
          buildings: buildingsResult,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes("mapbox") || msg.includes("401") || msg.includes("403")) {
        setStatus({
          phase: "error",
          message:
            "Mapbox token missing or invalid. Set VITE_MAPBOX_TOKEN in engineering/.env.local.",
        });
      } else if (msg.toLowerCase().includes("overpass") || msg.includes("overpass")) {
        setStatus({
          phase: "error",
          message: "Could not reach OSM (Overpass). Check your connection and try again.",
        });
      } else {
        setStatus({ phase: "error", message: msg });
      }
    }
  }

  function startImport(bbox: Bbox, token: string) {
    const areaSizeKm2 = bboxAreaKm2(bbox);
    if (areaSizeKm2 > 1) {
      setStatus({ phase: "confirm-large" });
      return { needsConfirm: true, areaSizeKm2 };
    }
    void runImport(bbox, token);
    return { needsConfirm: false, areaSizeKm2 };
  }

  function confirmLargeImport(bbox: Bbox, token: string) {
    void runImport(bbox, token);
  }

  function reset() {
    setStatus({ phase: "idle" });
  }

  return { status, startImport, confirmLargeImport, reset };
}
