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
} as const;

export type Theme = typeof theme;
