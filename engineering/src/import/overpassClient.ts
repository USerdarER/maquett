import type { Bbox } from "./geoTransform";

const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

type OverpassNode = { type: "node"; id: number; lat: number; lon: number };
type OverpassWay = {
  type: "way";
  id: number;
  nodes: number[];
  geometry: { lat: number; lon: number }[];
  tags?: Record<string, string>;
};
export type OverpassElement = OverpassNode | OverpassWay;

export type OverpassResult = { elements: OverpassElement[] };

async function query(q: string): Promise<OverpassResult> {
  const res = await fetch(OVERPASS_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `data=${encodeURIComponent(q)}`,
  });
  if (!res.ok) throw new Error(`Overpass error: ${res.status}`);
  return res.json() as Promise<OverpassResult>;
}

export async function fetchBuildings(bbox: Bbox): Promise<OverpassResult> {
  const { south, west, north, east } = bbox;
  const q = `
    [out:json][timeout:25];
    way["building"](${south},${west},${north},${east});
    out geom;
  `;
  return query(q);
}

export async function fetchRoads(bbox: Bbox): Promise<OverpassResult> {
  const { south, west, north, east } = bbox;
  const q = `
    [out:json][timeout:25];
    way["highway"~"^(primary|secondary|tertiary|residential|service|unclassified)$"](${south},${west},${north},${east});
    out geom;
  `;
  return query(q);
}
