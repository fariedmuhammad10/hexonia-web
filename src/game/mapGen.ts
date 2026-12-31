import { TRIBES, TRIBE_LIST } from './data';
import { hexDist, hexInRange, hexKey, hexNeighbors } from './hex';
import { AxialCoord, City, MapSize, ResourceType, TerrainType, Tile, TribeId } from './types';

export interface GeneratedMap {
  radius: number;
  tiles: Map<string, Tile>;
  cities: Map<string, City>;
  capitalKeys: Record<TribeId, string>;
}

function hash2d(q: number, r: number, seed: number): number {
  let n = Math.imul(q, 374761393) + Math.imul(r, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) * 1274126177;
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function smoothNoise(q: number, r: number, seed: number, scale: number): number {
  const x = q * scale;
  const y = r * scale;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2d(ix, iy, seed);
  const b = hash2d(ix + 1, iy, seed);
  const c = hash2d(ix, iy + 1, seed);
  const d = hash2d(ix + 1, iy + 1, seed);
  return a * (1 - ux) * (1 - uy) + b * ux * (1 - uy) + c * (1 - ux) * uy + d * ux * uy;
}

export function generateMap(mapSize: MapSize, seed = Math.floor(Math.random() * 1_000_000)): GeneratedMap {
  const radius = mapSize === 'small' ? 6 : mapSize === 'normal' ? 8 : 10;
  let rngState = seed || 421337;
  const rand = () => {
    rngState = (rngState * 1664525 + 1013904223) >>> 0;
    return rngState / 4294967296;
  };

  // Pick 4 well-separated capital coordinates around the map
  const capDist = Math.max(3, Math.round(radius * 0.62));
  const baseAngle = rand() * Math.PI * 2;
  const shuffledTribes = [...TRIBE_LIST].sort(() => rand() - 0.5);

  const capitalCoords: Record<TribeId, AxialCoord> = {} as Record<TribeId, AxialCoord>;
  const capitalKeys: Record<TribeId, string> = {} as Record<TribeId, string>;

  const allCoords = hexInRange({ q: 0, r: 0 }, radius);

  for (let i = 0; i < 4; i++) {
    const tribe = shuffledTribes[i];
    const angle = baseAngle + (i * Math.PI) / 2;
    const targetQ = Math.round(Math.cos(angle) * capDist);
    const targetR = Math.round(Math.sin(angle) * capDist * 0.85 - targetQ * 0.35);

    // Snap to closest valid tile inside radius - 1
    let best = allCoords[0];
    let bestScore = Infinity;
    for (const c of allCoords) {
      const distCenter = hexDist(c, { q: 0, r: 0 });
      if (distCenter > radius - 1 || distCenter < Math.max(2, capDist - 2)) continue;
      // Stay far from already-placed capitals
      let tooClose = false;
      for (let j = 0; j < i; j++) {
        if (hexDist(c, capitalCoords[shuffledTribes[j]]) < Math.max(5, radius - 1)) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const d = Math.hypot(c.q - targetQ, c.r - targetR);
      if (d < bestScore) {
        bestScore = d;
        best = c;
      }
    }
    capitalCoords[tribe] = best;
    capitalKeys[tribe] = hexKey(best.q, best.r);
  }

  // Generate base elevation & terrain
  const tiles = new Map<string, Tile>();
  for (const c of allCoords) {
    const key = hexKey(c.q, c.r);
    const n1 = smoothNoise(c.q, c.r, seed, 0.32);
    const n2 = smoothNoise(c.q + 31, c.r - 17, seed + 99, 0.65);
    let h = n1 * 0.68 + n2 * 0.32;

    // Slight island falloff at map edge
    const edgeRatio = hexDist(c, { q: 0, r: 0 }) / radius;
    if (edgeRatio > 0.88) h -= 0.16;

    // Pull land up around capitals so every tribe has a solid homeland
    let nearestTribe: TribeId = 'frelia';
    let minCapDist = Infinity;
    for (const t of TRIBE_LIST) {
      const d = hexDist(c, capitalCoords[t]);
      const jittered = d + (hash2d(c.q, c.r, seed + 55) - 0.5) * 1.1;
      if (jittered < minCapDist) {
        minCapDist = jittered;
        nearestTribe = t;
      }
      if (d <= 2) {
        h = Math.max(h, d === 0 ? 0.62 : d === 1 ? 0.55 : 0.44);
      }
    }

    // Center island boost so mid-map clashes happen
    if (hexDist(c, { q: 0, r: 0 }) <= 2) {
      h += 0.12;
    }

    let terrain: TerrainType;
    if (h < 0.35) terrain = 'ocean';
    else if (h < 0.43) terrain = 'water';
    else if (h < 0.62) terrain = 'plain';
    else if (h < 0.77) terrain = 'forest';
    else terrain = 'mountain';

    tiles.set(key, {
      q: c.q,
      r: c.r,
      key,
      terrain,
      biome: nearestTribe,
      resource: null,
      building: null,
      hasRoad: false,
      hasRuins: false,
      ownerCityId: null,
      elevation: terrain === 'ocean' ? -0.22 : terrain === 'water' ? -0.1 : terrain === 'mountain' ? 0.35 : 0.08 + rand() * 0.05,
    });
  }

  // Ensure shallow water wraps land (no ocean directly adjacent to land without water)
  for (const tile of tiles.values()) {
    if (tile.terrain === 'ocean') {
      const adjLand = hexNeighbors(tile).some((n) => {
        const nt = tiles.get(hexKey(n.q, n.r));
        return nt && nt.terrain !== 'ocean' && nt.terrain !== 'water';
      });
      if (adjLand) {
        tile.terrain = 'water';
        tile.elevation = -0.1;
      }
    }
  }

  // Create cities: 4 capitals first
  const cities = new Map<string, City>();
  const usedNames = new Set<string>();

  const claimCityTerritory = (city: City) => {
    const inBorder = hexInRange({ q: city.q, r: city.r }, city.borderRadius);
    for (const c of inBorder) {
      const t = tiles.get(hexKey(c.q, c.r));
      if (t && !t.ownerCityId) {
        t.ownerCityId = city.id;
      }
    }
  };

  for (const tribe of TRIBE_LIST) {
    const coord = capitalCoords[tribe];
    const key = capitalKeys[tribe];
    const capTile = tiles.get(key)!;
    capTile.terrain = 'plain';
    capTile.elevation = 0.12;
    capTile.resource = null;

    const cityName = TRIBES[tribe].cityNames[0];
    usedNames.add(cityName);

    const city: City = {
      id: `city_${tribe}_cap`,
      name: cityName,
      q: coord.q,
      r: coord.r,
      tileKey: key,
      ownerId: tribe,
      isCapital: true,
      level: 1,
      devPoints: 0,
      devNeeded: 2,
      hasWall: false,
      connectedToCapital: true,
      borderRadius: 1,
      popBonus: 0,
      goldBonus: 0,
      sightBonus: 0,
      pendingUpgrades: [],
      capturingBy: null,
    };
    cities.set(city.id, city);
    claimCityTerritory(city);

    // Guarantee starter resources matching tribe's starting tech around capital
    const ring1 = hexNeighbors(coord)
      .map((n) => tiles.get(hexKey(n.q, n.r)))
      .filter((t): t is Tile => Boolean(t));

    // Ensure at least 2 starter resource tiles in ring 1
    const startTech = TRIBES[tribe].startingTech;
    if (startTech === 'fruit' || startTech === 'cheese') {
      const res: ResourceType = startTech;
      for (let k = 0; k < Math.min(2, ring1.length); k++) {
        ring1[k].terrain = 'plain';
        ring1[k].elevation = 0.1;
        ring1[k].resource = res;
      }
    } else if (startTech === 'clam') {
      // Arthunion: guarantee 2 coastal water tiles with clams + rest land
      for (let k = 0; k < Math.min(2, ring1.length); k++) {
        ring1[k].terrain = 'water';
        ring1[k].elevation = -0.1;
        ring1[k].resource = 'clam';
      }
      for (let k = 2; k < ring1.length; k++) {
        if (ring1[k].terrain === 'ocean' || ring1[k].terrain === 'water') {
          ring1[k].terrain = 'plain';
          ring1[k].elevation = 0.1;
        }
      }
    } else if (startTech === 'gem') {
      // Hann: guarantee 2 mountains with gems + plains
      for (let k = 0; k < Math.min(2, ring1.length); k++) {
        ring1[k].terrain = 'mountain';
        ring1[k].elevation = 0.36;
        ring1[k].resource = 'gem';
      }
    }
  }

  // Place neutral villages on land tiles spaced apart
  const targetVillages = mapSize === 'small' ? 8 : mapSize === 'normal' ? 14 : 20;
  const landCandidates = Array.from(tiles.values())
    .filter((t) => t.terrain === 'plain' || t.terrain === 'forest')
    .sort(() => rand() - 0.5);

  const villageNames = [
    'Linden', 'Karth', 'Mirelia', 'Sora', 'Vesper', 'Oryn', 'Duskholm', 'Kaelen',
    'Talon', 'Brimstone', 'Noria', 'Elden', 'Sable', 'Corvus', 'Harrow', 'Zephira',
    'Kestrel', 'Draken', 'Vael', 'Yarrow', 'Solis', 'Maris', 'Gale', 'Thorn',
  ];
  let vIdx = 0;

  for (const tile of landCandidates) {
    if (cities.size >= 4 + targetVillages) break;
    // Check distance to all existing cities (min 3)
    let ok = true;
    for (const c of cities.values()) {
      if (hexDist(tile, c) < 3) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;

    tile.terrain = 'plain';
    tile.elevation = 0.11;
    tile.resource = null;

    const id = `village_${vIdx}`;
    const name = villageNames[vIdx % villageNames.length];
    vIdx++;

    cities.set(id, {
      id,
      name,
      q: tile.q,
      r: tile.r,
      tileKey: tile.key,
      ownerId: null,
      isCapital: false,
      level: 1,
      devPoints: 0,
      devNeeded: 2,
      hasWall: false,
      connectedToCapital: false,
      borderRadius: 1,
      popBonus: 0,
      goldBonus: 0,
      sightBonus: 0,
      pendingUpgrades: [],
      capturingBy: null,
    });
  }

  // Scatter natural resources across map
  const cityTileKeys = new Set(Array.from(cities.values()).map((c) => c.tileKey));
  for (const tile of tiles.values()) {
    if (cityTileKeys.has(tile.key) || tile.resource) continue;
    const roll = rand();
    if (tile.terrain === 'plain') {
      if (roll < 0.22) tile.resource = 'fruit';
      else if (roll < 0.40) tile.resource = 'cheese';
    } else if (tile.terrain === 'forest') {
      if (roll < 0.36) tile.resource = 'meat';
    } else if (tile.terrain === 'mountain') {
      if (roll < 0.42) tile.resource = 'gem';
    } else if (tile.terrain === 'water') {
      if (roll < 0.32) tile.resource = 'clam';
    }
  }

  // Place Ancient Ruins (golden obelisks)
  const targetRuins = mapSize === 'small' ? 5 : mapSize === 'normal' ? 8 : 12;
  const ruinCandidates = Array.from(tiles.values())
    .filter((t) => !cityTileKeys.has(t.key) && !t.resource && t.terrain !== 'ocean')
    .sort(() => rand() - 0.5);

  let ruinsPlaced = 0;
  for (const tile of ruinCandidates) {
    if (ruinsPlaced >= targetRuins) break;
    // Keep away from immediate capital ring
    const nearCap = TRIBE_LIST.some((tr) => hexDist(tile, capitalCoords[tr]) <= 2);
    if (nearCap) continue;
    tile.hasRuins = true;
    ruinsPlaced++;
  }

  return { radius, tiles, cities, capitalKeys };
}
