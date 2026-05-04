// Decorative-only state for the 3D-mesh option panel. Lives in its own file
// so MeshOptions.tsx stays component-only (fast-refresh constraint per
// `react-refresh/only-export-components`).

export type MeshDecorativeState = {
  detail: number;
  triangleLimit: number;
  triangulate: boolean;
  weldVertices: boolean;
  mergeByMaterial: boolean;
  bakeTextures: boolean;
  coordinateSystem: "y-up-m" | "z-up-m" | "y-up-cm";
};

// Z-up · meters is the SketchUp-friendly default for this phase. The control
// is currently a visual no-op — the underlying exporter always writes Z-up.
export const INITIAL_MESH_DECORATIVE: MeshDecorativeState = {
  detail: 2,
  triangleLimit: 250000,
  triangulate: true,
  weldVertices: true,
  mergeByMaterial: false,
  bakeTextures: false,
  coordinateSystem: "z-up-m",
};
