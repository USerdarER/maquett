export const theme = {
  sceneClear: 0xd8d8d8,
  sceneFog: 0xd8d8d8,
  platform: 0xf0ece6,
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
} as const;

export type Theme = typeof theme;

export const themeHex = (hex: number): string =>
  "#" + hex.toString(16).padStart(6, "0");
