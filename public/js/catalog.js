// Brick types and colours. Pure data: no DOM, no THREE.

/** w/d in studs, h in plates (3 plates = one brick). */
export const BRICK_TYPES = [
  { id: 'brick-1x1', name: '砖 1×1', w: 1, d: 1, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-1x2', name: '砖 1×2', w: 1, d: 2, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-1x3', name: '砖 1×3', w: 1, d: 3, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-1x4', name: '砖 1×4', w: 1, d: 4, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-1x6', name: '砖 1×6', w: 1, d: 6, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-2x2', name: '砖 2×2', w: 2, d: 2, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-2x3', name: '砖 2×3', w: 2, d: 3, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-2x4', name: '砖 2×4', w: 2, d: 4, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-2x6', name: '砖 2×6', w: 2, d: 6, h: 3, studs: true, kind: 'brick' },
  { id: 'brick-2x8', name: '砖 2×8', w: 2, d: 8, h: 3, studs: true, kind: 'brick' },
  { id: 'plate-1x1', name: '板 1×1', w: 1, d: 1, h: 1, studs: true, kind: 'plate' },
  { id: 'plate-1x2', name: '板 1×2', w: 1, d: 2, h: 1, studs: true, kind: 'plate' },
  { id: 'plate-2x2', name: '板 2×2', w: 2, d: 2, h: 1, studs: true, kind: 'plate' },
  { id: 'plate-2x4', name: '板 2×4', w: 2, d: 4, h: 1, studs: true, kind: 'plate' },
  { id: 'plate-4x4', name: '板 4×4', w: 4, d: 4, h: 1, studs: true, kind: 'plate' },
  { id: 'plate-6x6', name: '板 6×6', w: 6, d: 6, h: 1, studs: true, kind: 'plate' },
  { id: 'tile-1x2', name: '瓦 1×2', w: 1, d: 2, h: 1, studs: false, kind: 'tile' },
  { id: 'tile-2x2', name: '瓦 2×2', w: 2, d: 2, h: 1, studs: false, kind: 'tile' },
];

export const TYPE_BY_ID = new Map(BRICK_TYPES.map((type) => [type.id, type]));

export const COLORS = [
  { id: 'red', name: '红', hex: '#d01012' },
  { id: 'blue', name: '蓝', hex: '#0055bf' },
  { id: 'yellow', name: '黄', hex: '#f5cd2f' },
  { id: 'green', name: '绿', hex: '#237841' },
  { id: 'white', name: '白', hex: '#f4f4f4' },
  { id: 'black', name: '黑', hex: '#1b2a34' },
  { id: 'light-gray', name: '浅灰', hex: '#a0a5a9' },
  { id: 'dark-gray', name: '深灰', hex: '#6c6e68' },
  { id: 'orange', name: '橙', hex: '#fe8a18' },
  { id: 'lime', name: '青绿', hex: '#bbe90b' },
  { id: 'tan', name: '沙', hex: '#e4cd9e' },
  { id: 'brown', name: '棕', hex: '#582a12' },
  { id: 'dark-blue', name: '深蓝', hex: '#0a3463' },
  { id: 'pink', name: '粉', hex: '#e4adc8' },
];

export function getType(id) {
  return TYPE_BY_ID.get(id) || null;
}
