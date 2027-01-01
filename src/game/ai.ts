import { bloodKernel } from './bloodKernel';
import { BUILDINGS, TECHS, TRAINABLE_UNITS, UNITS } from './data';
import { GameEngine } from './engine';
import { hexDist, hexKey, hexNeighbors } from './hex';
import { BuildingType, TechId, TribeId, Unit, UnitTypeId } from './types';

export interface AiStepResult {
  visible: boolean;
  tileKey?: string;
}

/** Synchronous full AI turn (used by tests & instant mode) */
export function runAiTurn(engine: GameEngine, tribeId: TribeId): void {
  const gen = runAiTurnSteps(engine, tribeId);
  while (!gen.next().done) {
    // consume all steps synchronously
  }
}

/** Generator-based AI turn allowing smooth animated playback for visible actions */
export function* runAiTurnSteps(engine: GameEngine, tribeId: TribeId): Generator<AiStepResult, void, void> {
  const player = engine.players[tribeId];
  if (!player.alive || engine.gameOver) return;

  const isEasy = engine.config.difficulty === 'easy';
  const isHard = engine.config.difficulty === 'hard';

  // 1. Resolve pending city upgrades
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

  // 4. Fortify threatened cities with City Walls (Normal/Hard)
  if (!isEasy) {
    considerAiWalls(engine, tribeId);
    resolveAiUpgrades(engine, tribeId);
  }

  // 5. Build improvements with adjacency optimization
  if (player.gold >= 6) {
    considerAiBuilding(engine, tribeId);
    resolveAiUpgrades(engine, tribeId);
  }

  // 6. Connect cities with Roads toward Capital (Normal/Hard)
  if (!isEasy && player.gold >= (isHard ? 4 : 6)) {
    considerAiRoads(engine, tribeId);
    resolveAiUpgrades(engine, tribeId);
  }

  // 7. Train units in empty cities
  considerAiTraining(engine, tribeId);

  // 8. Compute Blood WASM v6.0 Multi-Unit Focus-Fire priorities & move/attack with all active units!
  const focusPriorities = buildFocusFireMap(engine, tribeId);
  const unitIds = engine.getPlayerUnits(tribeId).map((u) => u.id);
  for (const uid of unitIds) {
    if (engine.gameOver) break;
    const unit = engine.units.get(uid);
    if (!unit || unit.justTrained) continue;

    const visBefore = engine.getVisibleTiles(engine.humanTribe);
    const wasVisible = engine.isUnitVisibleTo(unit, engine.humanTribe, visBefore);
    const acted = actWithUnit(engine, unit, focusPriorities);
    if (acted) {
      const stillAlive = engine.units.get(uid);
      const visAfter = engine.getVisibleTiles(engine.humanTribe);
      const nowVisible = stillAlive ? engine.isUnitVisibleTo(stillAlive, engine.humanTribe, visAfter) : false;
      yield {
        visible: wasVisible || nowVisible,
        tileKey: stillAlive?.tileKey ?? unit.tileKey,
      };
    }
  }
}

function resolveAiUpgrades(engine: GameEngine, tribeId: TribeId): void {
  let guard = 0;
  while (guard++ < 12) {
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
  const isArchipelago = engine.config.mapType === 'archipelago';

  const candidates: Array<{ id: TechId; score: number }> = [];
  for (const techId of Object.keys(TECHS) as TechId[]) {
    if (!engine.canResearch(tribeId, techId)) continue;
    const tech = TECHS[techId];
    let score = 10 - tech.tier;

    if (tech.unlocksResource) {
      let count = 0;
      for (const t of engine.tiles.values()) {
        if (t.ownerCityId && myCityIds.has(t.ownerCityId) && t.resource === tech.unlocksResource) count++;
      }
      score += count * 7;
    }

    if (tech.unlocksUnit) score += 9;
    if (techId === 'water_bomber') score += isArchipelago ? 18 : 10;
    if (techId === 'ocean_admiral') score += isArchipelago ? 16 : 8;
    if (techId === 'city_wall') score += 7;
    if (techId === 'knight' || techId === 'swordsman' || techId === 'cannon') score += 12;

    candidates.push({ id: techId, score: score + Math.random() * 4 });
  }

  candidates.sort((a, b) => b.score - a.score);
  if (candidates.length > 0 && (player.gold >= engine.getTechCost(tribeId, candidates[0].id) + 2 || engine.turn <= 4)) {
    engine.researchTech(tribeId, candidates[0].id);
  }
}

function considerAiWalls(engine: GameEngine, tribeId: TribeId): void {
  if (!engine.players[tribeId].techs.has('city_wall')) return;
  const myCities = engine.getPlayerCities(tribeId);
  const enemyUnits = Array.from(engine.units.values()).filter((u) => u.ownerId !== tribeId);

  // Prioritize capital or cities with enemies within 4 hexes
  const threatened = myCities
    .filter((c) => engine.canBuildCityWall(tribeId, c.id))
    .map((c) => {
      const nearestEnemy = enemyUnits.reduce((min, u) => Math.min(min, hexDist(c, u)), Infinity);
      const priority = (c.isCapital ? 15 : 0) + (nearestEnemy <= 4 ? 25 - nearestEnemy * 4 : 0) + c.level * 2;
      return { city: c, priority, nearestEnemy };
    })
    .filter((item) => item.nearestEnemy <= 5 || (item.city.isCapital && engine.players[tribeId].gold >= 10))
    .sort((a, b) => b.priority - a.priority);

  for (const item of threatened) {
    if (!engine.canBuildCityWall(tribeId, item.city.id)) break;
    engine.buildCityWall(tribeId, item.city.id);
  }
}

/** Smart adjacency-aware building selection */
function considerAiBuilding(engine: GameEngine, tribeId: TribeId): void {
  const myCityIds = new Set(engine.getPlayerCities(tribeId).map((c) => c.id));
  const bTypes = Object.keys(BUILDINGS) as BuildingType[];

  let builtCount = 0;
  while (engine.players[tribeId].gold >= 6 && builtCount++ < 3) {
    let best: { tileKey: string; bt: BuildingType; score: number } | null = null;

    for (const tile of engine.tiles.values()) {
      if (!tile.ownerCityId || !myCityIds.has(tile.ownerCityId) || tile.building) continue;
      for (const bt of bTypes) {
        const check = engine.canBuild(tribeId, tile.key, bt);
        if (!check.ok || check.devGain < 1) continue;

        const bDef = BUILDINGS[bt];
        // Value high devGain per gold (e.g. Windmill next to 2 Farms = +3 Dev!)
        let score = check.devGain * 14 - check.cost * 1.2;

        // Synergy lookahead: base buildings next to open same-terrain tiles for future tier-3 multipliers
        if (!bDef.bonusAdjacent) {
          let adjMatchingTerrain = 0;
          for (const nc of hexNeighbors(tile)) {
            const nt = engine.tiles.get(hexKey(nc.q, nc.r));
            if (nt && nt.ownerCityId && myCityIds.has(nt.ownerCityId) && bDef.allowedTerrains.includes(nt.terrain)) {
              adjMatchingTerrain++;
            }
          }
          score += Math.min(4, adjMatchingTerrain) * 1.5;
        }

        // Extra priority if this completes a city level-up immediately!
        const city = engine.cities.get(tile.ownerCityId)!;
        if (city.devPoints + check.devGain >= city.devNeeded) {
          score += 8;
        }

        if (!best || score > best.score) {
          best = { tileKey: tile.key, bt, score };
        }
      }
    }

    if (!best) break;
    engine.buildOnTile(tribeId, best.tileKey, best.bt);
  }
}

/** Builds up to 2 road segments per turn connecting isolated cities to the Capital */
function considerAiRoads(engine: GameEngine, tribeId: TribeId): void {
  const myCities = engine.getPlayerCities(tribeId);
  const capital = myCities.find((c) => c.isCapital);
  if (!capital) return;

  const unconnected = myCities
    .filter((c) => !c.isCapital && !c.connectedToCapital)
    .sort((a, b) => hexDist(a, capital) - hexDist(b, capital));
  if (unconnected.length === 0) return;

  const targetCity = unconnected[0];
  let roadsBuilt = 0;

  while (roadsBuilt < 2 && engine.players[tribeId].gold >= 5) {
    // Find best buildable tile adjacent to an existing road/city that reduces distance to targetCity
    let bestTileKey: string | null = null;
    let bestScore = -Infinity;

    for (const tile of engine.tiles.values()) {
      if (tile.hasRoad) continue;
      if (!engine.canBuildRoad(tribeId, tile.key).ok) continue;

      const adjToNetwork = hexNeighbors(tile).some((nc) => {
        const nt = engine.tiles.get(hexKey(nc.q, nc.r));
        if (!nt) return false;
        return nt.hasRoad || engine.getCityAt(nt.key)?.ownerId === tribeId;
      });
      if (!adjToNetwork) continue;

      const distToTarget = hexDist(tile, targetCity);
      const distToCap = hexDist(tile, capital);
      const capToTarget = hexDist(capital, targetCity);
      // Prefer tiles lying roughly on the corridor between capital and targetCity
      const detour = distToTarget + distToCap - capToTarget;
      if (detour > 2) continue;

      const score = 30 - distToTarget * 4 - detour * 6;
      if (score > bestScore) {
        bestScore = score;
        bestTileKey = tile.key;
      }
    }

    if (!bestTileKey) break;
    if (!engine.buildRoad(tribeId, bestTileKey)) break;
    roadsBuilt++;
    if (targetCity.connectedToCapital) break;
  }
}

function considerAiTraining(engine: GameEngine, tribeId: TribeId): void {
  const myCities = engine.getPlayerCities(tribeId);
  const myUnits = engine.getPlayerUnits(tribeId);

  const priorityOrder: UnitTypeId[] =
    engine.turn <= 3
      ? ['assassin', 'jaguar_warrior', 'horseman', 'spearman', 'guard', 'warrior']
      : [
          'paladin',
          'berserker',
          'turtle_ship',
          'arbalist',
          'jaguar_warrior',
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

/** Computes Blood WASM v6.0 Multi-Unit Focus-Fire Priority Map for all visible enemies */
function buildFocusFireMap(engine: GameEngine, tribeId: TribeId): Map<string, number> {
  const out = new Map<string, number>();
  if (engine.config.difficulty === 'easy') return out;
  const visible = engine.getVisibleTiles(tribeId);
  const enemies = Array.from(engine.units.values()).filter(
    (u) => u.ownerId !== tribeId && engine.isUnitVisibleTo(u, tribeId, visible)
  );
  if (enemies.length === 0) return out;

  const readyAllies = engine.getPlayerUnits(tribeId).filter((u) => !u.justTrained && !u.hasAttacked);
  const myCities = engine.getPlayerCities(tribeId);

  const n = enemies.length;
  const hpArr = new Int32Array(n);
  const maxHpArr = new Int32Array(n);
  const combDmgArr = new Int32Array(n);
  const atksArr = new Int32Array(n);
  const valArr = new Int32Array(n);
  const flagsArr = new Uint32Array(n);

  for (let i = 0; i < n; i++) {
    const e = enemies[i];
    const eDef = UNITS[e.type];
    const eStats = engine.getEffectiveStats(e);
    hpArr[i] = e.hp;
    maxHpArr[i] = e.maxHp;

    let combDmg = 0;
    let atkCount = 0;
    for (const a of readyAllies) {
      const aStats = engine.getEffectiveStats(a);
      const maxStrikeDist = aStats.range + (UNITS[a.type].abilities.includes('rush') ? aStats.move : 0);
      if (hexDist(a, e) <= maxStrikeDist) {
        const prev = engine.previewCombat(a, e.tileKey);
        combDmg += prev ? prev.attackerDamage + prev.knockbackCrushDamage : Math.max(4, Math.round(aStats.attack * 0.85));
        atkCount++;
      }
    }
    combDmgArr[i] = combDmg;
    atksArr[i] = atkCount;

    valArr[i] = eDef.isGuardian ? 65 : eDef.tribeOnly ? 44 : eDef.cost >= 8 ? 38 : 22;

    let fl = 0;
    const eCity = engine.getCityAt(e.tileKey);
    if ((eCity && eCity.ownerId === tribeId) || myCities.some((c) => hexDist(c, e) <= 2)) fl |= 1;
    if (eDef.isGuardian) fl |= 2;
    if (eCity || engine.tiles.get(e.tileKey)?.hasRuins) fl |= 4;
    if (eStats.attack >= 14 && eStats.defense <= 10) fl |= 8;
    flagsArr[i] = fl >>> 0;
  }

  const wasmRes = bloodKernel.computeFocusFire(
    hpArr,
    maxHpArr,
    combDmgArr,
    atksArr,
    valArr,
    flagsArr,
    engine.config.difficulty === 'hard'
  );
  if (wasmRes) {
    for (let i = 0; i < n; i++) {
      out.set(enemies[i].tileKey, wasmRes.priorities[i]);
    }
  } else {
    for (let i = 0; i < n; i++) {
      const score = valArr[i] * 2 + (combDmgArr[i] >= hpArr[i] ? 135 : 30) + ((flagsArr[i] & 1) ? 50 : 0);
      out.set(enemies[i].tileKey, score);
    }
  }
  return out;
}

function actWithUnit(engine: GameEngine, unit: Unit, focusMap: Map<string, number>): boolean {
  const tribeId = unit.ownerId;
  const isEasy = engine.config.difficulty === 'easy';
  let didAct = false;

  // If currently sieging an enemy/neutral city, hold position unless we can safely attack!
  const standingCity = engine.getCityAt(unit.tileKey);
  if (standingCity && standingCity.ownerId !== tribeId) {
    return tryAttackBestTarget(engine, unit, false, false, focusMap);
  }

  // Heal aura guardians support injured allies first
  if (UNITS[unit.type].abilities.includes('heal_aura') && engine.getHealableAllies(unit).length >= 2) {
    return engine.castHealAura(unit.id);
  }

  // Heal if badly wounded and safe
  if (unit.hp < unit.maxHp * 0.42 && !unit.hasMoved) {
    const attacks = engine.getAttackableTiles(unit);
    if (attacks.length === 0) {
      return engine.healUnit(unit.id);
    }
  }

  const def = UNITS[unit.type];
  if (!def.abilities.includes('rush')) {
    if (tryAttackBestTarget(engine, unit, true, false, focusMap)) {
      tryAiRetreat(engine, unit, isEasy);
      return true;
    }
  } else {
    // Immediate kill in range first (and chain Rampage!)
    if (tryAttackBestTarget(engine, unit, true, true, focusMap)) {
      didAct = true;
      let chain = 0;
      while (chain++ < 4 && engine.units.has(unit.id) && !unit.hasAttacked) {
        if (!tryAttackBestTarget(engine, unit, true, false, focusMap)) break;
      }
      tryAiRetreat(engine, unit, isEasy);
      return didAct;
    }
  }

  // Choose best reachable tile to move toward
  const reachable = engine.getReachableTiles(unit);
  if (reachable.length > 0) {
    const bestMove = pickBestMoveTile(engine, unit, reachable, focusMap);
    if (bestMove && engine.moveUnit(unit.id, bestMove)) {
      didAct = true;
    }
  }

  // After moving, attack if possible (Rush units) + chain Rampage + Retreat!
  if (engine.units.has(unit.id) && !unit.hasAttacked) {
    let chain = 0;
    while (chain++ < 4 && engine.units.has(unit.id) && !unit.hasAttacked) {
      if (!tryAttackBestTarget(engine, unit, true, false, focusMap)) break;
      didAct = true;
    }
  }

  if (engine.units.has(unit.id) && unit.canRetreat) {
    if (tryAiRetreat(engine, unit, isEasy)) didAct = true;
  }

  return didAct;
}

/** Horseman / Assassin / Genie tactical retreat to safe defensive ground after striking */
function tryAiRetreat(engine: GameEngine, unit: Unit, isEasy: boolean): boolean {
  if (isEasy || !engine.units.has(unit.id) || !unit.canRetreat) return false;
  const reachable = engine.getReachableTiles(unit);
  if (reachable.length === 0) return false;

  const visible = engine.getVisibleTiles(unit.ownerId);
  const enemies = Array.from(engine.units.values()).filter(
    (u) => u.ownerId !== unit.ownerId && engine.isUnitVisibleTo(u, unit.ownerId, visible)
  );
  if (enemies.length === 0) return false;

  const currMinDist = enemies.reduce((m, e) => Math.min(m, hexDist(unit, e)), Infinity);
  let bestKey: string | null = null;
  let bestScore = -Infinity;

  for (const rk of reachable) {
    const rt = engine.tiles.get(rk)!;
    const minDist = enemies.reduce((m, e) => Math.min(m, hexDist(rt, e)), Infinity);
    const defMult = engine.getTerrainDefenseMultiplier(rk, unit.ownerId);
    const city = engine.getCityAt(rk);
    let score = (minDist - currMinDist) * 14 + (defMult - 1) * 18;
    if (rt.hasRuins) score += 20;
    if (city && city.ownerId !== unit.ownerId && minDist >= 2) score += 30;
    if (score > bestScore) {
      bestScore = score;
      bestKey = rk;
    }
  }

  if (bestKey && bestScore > 4) {
    return engine.moveUnit(unit.id, bestKey);
  }
  return false;
}

function tryAttackBestTarget(
  engine: GameEngine,
  unit: Unit,
  allowTrade: boolean,
  killsOnly = false,
  focusMap?: Map<string, number>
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

    const totalDmg = preview.attackerDamage + preview.knockbackCrushDamage;
    let score = totalDmg * 2 - preview.defenderCounter * 1.3;
    if (preview.willKill) score += 38;
    if (preview.willDie) score -= 48;
    score += (preview.splashTargets.length + preview.pierceTargets.length + preview.hellfireTargets.length) * 11;

    // Blood WASM v6.0 Multi-Unit Focus-Fire Coordination bonus!
    const focusPrio = focusMap?.get(tk) ?? 0;
    if (focusPrio > 0) score += Math.round(focusPrio * 0.14);

    // Bonus for hitting an enemy currently sieging one of our cities!
    const city = engine.getCityAt(tk);
    if (city && city.ownerId === unit.ownerId) score += 28;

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

function buildEnemyThreatMap(engine: GameEngine, tribeId: TribeId, visible: Set<string>): Int32Array | null {
  const enemies = Array.from(engine.units.values()).filter(
    (u) => u.ownerId !== tribeId && engine.isUnitVisibleTo(u, tribeId, visible)
  );
  const n = enemies.length;
  const eq = new Int32Array(n);
  const er = new Int32Array(n);
  const eatk = new Int32Array(n);
  const erng = new Int32Array(n);
  const erch = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const e = enemies[i];
    const st = engine.getEffectiveStats(e);
    eq[i] = e.q;
    er[i] = e.r;
    eatk[i] = st.attack;
    erng[i] = st.range;
    erch[i] = st.move + st.range;
  }
  const wasmThreat = bloodKernel.computeThreatMap(engine.radius, eq, er, eatk, erng, erch);
  if (wasmThreat) return wasmThreat;

  // TypeScript fallback when Blood WASM is paused
  const side = engine.radius * 2 + 1;
  const out = new Int32Array(side * side);
  for (let qOff = 0; qOff < side; qOff++) {
    const q = qOff - engine.radius;
    for (let rOff = 0; rOff < side; rOff++) {
      const r = rOff - engine.radius;
      let acc = 0;
      for (let i = 0; i < n; i++) {
        const d = hexDist({ q, r }, { q: eq[i], r: er[i] });
        if (d <= erch[i]) acc += d <= erng[i] ? eatk[i] * 2 : eatk[i];
      }
      out[qOff * side + rOff] = acc;
    }
  }
  return out;
}

function pickBestMoveTile(
  engine: GameEngine,
  unit: Unit,
  reachable: string[],
  focusMap?: Map<string, number>
): string | null {
  const tribeId = unit.ownerId;
  const p = engine.players[tribeId];
  const stats = engine.getEffectiveStats(unit);
  const def = UNITS[unit.type];
  const isRanged = stats.range >= 2;
  const isHard = engine.config.difficulty === 'hard';
  const isEasy = engine.config.difficulty === 'easy';
  const canRush = def.abilities.includes('rush');
  const hasRampage = def.abilities.includes('rampage');
  const visible = engine.getVisibleTiles(tribeId);
  const noiseScale = isEasy ? 5 : 2;

  const goals: Array<{ q: number; r: number; weight: number; isEnemyUnit?: boolean }> = [];
  const threatenedOwnCities = new Set<string>();

  const visibleEnemies: Unit[] = [];
  for (const u of engine.units.values()) {
    if (u.ownerId !== tribeId && engine.isUnitVisibleTo(u, tribeId, visible)) {
      visibleEnemies.push(u);
      const focusBonus = Math.min(26, Math.round((focusMap?.get(u.tileKey) ?? 0) * 0.06));
      goals.push({ q: u.q, r: u.r, weight: 24 + focusBonus, isEnemyUnit: true });
    }
  }

  for (const c of engine.cities.values()) {
    if (c.ownerId !== tribeId) {
      goals.push({
        q: c.q,
        r: c.r,
        weight: c.ownerId === null ? 44 : c.isCapital ? 52 : 40,
      });
    } else if (visibleEnemies.some((e) => hexDist(c, e) <= 3)) {
      threatenedOwnCities.add(c.tileKey);
    }
  }
  for (const t of engine.tiles.values()) {
    if (t.hasRuins && p.explored.has(t.key)) {
      goals.push({ q: t.q, r: t.r, weight: 32 });
    }
  }

  // Use Blood WASM v5.0 Tactical Threat Map + Batch Candidate Evaluator on Normal/Hard!
  if (!isEasy && bloodKernel.isActive() && reachable.length > 0 && reachable.length <= 256) {
    const threatMap = buildEnemyThreatMap(engine, tribeId, visible);
    const side = engine.radius * 2 + 1;
    const n = reachable.length;
    const flags = new Uint32Array(n);
    const threat = new Int32Array(n);
    const goalDist = new Int32Array(n);
    const bestKill = new Int32Array(n);
    const bestDmg = new Int32Array(n);
    const bestCtr = new Int32Array(n);

    for (let i = 0; i < n; i++) {
      const rk = reachable[i];
      const rt = engine.tiles.get(rk)!;
      const city = engine.getCityAt(rk);
      let fl = 0;
      if (city && city.ownerId !== tribeId) fl |= 1;
      if (rt.hasRuins) fl |= 2;
      if (threatenedOwnCities.has(rk)) fl |= 4;
      if (rt.terrain === 'forest' || rt.terrain === 'mountain') fl |= 8;
      if (rt.hasRoad) fl |= 16;

      let fogCnt = 0;
      for (const nc of hexNeighbors(rt)) {
        const nk = hexKey(nc.q, nc.r);
        if (engine.tiles.has(nk) && !p.explored.has(nk)) fogCnt++;
      }
      fl |= (Math.min(6, fogCnt) & 15) << 8;
      flags[i] = fl >>> 0;

      const idx = (rt.q + engine.radius) * side + (rt.r + engine.radius);
      threat[i] = threatMap && idx >= 0 && idx < threatMap.length ? threatMap[idx] : 0;

      let bestGd = 20;
      for (const g of goals) {
        const d = hexDist(rt, g);
        const effD = isRanged && g.isEnemyUnit ? Math.abs(d - stats.range) : d;
        if (effD < bestGd) bestGd = effD;
      }
      goalDist[i] = bestGd;

      // Lookahead combat evaluation if this unit can strike after moving (Rush units)
      let bKill = 0;
      let bDmg = 0;
      let bCtr = 0;
      if (canRush && visibleEnemies.length > 0) {
        const origQ = unit.q;
        const origR = unit.r;
        const origKey = unit.tileKey;
        unit.q = rt.q;
        unit.r = rt.r;
        unit.tileKey = rk;
        for (const e of visibleEnemies) {
          const d = hexDist(rt, e);
          if (d >= 1 && d <= stats.range) {
            const prev = engine.previewCombat(unit, e.tileKey);
            if (prev) {
              const tot = prev.attackerDamage + prev.knockbackCrushDamage;
              const killVal = prev.willKill ? (hasRampage ? 2 : 1) : 0;
              if (killVal > bKill || (killVal === bKill && tot - prev.defenderCounter > bDmg - bCtr)) {
                bKill = killVal;
                bDmg = tot;
                bCtr = prev.defenderCounter;
              }
            }
          }
        }
        unit.q = origQ;
        unit.r = origR;
        unit.tileKey = origKey;
      }
      bestKill[i] = bKill;
      bestDmg[i] = bDmg;
      bestCtr[i] = bCtr;
    }

    const res = bloodKernel.pickAiMove(
      flags,
      threat,
      goalDist,
      bestKill,
      bestDmg,
      bestCtr,
      unit.hp,
      unit.maxHp,
      stats.range,
      isHard
    );
    if (res && res.bestIdx >= 0 && res.bestIdx < n) {
      return reachable[res.bestIdx];
    }
  }

  let bestKey: string | null = null;
  let bestScore = -Infinity;

  for (const rk of reachable) {
    const rt = engine.tiles.get(rk)!;
    let score = Math.random() * noiseScale;

    // Huge priority for stepping directly on neutral/enemy city or ruins!
    const city = engine.getCityAt(rk);
    if (city && city.ownerId !== tribeId) score += 125;
    if (rt.hasRuins) score += 85;

    // Ranged unit kiting: prefer staying at optimal range instead of walking into melee!
    if (isRanged && visibleEnemies.length > 0) {
      let minEnemyDist = Infinity;
      for (const e of visibleEnemies) {
        const d = hexDist(rt, e);
        if (d < minEnemyDist) minEnemyDist = d;
      }
      if (minEnemyDist === stats.range) score += 26;
      else if (minEnemyDist === 1) score -= 22;
      else if (minEnemyDist > stats.range) score += Math.max(-10, 20 - (minEnemyDist - stats.range) * 6);
    }

    // Pull toward closest high-value goal
    let bestGoalPull = -Infinity;
    for (const g of goals) {
      const d = hexDist(rt, g);
      const effectiveDist = isRanged && g.isEnemyUnit ? Math.abs(d - stats.range) : d;
      const pull = g.weight - effectiveDist * 5;
      if (pull > bestGoalPull) bestGoalPull = pull;
    }
    if (bestGoalPull > -Infinity) score += bestGoalPull;

    // Fog exploration bonus (bounded check around rt instead of full map scan)
    let fogCount = 0;
    for (const nc of hexNeighbors(rt)) {
      const nk = hexKey(nc.q, nc.r);
      if (engine.tiles.has(nk) && !p.explored.has(nk)) fogCount++;
    }
    score += Math.min(12, fogCount * 3);

    // Defensive terrain preference
    if (rt.terrain === 'forest') score += 2.5;
    if (rt.terrain === 'mountain') score += 3;
    if (rt.hasRoad) score += 1;

    if (score > bestScore) {
      bestScore = score;
      bestKey = rk;
    }
  }

  return bestKey;
}
