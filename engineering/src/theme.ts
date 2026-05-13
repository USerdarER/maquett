export const theme = {
  sceneClear: 0xd8d8d8,
  sceneFog: 0xd8d8d8,
  terrain: 0xe7e7e7,
  contour: 0xbbb5aa,
  road: 0xb3b3b3,
  building: 0xffffff,
  buildingSelected: 0xd4a574,
  edge: 0xd0ccc6,
  // Phase E landscape palette — soft naturals against the warm-grey terrain.
  tree: 0xa9d18e,       // foliage
  treeTrunk: 0x8a6b4a,  // trunk
  park: 0xc8e4b2,       // grass / park / forest fill
  water: 0xb8d8e8,      // ponds, rivers, sea
  // ADR-038 walls + plazas — warm-stone tints distinct from park-green and
  // water-blue without competing with building tints. ADR-040 retired the
  // landmark tint: every former historic / religious / landmark / tower
  // building (and monument markers) now uses the default white building
  // colour above.
  wallBase: 0xb5a890,      // stone grey-brown — fortifications and fences
  plazaSurface: 0xd5c8a8,  // warm cobble/stone — plazas, marketplaces
} as const;

export type Theme = typeof theme;

export const themeHex = (hex: number): string =>
  "#" + hex.toString(16).padStart(6, "0");
