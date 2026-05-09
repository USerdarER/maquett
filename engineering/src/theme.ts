export const theme = {
  sceneClear: 0xd8d8d8,
  sceneFog: 0xd8d8d8,
  terrain: 0xf5f2ed,
  contour: 0xbbb5aa,
  road: 0xe8e4de,
  building: 0xffffff,
  buildingSelected: 0xd4a574,
  edge: 0xd0ccc6,
  // Phase E landscape palette — soft naturals against the warm-grey terrain.
  tree: 0xa9d18e,       // foliage
  treeTrunk: 0x8a6b4a,  // trunk
  park: 0xc8e4b2,       // grass / park / forest fill
  water: 0xb8d8e8,      // ponds, rivers, sea
  // Phase B per-feature detail toggles (ADR-036). All landmarks (historic /
  // religious / palace-or-castle / tower / tourism=attraction) share one warm
  // sandstone tint; per-kind splits are deferred to Phase D so the contrast
  // story is "white = generic, sandstone = something the user wanted to see"
  // without us having to invent four close-but-different building colours up
  // front. Wall + plaza tints sit in the warm-stone family for the same
  // reason — distinct from park-green and water-blue without competing with
  // building tints.
  landmarkTint: 0xe8d4a0,  // warm sandstone — Hagia Sophia, Topkapı, Galata Tower
  wallBase: 0xb5a890,      // stone grey-brown — fortifications and fences
  plazaSurface: 0xd5c8a8,  // warm cobble/stone — plazas, marketplaces
} as const;

export type Theme = typeof theme;

export const themeHex = (hex: number): string =>
  "#" + hex.toString(16).padStart(6, "0");
