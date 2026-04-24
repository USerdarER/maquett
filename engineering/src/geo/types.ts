import type { Building } from "../scene/buildings";

export type BBox = {
  north: number;
  south: number;
  east: number;
  west: number;
};

/** Pre-computed linear projection from WGS84 bbox → 0–100 world XZ. */
export type Projection = {
  west: number;
  south: number;
  scaleX: number; // multiply (lon - west) by this to get world X
  scaleZ: number; // multiply (lat - south) by this to get world Z
};

/** Regular grid of elevation samples covering a bbox. */
export type ElevationGrid = {
  width: number;       // number of columns
  height: number;      // number of rows
  data: Float32Array;  // row-major, [row * width + col], metres above sea level
  bbox: BBox;
};

/** Array of already-projected [worldX, worldZ] tuples representing a road centreline. */
export type RoadPath = Array<[number, number]>;

/** Everything fetched and converted for one import operation. */
export type ImportedScene = {
  buildings: Building[];
  roadPaths: RoadPath[];
  elevationGrid: ElevationGrid;
};

export class ImportError extends Error {
  readonly cause: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "ImportError";
    this.cause = cause;
  }
}
