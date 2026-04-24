import * as THREE from "three";
import { getHeight } from "./terrain";
import { theme } from "../theme";
import type { RoadPath } from "../geo/types";

function generateRoadPaths(): RoadPath[] {
  const roads: RoadPath[] = [];
  const road1: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.01) {
    const x = 5 + t * 90;
    const z = 50 + Math.sin(t * Math.PI * 2.3) * 15 + Math.sin(t * Math.PI * 5) * 3;
    road1.push([x, z]);
  }
  roads.push({ coords: road1 });

  const road2: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.01) {
    const z = 8 + t * 84;
    const x = 35 + Math.sin(t * Math.PI * 1.8) * 12 + Math.cos(t * Math.PI * 4) * 3;
    road2.push([x, z]);
  }
  roads.push({ coords: road2 });

  const road3: Array<[number, number]> = [];
  for (let t = 0; t <= 1; t += 0.015) {
    const x = 55 + t * 35;
    const z = 25 + t * 40 + Math.sin(t * Math.PI * 3) * 5;
    road3.push([x, z]);
  }
  roads.push({ coords: road3 });

  return roads;
}

// OSM `highway=*` → carriageway width in metres. Reflects typical urban
// design dimensions; widen freeways slightly so they read as distinct.
const ROAD_WIDTH_BY_CLASS: Record<string, number> = {
  motorway: 14,
  motorway_link: 9,
  trunk: 12,
  trunk_link: 8,
  primary: 11,
  primary_link: 7,
  secondary: 9,
  secondary_link: 6,
  tertiary: 7,
  tertiary_link: 5,
  unclassified: 5,
  residential: 5,
  living_street: 4,
  service: 3.5,
  road: 5,
};
const DEFAULT_ROAD_WIDTH = 5;
const PROCEDURAL_ROAD_WIDTH = 2.5; // matches the pre-Phase-D look

function widthFor(roadClass: string | undefined): number {
  if (!roadClass) return PROCEDURAL_ROAD_WIDTH;
  return ROAD_WIDTH_BY_CLASS[roadClass] ?? DEFAULT_ROAD_WIDTH;
}

/**
 * Build the road mesh group.
 * When `externalPaths` is provided and non-empty the procedural paths are
 * replaced with the imported OSM road paths.
 */
export function buildRoadGroup(externalPaths?: RoadPath[]): THREE.Group {
  const group = new THREE.Group();
  const paths: RoadPath[] =
    externalPaths && externalPaths.length > 0 ? externalPaths : generateRoadPaths();
  const mat = new THREE.MeshStandardMaterial({
    color: theme.road,
    roughness: 0.7,
    metalness: 0.0,
  });

  for (const path of paths) {
    const width = widthFor(path.class);
    const coords = path.coords;
    for (let i = 0; i < coords.length - 1; i++) {
      const [x0, z0] = coords[i];
      const [x1, z1] = coords[i + 1];
      const y0 = getHeight(x0, z0) + 0.15;
      const y1 = getHeight(x1, z1) + 0.15;
      const dx = x1 - x0;
      const dz = z1 - z0;
      const len = Math.sqrt(dx * dx + dz * dz);
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const my = (y0 + y1) / 2;
      const seg = new THREE.Mesh(new THREE.BoxGeometry(len + 0.1, 0.25, width), mat);
      seg.position.set(mx, my, mz);
      seg.rotation.y = -Math.atan2(dz, dx);
      seg.rotation.z = Math.atan2(y1 - y0, len);
      seg.castShadow = true;
      seg.receiveShadow = true;
      group.add(seg);
    }
  }
  return group;
}
