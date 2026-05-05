// Ambient declarations for two `mikolalysenko/*` CommonJS packages used by the
// CDT terrain pipeline (terrainMesh.ts). Neither ships TypeScript types upstream;
// declaring them locally is lower-friction than maintaining a community @types
// package. See ADR-031 for context.

declare module "cdt2d" {
  type Point = [number, number];
  type Edge = [number, number];
  type Triangle = [number, number, number];

  interface Options {
    /** Flip edges to satisfy the Delaunay condition. Default: true. */
    delaunay?: boolean;
    /** Keep faces inside the constraint loops (parity rule). Default: true. */
    interior?: boolean;
    /** Keep faces outside the constraint loops. Default: true. Pass false to
     * drop everything outside the outer loop AND inside any inner loop, leaving
     * just the punctured-rectangle region — that's how we carve water holes. */
    exterior?: boolean;
    /** Include the unbounded face. Default: false. */
    infinity?: boolean;
  }

  /** 2D Constrained Delaunay Triangulation. Returns triangle indices into
   *  `points`. Note: input must be a clean PSLG — duplicate vertices,
   *  T-junctions, or self-intersections cause throws. Run `clean-pslg` first
   *  on real-world data. */
  function cdt2d(points: Point[], edges?: Edge[], opts?: Options): Triangle[];
  export = cdt2d;
}

declare module "clean-pslg" {
  /** Repairs a Planar Straight Line Graph in place: collapses duplicate
   *  vertices, splits T-junctions, subdivides self-intersections. Mutates both
   *  arrays. Returns true if any change was made. */
  function cleanPSLG(
    points: Array<[number, number]>,
    edges: Array<[number, number]>,
  ): boolean;
  export = cleanPSLG;
}
