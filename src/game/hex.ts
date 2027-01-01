import { AxialCoord } from './types';

export const HEX_SIZE = 1.05;
export const SQRT3 = Math.sqrt(3);

// Pointy-top axial directions (clockwise starting East)
export const HEX_DIRS: AxialCoord[] = [
  { q: 1, r: 0 },   // 0: E
  { q: 1, r: -1 },  // 1: NE
  { q: 0, r: -1 },  // 2: NW
  { q: -1, r: 0 },  // 3: W
  { q: -1, r: 1 },  // 4: SW
  { q: 0, r: 1 },   // 5: SE
];

export function hexKey(q: number, r: number): string {
  return `${q},${r}`;
}

export function parseHexKey(key: string): AxialCoord {
  const [q, r] = key.split(',').map(Number);
  return { q, r };
}

export function hexDist(a: AxialCoord, b: AxialCoord): number {
  const dq = a.q - b.q;
  const dr = a.r - b.r;
  const ds = -a.q - a.r - (-b.q - b.r);
  return Math.max(Math.abs(dq), Math.abs(dr), Math.abs(ds));
}

export function hexNeighbors(c: AxialCoord): AxialCoord[] {
  return HEX_DIRS.map((d) => ({ q: c.q + d.q, r: c.r + d.r }));
}

export function hexInRange(center: AxialCoord, radius: number): AxialCoord[] {
  const results: AxialCoord[] = [];
  for (let q = -radius; q <= radius; q++) {
    const r1 = Math.max(-radius, -q - radius);
    const r2 = Math.min(radius, -q + radius);
    for (let r = r1; r <= r2; r++) {
      results.push({ q: center.q + q, r: center.r + r });
    }
  }
  return results;
}

export function hexToWorld(q: number, r: number): { x: number; z: number } {
  const x = HEX_SIZE * (SQRT3 * q + (SQRT3 / 2) * r);
  const z = HEX_SIZE * ((3 / 2) * r);
  return { x, z };
}

export function worldToHex(x: number, z: number): AxialCoord {
  const qf = ((SQRT3 / 3) * x - (1 / 3) * z) / HEX_SIZE;
  const rf = ((2 / 3) * z) / HEX_SIZE;
  return hexRound(qf, rf);
}

export function hexRound(qf: number, rf: number): AxialCoord {
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const qDiff = Math.abs(q - qf);
  const rDiff = Math.abs(r - rf);
  const sDiff = Math.abs(s - sf);
  if (qDiff > rDiff && qDiff > sDiff) {
    q = -r - s;
  } else if (rDiff > sDiff) {
    r = -q - s;
  }
  return { q: q === 0 ? 0 : q, r: r === 0 ? 0 : r };
}

/** Returns direction index (0..5) from adjacent `from` -> `to`, or -1 if not adjacent */
export function getHexDirection(from: AxialCoord, to: AxialCoord): number {
  const dq = to.q - from.q;
  const dr = to.r - from.r;
  return HEX_DIRS.findIndex((d) => d.q === dq && d.r === dr);
}

/** Returns the tile directly behind `target` when struck from `attacker` (must be adjacent) */
export function getTileBehind(attacker: AxialCoord, target: AxialCoord): AxialCoord | null {
  const dir = getHexDirection(attacker, target);
  if (dir === -1) return null;
  return { q: target.q + HEX_DIRS[dir].q, r: target.r + HEX_DIRS[dir].r };
}

/** Returns the 3-tile fan behind `target` for Ifrit Hellfire */
export function getHellfireTiles(attacker: AxialCoord, target: AxialCoord): AxialCoord[] {
  const dir = getHexDirection(attacker, target);
  if (dir === -1) return [];
  const dLeft = (dir + 1) % 6;
  const dRight = (dir + 5) % 6;
  return [
    { q: target.q + HEX_DIRS[dir].q, r: target.r + HEX_DIRS[dir].r },
    { q: target.q + HEX_DIRS[dLeft].q, r: target.r + HEX_DIRS[dLeft].r },
    { q: target.q + HEX_DIRS[dRight].q, r: target.r + HEX_DIRS[dRight].r },
  ];
}

/** Returns the 6 corner positions of a pointy-top hex around (x, z) */
export function hexCorners(x: number, z: number, radius = HEX_SIZE): Array<{ x: number; z: number }> {
  const pts: Array<{ x: number; z: number }> = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push({
      x: x + radius * Math.cos(angle),
      z: z + radius * Math.sin(angle),
    });
  }
  return pts;
}
