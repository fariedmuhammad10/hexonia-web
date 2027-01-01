import { describe, expect, it } from 'vitest';
import { hexDist, hexKey, hexNeighbors } from '../src/game/hex';
import { generateMap } from '../src/game/mapGen';
import { MapSize, MapType, TribeId } from '../src/game/types';

describe('map generator', () => {
  const sizes: MapSize[] = ['small', 'normal', 'large'];
  const types: MapType[] = ['continents', 'pangaea', 'archipelago'];

  it('generates distinct non-overlapping capitals for 2, 3, 4, 5, and 6 tribes across all sizes and types', () => {
    const tribeSets: TribeId[][] = [
      ['frelia', 'arabis'],
      ['frelia', 'arthunion', 'hann'],
      ['frelia', 'arthunion', 'arabis', 'hann'],
      ['frelia', 'arthunion', 'arabis', 'hann', 'katumba'],
      ['frelia', 'arthunion', 'arabis', 'hann', 'katumba', 'ragnar'],
    ];

    for (const mapSize of sizes) {
      for (const mapType of types) {
        for (const tribes of tribeSets) {
          const map = generateMap(mapSize, 12345, mapType, tribes);
          expect(map.activeTribes).toEqual(tribes);
          const capKeys = tribes.map((t) => map.capitalKeys[t]);
          expect(new Set(capKeys).size).toBe(tribes.length);

          // Each capital must exist, be plain, and be at least 2 hexes apart
          for (let i = 0; i < tribes.length; i++) {
            const tile = map.tiles.get(capKeys[i]!)!;
            expect(tile.terrain).toBe('plain');
            for (let j = i + 1; j < tribes.length; j++) {
              const other = map.tiles.get(capKeys[j]!)!;
              expect(hexDist(tile, other)).toBeGreaterThanOrEqual(2);
            }
          }
        }
      }
    }
  });

  it('guarantees ocean tiles never border land directly (always buffered by shallow water)', () => {
    for (const mapType of types) {
      const map = generateMap('normal', 7777, mapType);
      for (const tile of map.tiles.values()) {
        if (tile.terrain !== 'ocean') continue;
        for (const n of hexNeighbors(tile)) {
          const nt = map.tiles.get(hexKey(n.q, n.r));
          if (nt) {
            expect(['ocean', 'water']).toContain(nt.terrain);
          }
        }
      }
    }
  });

  it('gives pangaea significantly more land than archipelago', () => {
    const countLand = (type: MapType) => {
      const map = generateMap('normal', 9999, type);
      return Array.from(map.tiles.values()).filter((t) => t.terrain !== 'ocean' && t.terrain !== 'water').length;
    };
    expect(countLand('pangaea')).toBeGreaterThan(countLand('archipelago'));
  });
});
