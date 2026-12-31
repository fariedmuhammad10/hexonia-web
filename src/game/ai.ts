import { BUILDINGS, RESOURCE_TECH, TECHS, TRAINABLE_UNITS, UNITS } from './data';
import { GameEngine } from './engine';
import { hexDist, hexKey } from './hex';
import { BuildingType, TechId, TribeId, Unit, UnitTypeId } from './types';

export function runAiTurn(engine: GameEngine, tribeId: TribeId): void {
  const player = engine.players[tribeId];
  if (!player.alive || engine.gameOver) return;

  // 1. Resolve any pending city upgrades
  resolveAiUpgrades(engine, tribeId);

  // 2. Harvest affordable resources in owned territory
  const myCities = engine.getPlayerCities(tribeId);
  const myCityIds = new Set(myCities.map((c) => c.id));
  for (const tile of engine.tiles.values()) {
    if (tile.ownerCityId && myCityIds.has(tile.ownerCityId) && tile.resource) {
      if (engine.canHarvest(tribeId, tile.key).ok) {
        engine.harvestTile(tribeId, tile.key);
        resolveAiUpgrades(engine, tribeId);
      }
    }
  }

  // 3. Research strategic tech
  considerAiResearch(engine, tribeId);

  // 4. Build improvements if we have spare gold
  if (player.gold >= 6) {
    considerAiBuilding(engine, tribeId);
    resolveAiUpgrades(engine, tribeId);
  }

  // 5. Train units in empty cities
  considerAiTraining(engine, tribeId);

  // 6. Move & attack with all active units
  const unitIds = engine.getPlayerUnits(tribeId).map((u) => u.id);
  for (const uid of unitIds) {
    if (engine.gameOver) break;
    const unit = engine.units.get(uid);
    if (!unit || unit.justTrained) continue;
    actWithUnit(engine, unit);
  }
}

function resolveAiUpgrades(engine: GameEngine, tribeId: TribeId): void {
  let guard = 0;
  while (guard++ < 10) {
    const choice = engine.getNextPendingUpgrade(tribeId);
    if (!choice) break;
    if (choice.isGuardian) {
      const pick = Math.random() < 0.68 ? choice.optionA.id : choice.optionB.id;
      engine.applyCityUpgrade(choice.cityId, pick);
    } else if (choice.level === 2) {
      engine.applyCityUpgrade(choice.cityId, 'gold5');
    } else if (choice.level === 3) {
      engine.applyCityUpgrade(choice.cityId, Math.random() < 0.65 ? 'territory' : 'pop2');
    } else if (choice.level === 4) {
      engine.applyCityUpgrade(choice.cityId, Math.random() < 0.6 ? 'dev3' : 'income1');
    } else {
      engine.applyCityUpgrade(choice.cityId, choice.optionA.id);
    }
  }
}

function considerAiResearch(engine: GameEngine, tribeId: TribeId): void {
  const player = engine.players[tribeId];
  const myCities = engine.getPlayerCities(tribeId);
  const myCityIds = new Set(myCities.map((c) => c.id));

  // Score candidate techs
  const candidates: Array<{ id: TechId; score: number }> = [];
  for (const techId of Object.keys(TECHS) as TechId[]) {
    if (!engine.canResearch(tribeId, techId)) continue;
    const tech = TECHS[techId];
    let score = 10 - tech.tier;

    // Bonus if unlocks resources inside our borders
    if (tech.unlocksResource) {
      let count = 0;
      for (const t of engine.tiles.values()) {
        if (t.ownerCityId && myCityIds.has(t.ownerCityId) && t.resource === tech.unlocksResource) count++;
      }
      score += count * 7;
    }

    // Bonus for military unit techs
    if (tech.unlocksUnit) score += 9;
    if (techId === 'water_bomber') score += 10;
    if (techId === 'ocean_admiral') score += 8;
    if (techId === 'knight' || techId === 'swordsman' || techId === 'cannon') score += 12;

    candidates.push({ id: techId, score: score + Math.random() * 4 });
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0 && (player.gold >= engine.getTechCost(tribeId, candidates[0].id) + 2 || engine.turn <= 4)) {
    engine.researchTech(tribeId, candidates[0].id);
  }
}

function considerAiBuilding(engine: GameEngine, tribeId: TribeId): void {
  const myCityIds = new Set(engine.getPlayerCities(tribeId).map((c) => c.id));
  const bTypes = Object.keys(BUILDINGS) as BuildingType[];

  for (const tile of engine.tiles.values()) {
    if (engine.players[tribeId].gold < 6) break;
    if (!tile.ownerCityId || !myCityIds.has(tile.ownerCityId) || tile.building) continue;
    for (const bt of bTypes) {
      const check = engine.canBuild(tribeId, tile.key, bt);
      if (check.ok && check.devGain >= 1) {
        engine.buildOnTile(tribeId, tile.key, bt);
        break;
      }
    }
  }
}

function considerAiTraining(engine: GameEngine, tribeId: TribeId): void {
  const myCities = engine.getPlayerCities(tribeId);
  const myUnits = engine.getPlayerUnits(tribeId);

  // Prefer higher-tier units as game progresses, keep Warriors early for expansion
  const priorityOrder: UnitTypeId[] =
    engine.turn <= 3
      ? ['assassin', 'horseman', 'spearman', 'guard', 'warrior']
      : [
          'paladin',
          'turtle_ship',
          'arbalist',
          'assassin',
          'knight',
          'swordsman',
          'admiral',
          'bomber',
          'cannon',
          'archer',
          'horseman',
          'spearman',
          'guard',
          'warrior',
        ];

  for (const city of myCities) {
    if (engine.getUnitAt(city.tileKey)) continue;
    if (engine.getCityPopCount(city.id) >= engine.getCityPopCap(city)) continue;

    // Limit spam if already huge army
    if (myUnits.length >= myCities.length * 3 + 2) break;

    for (const uType of priorityOrder) {
      if (!TRAINABLE_UNITS.includes(uType)) continue;
      if (engine.canTrainUnit(tribeId, city.id, uType).ok) {
        engine.trainUnit(tribeId, city.id, uType);
        break;
      }
    }
  }
}

function actWithUnit(engine: GameEngine, unit: Unit): void {
  const tribeId = unit.ownerId;

  // If currently sieging an enemy/neutral city, stay put unless we can kill an adjacent threat!
  const standingCity = engine.getCityAt(unit.tileKey);
  if (standingCity && standingCity.ownerId !== tribeId) {
    tryAttackBestTarget(engine, unit, false);
    return;
  }

  // Heal aura guardians support injured allies first
  if (UNITS[unit.type].abilities.includes('heal_aura') && engine.getHealableAllies(unit).length >= 2) {
    engine.castHealAura(unit.id);
    return;
  }

  // Heal if badly wounded and safe
  if (unit.hp < unit.maxHp * 0.4 && !unit.hasMoved) {
    const attacks = engine.getAttackableTiles(unit);
    if (attacks.length === 0) {
      engine.healUnit(unit.id);
      return;
    }
  }

  // Try attacking first if already in range and it's a kill (or non-rush unit)
  const def = UNITS[unit.type];
  if (!def.abilities.includes('rush')) {
    if (tryAttackBestTarget(engine, unit, true)) return;
  } else {
    // If there's an immediate kill in range, take it first!
    if (tryAttackBestTarget(engine, unit, true, true)) {
      // Rampage check: keep chaining kills!
      let chain = 0;
      while (chain++ < 4 && engine.units.has(unit.id) && !unit.hasAttacked) {
        if (!tryAttackBestTarget(engine, unit, true)) break;
      }
      return;
    }
  }

  // Otherwise choose the best reachable tile to move toward
  const reachable = engine.getReachableTiles(unit);
  if (reachable.length > 0) {
    const bestMove = pickBestMoveTile(engine, unit, reachable);
    if (bestMove) {
      engine.moveUnit(unit.id, bestMove);
    }
  }

  // After moving, attack if possible (Rush units)
  if (engine.units.has(unit.id) && !unit.hasAttacked) {
    let chain = 0;
    while (chain++ < 4 && engine.units.has(unit.id) && !unit.hasAttacked) {
      if (!tryAttackBestTarget(engine, unit, true)) break;
    }
  }
}

function tryAttackBestTarget(
  engine: GameEngine,
  unit: Unit,
  allowTrade: boolean,
  killsOnly = false
): boolean {
  const targets = engine.getAttackableTiles(unit);
  if (targets.length === 0) return false;

  let bestKey: string | null = null;
  let bestScore = -Infinity;

  for (const tk of targets) {
    const preview = engine.previewCombat(unit, tk);
    if (!preview) continue;
    if (killsOnly && !preview.willKill) continue;
    if (!allowTrade && preview.willDie) continue;

    let score = preview.attackerDamage * 2 - preview.defenderCounter * 1.3;
    if (preview.willKill) score += 35;
    if (preview.willDie) score -= 45;
    score += (preview.splashTargets.length + preview.pierceTargets.length + preview.hellfireTargets.length) * 10;

    if (score > bestScore) {
      bestScore = score;
      bestKey = tk;
    }
  }

  if (bestKey && (bestScore > -5 || killsOnly)) {
    return engine.attackUnit(unit.id, bestKey);
  }
  return false;
}

function pickBestMoveTile(engine: GameEngine, unit: Unit, reachable: string[]): string | null {
  const tribeId = unit.ownerId;
  const p = engine.players[tribeId];

  // Collect strategic goals: neutral villages, enemy cities, ruins, enemy units
  const goals: Array<{ q: number; r: number; weight: number }> = [];

  for (const c of engine.cities.values()) {
    if (c.ownerId !== tribeId) {
      goals.push({
        q: c.q,
        r: c.r,
        weight: c.ownerId === null ? 42 : c.isCapital ? 50 : 38,
      });
    }
  }
  for (const t of engine.tiles.values()) {
    if (t.hasRuins) {
      goals.push({ q: t.q, r: t.r, weight: 32 });
    }
  }
  for (const u of engine.units.values()) {
    if (u.ownerId !== tribeId && p.explored.has(u.tileKey)) {
      goals.push({ q: u.q, r: u.r, weight: 22 });
    }
  }

  let bestKey: string | null = null;
  let bestScore = -Infinity;

  for (const rk of reachable) {
    const rt = engine.tiles.get(rk)!;
    let score = Math.random() * 2;

    // Huge priority for stepping directly on neutral/enemy city or ruins!
    const city = engine.getCityAt(rk);
    if (city && city.ownerId !== tribeId) score += 120;
    if (rt.hasRuins) score += 85;

    // Distance to closest high-value goal
    let bestGoalPull = -Infinity;
    for (const g of goals) {
      const d = hexDist(rt, g);
      const pull = g.weight - d * 5;
      if (pull > bestGoalPull) bestGoalPull = pull;
    }
    if (bestGoalPull > -Infinity) score += bestGoalPull;

    // Fog exploration bonus
    let fogCount = 0;
    for (const [k] of engine.tiles) {
      if (!p.explored.has(k)) {
        const t = engine.tiles.get(k)!;
        if (hexDist(rt, t) <= 2) fogCount++;
      }
    }
    score += Math.min(12, fogCount * 2);

    // Defensive terrain slight preference
    if (rt.terrain === 'forest' || rt.terrain === 'mountain') score += 2;

    if (score > bestScore) {
      bestScore = score;
      bestKey = rk;
    }
  }

  return bestKey;
}
