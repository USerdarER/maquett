import { TERRAIN_SIZE } from "../scene/terrain";

export type Bbox = {
  west: number;
  south: number;
  east: number;
  north: number;
};

export function lngLatToWorld(
  lng: number,
  lat: number,
  bbox: Bbox
): [number, number] {
  const x = ((lng - bbox.west) / (bbox.east - bbox.west)) * TERRAIN_SIZE;
  const z = ((lat - bbox.south) / (bbox.north - bbox.south)) * TERRAIN_SIZE;
  return [x, z];
}

// Haversine great-circle distance in metres
export function bboxMeters(bbox: Bbox): { widthM: number; heightM: number } {
  const R = 6_371_000;
  const dLat = ((bbox.north - bbox.south) * Math.PI) / 180;
  const dLng = ((bbox.east - bbox.west) * Math.PI) / 180;
  const midLat = ((bbox.south + bbox.north) / 2) * (Math.PI / 180);
  const heightM = R * dLat;
  const widthM = R * Math.cos(midLat) * dLng;
  return { widthM, heightM };
}

export function bboxAreaKm2(bbox: Bbox): number {
  const { widthM, heightM } = bboxMeters(bbox);
  return (widthM * heightM) / 1_000_000;
}
