import { describe, expect, it } from 'vitest';
import {
  getHellfireTiles,
  getHexDirection,
  getTileBehind,
  hexDist,
  hexInRange,
  hexKey,
  hexNeighbors,
  hexToWorld,
  parseHexKey,
  worldToHex,
} from '../src/game/hex';

describe('hex math utilities', () => {
  it('computes axial distance and neighbors accurately', () => {
    const origin = { q: 0, r: 0 };
    const neighbors = hexNeighbors(origin);
    expect(neighbors).toHaveLength(6);
    for (const n of neighbors) {
      expect(hexDist(origin, n)).toBe(1);
    }
    expect(hexDist({ q: -2, r: 3 }, { q: 2, r: -1 })).toBe(4);
  });

  it('counts hexInRange tiles accurately (3r^2 + 3r + 1)', () => {
    expect(hexInRange({ q: 0, r: 0 }, 0)).toHaveLength(1);
    expect(hexInRange({ q: 0, r: 0 }, 1)).toHaveLength(7);
    expect(hexInRange({ q: 0, r: 0 }, 2)).toHaveLength(19);
    expect(hexInRange({ q: 1, r: -1 }, 3)).toHaveLength(37);
  });

  it('round-trips hexToWorld and worldToHex', () => {
    for (const coord of hexInRange({ q: 0, r: 0 }, 5)) {
      const world = hexToWorld(coord.q, coord.r);
      const back = worldToHex(world.x, world.z);
      expect(back).toEqual(coord);
    }
  });

  it('computes directional behind & 3-tile hellfire fan', () => {
    const a = { q: 0, r: 0 };
    const b = { q: 1, r: 0 };
    expect(getHexDirection(a, b)).toBe(0);
    expect(getTileBehind(a, b)).toEqual({ q: 2, r: 0 });
    const fan = getHellfireTiles(a, b);
    expect(fan).toHaveLength(3);
    expect(fan).toContainEqual({ q: 2, r: 0 });
    expect(fan).toContainEqual({ q: 2, r: -1 });
    expect(fan).toContainEqual({ q: 1, r: 1 });
  });

  it('parses and formats hex keys', () => {
    expect(parseHexKey(hexKey(-4, 7))).toEqual({ q: -4, r: 7 });
  });
});
