import type { Building } from "../scene/buildings";

export type BBox = {
  north: number;
  south: number;
  east: number;
  west: number;
};

export type GenerationModeMeta = {
  // Typed as `string` (not `GenerationMode`) to avoid a circular dependency:
  // GenerationMode is derived from this registry's `id` literals below.
  // `as const satisfies` on the array keeps the literal types intact.
  id: string;
  label: string;       // shown on the segmented control
  description: string; // tooltip / accessible hint
};

/**
 * Single source of truth for available modes. The MapPicker control iterates
 * this, so adding a future mode = one entry here + one branch in TopoModel.
 * `GenerationMode` derives from this list (see below) — there is no separate
 * union to keep in sync.
 */
export const GENERATION_MODES = [
  { id: "3d",   label: "3D",   description: "Real elevation, terrain mesh, water basins." },
  { id: "flat", label: "Flat", description: "Single ground plane at sea level — no terrain." },
] as const satisfies readonly GenerationModeMeta[];

/**
 * How the imported scene is rendered. Stamped onto every ImportedScene so
 * TopoModel.tsx branches on scene.mode in its rebuild effect (ADR-034).
 * Re-import to switch modes — flat mode skips CDT terrain + contours +
 * water carving and routes large-water through a flat-Y=0 helper.
 *
 * Derived from GENERATION_MODES so adding a registry entry automatically
 * widens the union; a typo'd literal in MapPicker / TopoModel surfaces as
 * a TypeScript error rather than a silent UX hole.
 */
export type GenerationMode = typeof GENERATION_MODES[number]["id"];

export const DEFAULT_GENERATION_MODE: GenerationMode = "3d";

/**
 * Pre-computed linear projection from WGS84 bbox → world XZ in metres,
 * with the origin at the bbox NW corner. World units == metres.
 *
 * Convention: +X is east, +Z is south (lat increasing → Z decreasing). The
 * camera in this codebase leans toward +Z, which puts +Z at the bottom of
 * the screen — so south sits at the bottom and north at the top, matching
 * the on-screen "N ↑" compass and the standard map orientation.
 *
 * Uses the standard equirectangular approximation
 *   metres_per_degree_lat = 110_540
 *   metres_per_degree_lon = 111_320 * cos(lat)
 * evaluated at the bbox centre latitude. Accurate to <0.5% across a
 * city-block-scale bbox (<2 km) at any latitude away from the poles.
 */
export type Projection = {
  west: number;
  north: number;
  scaleX: number; // multiply (lon - west) by this to get world X (metres)
  scaleZ: number; // multiply (north - lat) by this to get world Z (metres)
  /** Total world width covered by the projection's bbox, in metres. */
  worldWidth: number;
  /** Total world height covered by the projection's bbox, in metres. */
  worldHeight: number;
};

/** Regular grid of elevation samples covering a bbox. */
export type ElevationGrid = {
  width: number;       // number of columns
  height: number;      // number of rows
  data: Float32Array;  // row-major, [row * width + col], metres above sea level
  bbox: BBox;
};

/**
 * Road centreline — already-projected [worldX, worldZ] tuples plus the OSM
 * `highway=*` tag for downstream width selection. `class` is optional so the
 * procedural road generator (which produces unclassified centrelines) keeps
 * working without modification.
 */
export type RoadPath = {
  coords: Array<[number, number]>;
  class?: string;
};

/**
 * A polygonal landscape feature (park, forest, water body) projected into
 * world XZ. `kind` drives renderer material selection. `subKind` is only
 * meaningful for water: "large" water (seas, rivers, large ponds) carves
 * a basin into the terrain mesh; "small" water (pools, fountains) renders
 * as a flat slab at terrain height with no carving. Older scenes that
 * predate the field are treated as "large" by the carving filter.
 */
export type LandscapeArea = {
  kind: "park" | "water";
  subKind?: "small" | "large";
  /** Open ring (last vertex != first), CCW or CW — Three.Shape handles either. */
  ring: Array<[number, number]>;
};

/** A single tree, projected into world XZ. */
export type TreePoint = {
  x: number;
  z: number;
  /** Approximate canopy radius in metres. Falls back to a sensible default. */
  radius?: number;
};

/** Everything fetched and converted for one import operation. */
export type ImportedScene = {
  buildings: Building[];
  roadPaths: RoadPath[];
  elevationGrid: ElevationGrid;
  /** Metric width of the imported area (also the terrain plane width). */
  worldWidth: number;
  /** Metric height of the imported area (also the terrain plane height). */
  worldHeight: number;
  /** Landscape polygons (parks, forests, water). Optional — older scenes lack it. */
  landscape?: LandscapeArea[];
  /** Standalone tree positions. Optional — older scenes lack it. */
  trees?: TreePoint[];
  /** Source WGS84 bbox the scene was imported from. */
  bbox: BBox;
  /** Render mode chosen in MapPicker before import (ADR-034). */
  mode: GenerationMode;
};

export class ImportError extends Error {
  readonly cause: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "ImportError";
    this.cause = cause;
  }
}
