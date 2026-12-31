import { BUILDINGS, RESOURCE_TECH, TECHS, TRIBES, TRIBE_LIST, UNITS } from './data';
import { getHellfireTiles, getTileBehind, hexDist, hexInRange, hexKey, hexNeighbors } from './hex';
import { generateMap } from './mapGen';
import {
  BuildingType,
  City,
  CityUpgradeChoice,
  CombatPreview,
  GameConfig,
  GameEvent,
  PlayerState,
  SerializedGameState,
  TechId,
  Tile,
  TribeId,
  Unit,
  UnitStats,
  UnitTypeId,
} from './types';

export const SAVE_STORAGE_KEY = 'hexonia_reborn_autosave_v2';

export class GameEngine {
  config: GameConfig;
  turn = 1;
  maxTurns: number;
  radius = 8;
  private nextUnitId = 1;
  tiles = new Map<string, Tile>();
  cities = new Map<string, City>();
  units = new Map<string, Unit>();
  players: Record<TribeId, PlayerState>;
  winner: TribeId | null = null;
  gameOver = false;
  events: GameEvent[] = [];
  turnLog: string[] = [];
  private autoSave = true;
  private batchDepth = 0;
  private dirtyDuringBatch = false;
  private listeners: Array<() => void> = [];

  constructor(config: GameConfig, savedState?: SerializedGameState, autoSave = true) {
    this.autoSave = autoSave;
    this.config = savedState ? savedState.config : config;
    this.maxTurns = this.config.mode === 'score' ? 30 : 999;
    this.players = {} as Record<TribeId, PlayerState>;
    if (savedState) {
      this.hydrate(savedState);
    } else {
      this.initGame();
    }
  }

  static loadSavedSummary(): { tribe: TribeId; turn: number; savedAt: number; mode: string } | null {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as SerializedGameState;
      if (data.version !== 2 || data.gameOver) return null;
      return {
        tribe: data.config.playerTribe,
        turn: data.turn,
        savedAt: data.savedAt,
        mode: data.config.mode,
      };
    } catch {
      return null;
    }
  }

  static loadFromStorage(): GameEngine | null {
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as SerializedGameState;
      if (data.version !== 2) return null;
      return new GameEngine(data.config, data);
    } catch {
      return null;
    }
  }

  saveToStorage(): void {
    if (!this.autoSave) return;
    try {
      const payload: SerializedGameState = {
        version: 2,
        savedAt: Date.now(),
        config: this.config,
        turn: this.turn,
        maxTurns: this.maxTurns,
        radius: this.radius,
        nextUnitId: this.nextUnitId,
        winner: this.winner,
        gameOver: this.gameOver,
        tiles: Array.from(this.tiles.values()),
        cities: Array.from(this.cities.values()),
        units: Array.from(this.units.values()),
        players: TRIBE_LIST.map((tid) => ({
          tribeId: tid,
          isHuman: this.players[tid].isHuman,
          alive: this.players[tid].alive,
          gold: this.players[tid].gold,
          score: this.players[tid].score,
          techs: Array.from(this.players[tid].techs),
          explored: Array.from(this.players[tid].explored),
        })),
      };
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }

  private hydrate(s: SerializedGameState): void {
    this.turn = s.turn;
    this.maxTurns = s.maxTurns;
    this.radius = s.radius;
    this.nextUnitId = s.nextUnitId;
    this.winner = s.winner;
    this.gameOver = s.gameOver;
    this.tiles.clear();
    for (const t of s.tiles) this.tiles.set(t.key, { ...t });
    this.cities.clear();
    for (const c of s.cities) this.cities.set(c.id, { ...c, pendingUpgrades: [...c.pendingUpgrades] });
    this.units.clear();
    for (const u of s.units) this.units.set(u.id, { ...u });
    for (const p of s.players) {
      this.players[p.tribeId] = {
        tribeId: p.tribeId,
        isHuman: p.isHuman,
        alive: p.alive,
        gold: p.gold,
        score: p.score,
        techs: new Set(p.techs),
        explored: new Set(p.explored),
      };
    }
  }

  onChange(fn: () => void): () => void {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== fn);
    };
  }

  emitChange(): void {
    if (this.batchDepth > 0) {
      this.dirtyDuringBatch = true;
      return;
    }
    this.saveToStorage();
    for (const fn of this.listeners) fn();
  }

  private beginBatch(): void {
    this.batchDepth++;
  }

  private endBatch(): void {
    if (this.batchDepth > 0) this.batchDepth--;
    if (this.batchDepth === 0 && this.dirtyDuringBatch) {
      this.dirtyDuringBatch = false;
      this.emitChange();
    }
  }

  consumeEvents(): GameEvent[] {
    const ev = this.events;
    this.events = [];
    return ev;
  }

  private pushEvent(e: GameEvent): void {
    this.events.push(e);
    if (e.message) {
      this.turnLog.unshift(`T${this.turn}: ${e.message}`);
      if (this.turnLog.length > 25) this.turnLog.pop();
    }
  }

  private initGame(): void {
    this.nextUnitId = 1;
    const generated = generateMap(this.config.mapSize);
    this.radius = generated.radius;
    this.tiles = generated.tiles;
    this.cities = generated.cities;
    this.units.clear();
    this.turn = 1;
    this.winner = null;
    this.gameOver = false;
    this.events = [];
    this.turnLog = [];

    for (const tribeId of TRIBE_LIST) {
      const def = TRIBES[tribeId];
      const isHuman = tribeId === this.config.playerTribe;
      const diffBonus = !isHuman && this.config.difficulty === 'hard' ? 4 : 0;
      const startGold = 5 + (def.startingExtraGold ?? 0) + diffBonus;

      this.players[tribeId] = {
        tribeId,
        isHuman,
        alive: true,
        gold: startGold,
        score: 0,
        techs: new Set<TechId>([def.startingTech]),
        explored: new Set<string>(),
      };

      const capKey = generated.capitalKeys[tribeId];
      const capCity = this.getCityAt(capKey)!;
      this.tiles.get(capKey)!.hasRoad = true;

      // Spawn starting Warrior on capital
      this.spawnUnit('warrior', tribeId, capCity.id, capKey, false);

      // Spawn Tribe's signature extra unit on an adjacent land tile!
      if (def.startingExtraUnit) {
        const adj = hexNeighbors({ q: capCity.q, r: capCity.r })
          .map((c) => this.tiles.get(hexKey(c.q, c.r)))
          .find((t) => t && t.terrain !== 'water' && t.terrain !== 'ocean' && !this.getUnitAt(t.key));
        if (adj) {
          this.spawnUnit(def.startingExtraUnit, tribeId, capCity.id, adj.key, false);
        }
      }

      this.revealAround(tribeId, capCity.q, capCity.r, 2);
    }

    for (const unit of this.units.values()) {
      this.revealAround(unit.ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1);
    }

    this.recomputeScores();
    this.saveToStorage();
  }

  get humanTribe(): TribeId {
    return this.config.playerTribe;
  }

  get humanPlayer(): PlayerState {
    return this.players[this.humanTribe];
  }

  getTile(key: string): Tile | undefined {
    return this.tiles.get(key);
  }

  getCityAt(tileKey: string): City | undefined {
    for (const c of this.cities.values()) {
      if (c.tileKey === tileKey) return c;
    }
    return undefined;
  }

  getUnitAt(tileKey: string): Unit | undefined {
    for (const u of this.units.values()) {
      if (u.tileKey === tileKey) return u;
    }
    return undefined;
  }

  getPlayerCities(tribeId: TribeId): City[] {
    return Array.from(this.cities.values()).filter((c) => c.ownerId === tribeId);
  }

  getPlayerUnits(tribeId: TribeId): Unit[] {
    return Array.from(this.units.values()).filter((u) => u.ownerId === tribeId);
  }

  getCityPopCount(cityId: string): number {
    let count = 0;
    for (const u of this.units.values()) {
      if (u.homeCityId === cityId && !UNITS[u.type].isGuardian) count++;
    }
    return count;
  }

  getCityPopCap(city: City): number {
    return city.level + 1 + city.popBonus;
  }

  getIncome(tribeId: TribeId): number {
    const cities = this.getPlayerCities(tribeId);
    let total = 0;
    for (const c of cities) {
      total += (c.isCapital ? 1 : 0) + c.level + c.goldBonus;
    }
    if (!this.players[tribeId].isHuman) {
      if (this.config.difficulty === 'easy') total = Math.max(2, Math.floor(total * 0.85));
      if (this.config.difficulty === 'hard') total += 2;
    }
    return total;
  }

  getTechCost(tribeId: TribeId, techId: TechId): number {
    const tech = TECHS[techId];
    const cityCount = Math.max(1, this.getPlayerCities(tribeId).length);
    return tech.baseCost + (cityCount - 1) * 2;
  }

  canResearch(tribeId: TribeId, techId: TechId): boolean {
    const p = this.players[tribeId];
    const tech = TECHS[techId];
    if (p.techs.has(techId)) return false;
    if (!tech.prereqs.every((req) => p.techs.has(req))) return false;
    return p.gold >= this.getTechCost(tribeId, techId);
  }

  hasTechPrereqs(tribeId: TribeId, techId: TechId): boolean {
    const p = this.players[tribeId];
    return TECHS[techId].prereqs.every((req) => p.techs.has(req));
  }

  researchTech(tribeId: TribeId, techId: TechId): boolean {
    if (!this.canResearch(tribeId, techId)) return false;
    const p = this.players[tribeId];
    const cost = this.getTechCost(tribeId, techId);
    p.gold -= cost;
    p.techs.add(techId);
    this.updateTradeRoutes(tribeId);
    this.recomputeScores();
    this.pushEvent({
      type: 'research',
      tribeId,
      message: `${TRIBES[tribeId].name} researched ${TECHS[techId].name}!`,
    });
    this.emitChange();
    return true;
  }

  revealAround(tribeId: TribeId, q: number, r: number, radius: number): void {
    const p = this.players[tribeId];
    for (const c of hexInRange({ q, r }, radius)) {
      const k = hexKey(c.q, c.r);
      if (this.tiles.has(k)) p.explored.add(k);
    }
  }

  spawnUnit(
    type: UnitTypeId,
    ownerId: TribeId,
    homeCityId: string | null,
    tileKey: string,
    justTrained = true
  ): Unit {
    const tile = this.tiles.get(tileKey)!;
    const def = UNITS[type];
    const isNaval = (tile.terrain === 'water' || tile.terrain === 'ocean') && !def.abilities.includes('flight');
    const unit: Unit = {
      id: `u_${this.nextUnitId++}`,
      type,
      ownerId,
      homeCityId,
      q: tile.q,
      r: tile.r,
      tileKey,
      hp: def.stats.hp,
      maxHp: def.stats.hp,
      kills: 0,
      veteran: false,
      hasMoved: justTrained,
      hasAttacked: justTrained,
      canRetreat: false,
      isNaval,
      justTrained,
    };
    this.units.set(unit.id, unit);
    this.revealAround(ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1);
    return unit;
  }

  getEffectiveStats(unit: Unit): UnitStats {
    const def = UNITS[unit.type];
    const base = unit.isNaval && def.waterStats ? { ...def.waterStats } : { ...def.stats };
    const p = this.players[unit.ownerId];

    if (unit.isNaval) {
      base.move += TRIBES[unit.ownerId].boatMoveBonus ?? 0;
      if (p.techs.has('water_mastery')) base.move += 1;
    }
    if (unit.type === 'guard' && p.techs.has('plant_mastery')) {
      base.defense = Math.round(base.defense * 1.5);
    }
    if ((unit.type === 'horseman' || unit.type === 'knight' || unit.type === 'paladin') && p.techs.has('fire_mastery')) {
      base.defense = Math.round(base.defense * 1.5);
    }
    if ((unit.type === 'archer' || unit.type === 'arbalist' || unit.type === 'cannon') && p.techs.has('earth_mastery')) {
      base.sight += 1;
      base.range += 1;
    }
    return base;
  }

  canUnitAct(unit: Unit): boolean {
    if (unit.justTrained) return false;
    if (!unit.hasMoved) return true;
    if (unit.canRetreat) return true;
    if (!unit.hasAttacked) {
      const def = UNITS[unit.type];
      if (!unit.hasMoved || def.abilities.includes('rush')) {
        if (this.getAttackableTiles(unit).length > 0) return true;
        if (def.abilities.includes('heal_aura') && this.getHealableAllies(unit).length > 0) return true;
      }
    }
    return false;
  }

  getHealableAllies(unit: Unit): Unit[] {
    const def = UNITS[unit.type];
    if (!def.abilities.includes('heal_aura')) return [];
    const allies: Unit[] = [];
    for (const nc of hexNeighbors(unit)) {
      const au = this.getUnitAt(hexKey(nc.q, nc.r));
      if (au && au.ownerId === unit.ownerId && au.hp < au.maxHp) {
        allies.push(au);
      }
    }
    return allies;
  }

  castHealAura(unitId: string): boolean {
    const unit = this.units.get(unitId);
    if (!unit || unit.justTrained || unit.hasAttacked) return false;
    if (!UNITS[unit.type].abilities.includes('heal_aura')) return false;

    const allies = this.getHealableAllies(unit);
    if (allies.length === 0 && unit.hp >= unit.maxHp) return false;

    for (const ally of allies) {
      const amt = Math.min(8, ally.maxHp - ally.hp);
      ally.hp += amt;
      this.pushEvent({
        type: 'heal',
        tileKey: ally.tileKey,
        unitId: ally.id,
        damage: amt,
        tribeId: unit.ownerId,
      });
    }
    if (unit.hp < unit.maxHp) {
      const selfAmt = Math.min(6, unit.maxHp - unit.hp);
      unit.hp += selfAmt;
      this.pushEvent({
        type: 'heal',
        tileKey: unit.tileKey,
        unitId: unit.id,
        damage: selfAmt,
        tribeId: unit.ownerId,
      });
    }

    unit.hasMoved = true;
    unit.hasAttacked = true;
    this.pushEvent({
      type: 'heal_aura',
      tileKey: unit.tileKey,
      unitId: unit.id,
      tribeId: unit.ownerId,
      message: `${UNITS[unit.type].name} cast Healing Aura!`,
    });
    this.emitChange();
    return true;
  }

  getReachableTiles(unit: Unit): string[] {
    if (unit.justTrained) return [];
    if (unit.hasMoved && !unit.canRetreat) return [];

    const def = UNITS[unit.type];
    const stats = this.getEffectiveStats(unit);
    const p = this.players[unit.ownerId];
    const canFly = def.abilities.includes('flight');
    const isStealth = def.abilities.includes('stealth');
    const canWater = canFly || p.techs.has('water_bomber');
    const canOcean = canFly || p.techs.has('ocean_admiral');
    const maxMove = unit.canRetreat ? 1 : stats.move;

    const visited = new Map<string, number>();
    visited.set(unit.tileKey, 0);
    const queue: Array<{ key: string; cost: number; naval: boolean }> = [
      { key: unit.tileKey, cost: 0, naval: unit.isNaval },
    ];
    const result: string[] = [];

    while (queue.length > 0) {
      queue.sort((a, b) => a.cost - b.cost);
      const curr = queue.shift()!;
      const currTile = this.tiles.get(curr.key)!;

      for (const nc of hexNeighbors(currTile)) {
        const nk = hexKey(nc.q, nc.r);
        const nt = this.tiles.get(nk);
        if (!nt) continue;

        if (nt.terrain === 'water' && !canWater) continue;
        if (nt.terrain === 'ocean' && !canOcean) continue;

        const occ = this.getUnitAt(nk);
        if (occ) continue;

        const targetNaval = (nt.terrain === 'water' || nt.terrain === 'ocean') && !canFly;
        const embarkingOrDisembarking = !canFly && curr.naval !== targetNaval;

        // Road movement bonus! Moving road -> road costs 0.5 move!
        let stepCost = currTile.hasRoad && nt.hasRoad ? 0.5 : 1;
        if (!canFly) {
          if (nt.terrain === 'mountain') stepCost = maxMove;
          else if (nt.terrain === 'forest' && !nt.hasRoad && maxMove > 1) stepCost = 2;
          if (embarkingOrDisembarking && !p.techs.has('water_mastery')) {
            stepCost = Math.max(stepCost, maxMove - curr.cost);
          }
        }

        // Zone of Control (Flight and Stealth/Assassin ignore ZoC!)
        const adjEnemy =
          !canFly &&
          !isStealth &&
          hexNeighbors(nt).some((ac) => {
            const au = this.getUnitAt(hexKey(ac.q, ac.r));
            return au && au.ownerId !== unit.ownerId;
          });

        const nextCost = curr.cost + stepCost;
        if (nextCost > maxMove + 0.001) continue;

        const finalCost = adjEnemy ? maxMove : nextCost;
        const prevBest = visited.get(nk);
        if (prevBest === undefined || finalCost < prevBest - 0.001) {
          visited.set(nk, finalCost);
          if (!result.includes(nk)) result.push(nk);
          if (finalCost < maxMove - 0.001) {
            queue.push({ key: nk, cost: finalCost, naval: targetNaval });
          }
        }
      }
    }

    return result;
  }

  getAttackableTiles(unit: Unit): string[] {
    if (unit.justTrained || unit.hasAttacked) return [];
    const def = UNITS[unit.type];
    if (unit.hasMoved && !def.abilities.includes('rush')) return [];

    const stats = this.getEffectiveStats(unit);
    const p = this.players[unit.ownerId];
    const results: string[] = [];

    for (const enemy of this.units.values()) {
      if (enemy.ownerId === unit.ownerId) continue;
      if (!p.explored.has(enemy.tileKey)) continue;
      if (hexDist(unit, enemy) <= stats.range) {
        results.push(enemy.tileKey);
      }
    }
    return results;
  }

  getTerrainDefenseMultiplier(tileKey: string, defenderOwner: TribeId): number {
    const tile = this.tiles.get(tileKey);
    if (!tile) return 1;
    const city = this.getCityAt(tileKey);
    if (city && city.ownerId === defenderOwner) {
      return city.hasWall ? 1.6 : 1.3;
    }
    if (tile.terrain === 'mountain') return 1.4;
    if (tile.terrain === 'forest') return 1.2;
    return 1.0;
  }

  previewCombat(attacker: Unit, targetKey: string): CombatPreview | null {
    const defender = this.getUnitAt(targetKey);
    if (!defender || defender.ownerId === attacker.ownerId) return null;

    const atkDef = UNITS[attacker.type];
    const atkStats = this.getEffectiveStats(attacker);
    const defStats = this.getEffectiveStats(defender);
    const defMult = this.getTerrainDefenseMultiplier(targetKey, defender.ownerId);

    const atkHpFactor = 0.45 + 0.55 * (attacker.hp / attacker.maxHp);
    const defHpFactor = 0.45 + 0.55 * (defender.hp / defender.maxHp);

    const atkForce = atkStats.attack * atkHpFactor;
    const defForce = defStats.defense * defMult * defHpFactor;
    const attackerDamage = Math.max(2, Math.round(atkForce * 1.45 * (atkForce / (atkForce + defForce * 0.85))));

    const remainingDefHp = defender.hp - attackerDamage;
    const willKill = remainingDefHp <= 0;

    let defenderCounter = 0;
    const dist = hexDist(attacker, defender);
    if (!willKill && dist <= defStats.range) {
      const counterHpFactor = 0.45 + 0.55 * (remainingDefHp / defender.maxHp);
      const ctrForce = defStats.counter * counterHpFactor;
      const atkDefMult = this.getTerrainDefenseMultiplier(attacker.tileKey, attacker.ownerId);
      const atkDefForce = atkStats.defense * atkDefMult * atkHpFactor;
      defenderCounter = Math.max(1, Math.round(ctrForce * 1.3 * (ctrForce / (ctrForce + atkDefForce * 0.9))));
    }

    const willDie = attacker.hp - defenderCounter <= 0;

    const splashTargets: string[] = [];
    const pierceTargets: string[] = [];
    const hellfireTargets: string[] = [];
    let knockbackTo: string | null = null;
    let knockbackCrush = false;

    if (atkDef.abilities.includes('splash')) {
      for (const nc of hexNeighbors(defender)) {
        const nk = hexKey(nc.q, nc.r);
        const nu = this.getUnitAt(nk);
        if (nu && nu.ownerId !== attacker.ownerId) splashTargets.push(nk);
      }
    }

    if (atkDef.abilities.includes('pierce') && dist === 1) {
      const behind = getTileBehind(attacker, defender);
      if (behind) {
        const bk = hexKey(behind.q, behind.r);
        const bu = this.getUnitAt(bk);
        if (bu && bu.ownerId !== attacker.ownerId) pierceTargets.push(bk);
      }
    }

    if (atkDef.abilities.includes('hellfire') && dist === 1) {
      for (const hc of getHellfireTiles(attacker, defender)) {
        const hk = hexKey(hc.q, hc.r);
        const hu = this.getUnitAt(hk);
        if (hu && hu.ownerId !== attacker.ownerId) hellfireTargets.push(hk);
      }
    }

    if (atkDef.abilities.includes('knockback') && !willKill && dist === 1) {
      const behind = getTileBehind(attacker, defender);
      if (behind) {
        const bk = hexKey(behind.q, behind.r);
        const bt = this.tiles.get(bk);
        const blocked = !bt || bt.terrain === 'ocean' || bt.terrain === 'water' || Boolean(this.getUnitAt(bk));
        if (blocked) knockbackCrush = true;
        else knockbackTo = bk;
      } else {
        knockbackCrush = true;
      }
    }

    return {
      attackerDamage,
      defenderCounter,
      willKill,
      willDie,
      defenseMultiplier: defMult,
      splashTargets,
      pierceTargets,
      hellfireTargets,
      knockbackTo,
      knockbackCrush,
    };
  }

  moveUnit(unitId: string, toKey: string): boolean {
    const unit = this.units.get(unitId);
    if (!unit) return false;
    if (!this.getReachableTiles(unit).includes(toKey)) return false;

    const fromKey = unit.tileKey;
    const fromCity = this.getCityAt(fromKey);
    if (fromCity && fromCity.capturingBy === unit.ownerId) {
      fromCity.capturingBy = null;
    }

    const toTile = this.tiles.get(toKey)!;
    const def = UNITS[unit.type];
    const wasNaval = unit.isNaval;
    const nowNaval = (toTile.terrain === 'water' || toTile.terrain === 'ocean') && !def.abilities.includes('flight');

    unit.q = toTile.q;
    unit.r = toTile.r;
    unit.tileKey = toKey;
    unit.isNaval = nowNaval;

    if (unit.canRetreat) {
      unit.canRetreat = false;
      unit.hasMoved = true;
      unit.hasAttacked = true;
    } else {
      unit.hasMoved = true;
      if (wasNaval !== nowNaval && !this.players[unit.ownerId].techs.has('water_mastery')) {
        unit.hasAttacked = true;
      }
    }

    this.revealAround(unit.ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1);
    this.pushEvent({ type: 'move', unitId: unit.id, fromKey, toKey, tribeId: unit.ownerId });

    if (toTile.hasRuins) this.claimRuins(unit, toTile);

    const city = this.getCityAt(toKey);
    if (city && city.ownerId !== unit.ownerId) {
      city.capturingBy = unit.ownerId;
      this.pushEvent({
        type: 'capture',
        tileKey: toKey,
        tribeId: unit.ownerId,
        message: `${TRIBES[unit.ownerId].name} is sieging ${city.name}! Hold until next turn to capture.`,
      });
    }

    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private claimRuins(unit: Unit, tile: Tile): void {
    tile.hasRuins = false;
    const p = this.players[unit.ownerId];
    const roll = Math.random();

    if (roll < 0.4) {
      p.gold += 10;
      this.pushEvent({
        type: 'ruins',
        tileKey: tile.key,
        tribeId: unit.ownerId,
        message: `Ruins explored! Found +10 Gold!`,
      });
    } else if (roll < 0.72) {
      const avail = (Object.keys(TECHS) as TechId[]).filter(
        (id) => !p.techs.has(id) && TECHS[id].prereqs.every((req) => p.techs.has(req))
      );
      if (avail.length > 0) {
        const granted = avail[Math.floor(Math.random() * avail.length)];
        p.techs.add(granted);
        this.pushEvent({
          type: 'ruins',
          tileKey: tile.key,
          tribeId: unit.ownerId,
          message: `Ancient Scrolls! Unlocked ${TECHS[granted].name} for free!`,
        });
      } else {
        p.gold += 12;
        this.pushEvent({
          type: 'ruins',
          tileKey: tile.key,
          tribeId: unit.ownerId,
          message: `Ruins explored! Found +12 Gold!`,
        });
      }
    } else {
      this.revealAround(unit.ownerId, tile.q, tile.r, 3);
      p.gold += 5;
      this.pushEvent({
        type: 'ruins',
        tileKey: tile.key,
        tribeId: unit.ownerId,
        message: `Watchtower Ruins! Revealed surrounding map & +5 Gold!`,
      });
    }
  }

  attackUnit(unitId: string, targetKey: string): boolean {
    const attacker = this.units.get(unitId);
    if (!attacker) return false;
    if (!this.getAttackableTiles(attacker).includes(targetKey)) return false;

    const defender = this.getUnitAt(targetKey);
    if (!defender) return false;

    const preview = this.previewCombat(attacker, targetKey);
    if (!preview) return false;

    const atkDef = UNITS[attacker.type];
    const dist = hexDist(attacker, defender);

    // Emit projectile visual for ranged strikes
    if (dist > 1) {
      this.pushEvent({
        type: 'projectile',
        fromKey: attacker.tileKey,
        toKey: targetKey,
        unitId: attacker.id,
        unitType: attacker.type,
        tribeId: attacker.ownerId,
      });
    }

    // Apply primary damage
    defender.hp -= preview.attackerDamage;
    this.pushEvent({
      type: 'attack',
      unitId: attacker.id,
      unitType: attacker.type,
      fromKey: attacker.tileKey,
      toKey: targetKey,
      damage: preview.attackerDamage,
      tribeId: attacker.ownerId,
    });

    // Special VFX events
    if (atkDef.abilities.includes('hellfire')) {
      this.pushEvent({ type: 'hellfire', fromKey: attacker.tileKey, toKey: targetKey, tribeId: attacker.ownerId });
    }
    if (atkDef.abilities.includes('knockback')) {
      this.pushEvent({ type: 'shockwave', tileKey: targetKey, tribeId: attacker.ownerId });
    }

    const applyBonusDamage = (keys: string[], ratio: number) => {
      const dmg = Math.max(2, Math.round(preview.attackerDamage * ratio));
      for (const k of keys) {
        const u = this.getUnitAt(k);
        if (!u) continue;
        u.hp -= dmg;
        this.pushEvent({
          type: 'attack',
          fromKey: targetKey,
          toKey: k,
          damage: dmg,
          tribeId: attacker.ownerId,
        });
        if (u.hp <= 0) this.killUnit(u, attacker);
      }
    };

    if (preview.splashTargets.length > 0) applyBonusDamage(preview.splashTargets, 0.5);
    if (preview.pierceTargets.length > 0) applyBonusDamage(preview.pierceTargets, 0.6);
    if (preview.hellfireTargets.length > 0) applyBonusDamage(preview.hellfireTargets, 0.55);

    let killedTarget = false;
    if (defender.hp <= 0) {
      killedTarget = true;
      this.killUnit(defender, attacker);
    } else {
      if (atkDef.abilities.includes('knockback') && dist === 1) {
        if (preview.knockbackTo) {
          const kt = this.tiles.get(preview.knockbackTo)!;
          defender.q = kt.q;
          defender.r = kt.r;
          defender.tileKey = kt.key;
          this.pushEvent({
            type: 'move',
            unitId: defender.id,
            fromKey: targetKey,
            toKey: kt.key,
            tribeId: defender.ownerId,
          });
        } else if (preview.knockbackCrush) {
          defender.hp -= 6;
          this.pushEvent({
            type: 'attack',
            fromKey: attacker.tileKey,
            toKey: targetKey,
            damage: 6,
            tribeId: attacker.ownerId,
          });
          if (defender.hp <= 0) {
            killedTarget = true;
            this.killUnit(defender, attacker);
          }
        }
      }

      if (!killedTarget && preview.defenderCounter > 0) {
        attacker.hp -= preview.defenderCounter;
        this.pushEvent({
          type: 'attack',
          unitId: defender.id,
          unitType: defender.type,
          fromKey: defender.tileKey,
          toKey: attacker.tileKey,
          damage: preview.defenderCounter,
          tribeId: defender.ownerId,
        });
        if (attacker.hp <= 0) this.killUnit(attacker, defender);
      }
    }

    if (this.units.has(attacker.id)) {
      if (killedTarget && dist === 1 && !this.getUnitAt(targetKey)) {
        const tt = this.tiles.get(targetKey)!;
        const canFly = atkDef.abilities.includes('flight');
        const p = this.players[attacker.ownerId];
        const canEnter =
          (tt.terrain !== 'water' && tt.terrain !== 'ocean') ||
          canFly ||
          (tt.terrain === 'water' && p.techs.has('water_bomber')) ||
          (tt.terrain === 'ocean' && p.techs.has('ocean_admiral'));

        if (canEnter) {
          const oldKey = attacker.tileKey;
          const oldCity = this.getCityAt(oldKey);
          if (oldCity && oldCity.capturingBy === attacker.ownerId) oldCity.capturingBy = null;
          attacker.q = tt.q;
          attacker.r = tt.r;
          attacker.tileKey = targetKey;
          attacker.isNaval = (tt.terrain === 'water' || tt.terrain === 'ocean') && !canFly;
          this.revealAround(attacker.ownerId, attacker.q, attacker.r, this.getEffectiveStats(attacker).sight + 1);
          this.pushEvent({
            type: 'move',
            unitId: attacker.id,
            fromKey: oldKey,
            toKey: targetKey,
            tribeId: attacker.ownerId,
          });
          if (tt.hasRuins) this.claimRuins(attacker, tt);
          const targetCity = this.getCityAt(targetKey);
          if (targetCity && targetCity.ownerId !== attacker.ownerId) {
            targetCity.capturingBy = attacker.ownerId;
          }
        }
      }

      if (killedTarget && atkDef.abilities.includes('rampage')) {
        attacker.hasAttacked = false;
        attacker.hasMoved = true;
      } else {
        attacker.hasAttacked = true;
        if (atkDef.abilities.includes('retreat')) {
          attacker.canRetreat = true;
        } else {
          attacker.hasMoved = true;
        }
      }
    }

    this.checkEliminations();
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private killUnit(victim: Unit, killer: Unit): void {
    const city = this.getCityAt(victim.tileKey);
    if (city && city.capturingBy === victim.ownerId) city.capturingBy = null;
    this.units.delete(victim.id);
    this.pushEvent({ type: 'kill', tileKey: victim.tileKey, unitId: victim.id, tribeId: victim.ownerId });

    if (this.units.has(killer.id)) {
      killer.kills += 1;
      if (!killer.veteran && killer.kills >= 3) {
        killer.veteran = true;
        killer.maxHp += 5;
        killer.hp = killer.maxHp;
        this.pushEvent({
          type: 'veteran',
          tileKey: killer.tileKey,
          unitId: killer.id,
          tribeId: killer.ownerId,
          message: `${UNITS[killer.type].name} promoted to Veteran! (+5 Max HP & Full Heal)`,
        });
      }
    }
  }

  healUnit(unitId: string): boolean {
    const unit = this.units.get(unitId);
    if (!unit || unit.hasMoved || unit.hasAttacked || unit.justTrained) return false;
    if (unit.hp >= unit.maxHp) return false;

    const tile = this.tiles.get(unit.tileKey);
    const inFriendly = tile?.ownerCityId
      ? this.cities.get(tile.ownerCityId)?.ownerId === unit.ownerId
      : false;
    let healAmt = inFriendly ? 6 : 4;
    if (
      (unit.type === 'spearman' || unit.type === 'swordsman') &&
      this.players[unit.ownerId].techs.has('mineral_mastery')
    ) {
      healAmt = Math.round(healAmt * 1.5);
    }

    unit.hp = Math.min(unit.maxHp, unit.hp + healAmt);
    unit.hasMoved = true;
    unit.hasAttacked = true;
    this.pushEvent({ type: 'heal', tileKey: unit.tileKey, unitId: unit.id, damage: healAmt, tribeId: unit.ownerId });
    this.emitChange();
    return true;
  }

  canBuildRoad(tribeId: TribeId, tileKey: string): { ok: boolean; reason?: string; cost: number } {
    const cost = 3;
    const tile = this.tiles.get(tileKey);
    if (!tile) return { ok: false, reason: 'Invalid tile', cost };
    if (tile.hasRoad) return { ok: false, reason: 'Already has Road', cost };
    if (tile.terrain !== 'plain' && tile.terrain !== 'forest') {
      return { ok: false, reason: 'Plains or Forest only', cost };
    }
    const ownerCity = tile.ownerCityId ? this.cities.get(tile.ownerCityId) : null;
    if (ownerCity && ownerCity.ownerId && ownerCity.ownerId !== tribeId) {
      return { ok: false, reason: 'Enemy territory', cost };
    }
    if (this.players[tribeId].gold < cost) return { ok: false, reason: 'Need 3 Gold', cost };
    return { ok: true, cost };
  }

  buildRoad(tribeId: TribeId, tileKey: string): boolean {
    const check = this.canBuildRoad(tribeId, tileKey);
    if (!check.ok) return false;
    const tile = this.tiles.get(tileKey)!;
    this.players[tribeId].gold -= check.cost;
    tile.hasRoad = true;
    this.pushEvent({ type: 'road', tileKey, tribeId, message: 'Built Road (2x move speed & trade links)' });
    this.updateTradeRoutes(tribeId);
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private updateTradeRoutes(tribeId: TribeId): void {
    const myCities = this.getPlayerCities(tribeId);
    const capital = myCities.find((c) => c.isCapital);
    if (!capital) return;

    const canSail = this.players[tribeId].techs.has('water_bomber');
    const visited = new Set<string>([capital.tileKey]);
    const queue: string[] = [capital.tileKey];

    while (queue.length > 0) {
      const currKey = queue.shift()!;
      const currTile = this.tiles.get(currKey)!;
      for (const nc of hexNeighbors(currTile)) {
        const nk = hexKey(nc.q, nc.r);
        if (visited.has(nk)) continue;
        const nt = this.tiles.get(nk);
        if (!nt) continue;
        const isMyCity = this.getCityAt(nk)?.ownerId === tribeId;
        const traversable = nt.hasRoad || isMyCity || (canSail && (nt.terrain === 'water' || nt.terrain === 'ocean'));
        if (traversable) {
          visited.add(nk);
          queue.push(nk);
        }
      }
    }

    for (const c of myCities) {
      if (c.isCapital) {
        c.connectedToCapital = true;
        continue;
      }
      if (!c.connectedToCapital && visited.has(c.tileKey)) {
        c.connectedToCapital = true;
        this.addCityDev(c, 1);
        this.addCityDev(capital, 1);
        this.pushEvent({
          type: 'road',
          tileKey: c.tileKey,
          tribeId,
          message: `Trade Route! ${c.name} connected to ${capital.name} (+1 Dev to both!)`,
        });
      }
    }
  }

  canHarvest(tribeId: TribeId, tileKey: string): { ok: boolean; reason?: string; cost: number } {
    const cost = 2;
    const tile = this.tiles.get(tileKey);
    if (!tile || !tile.resource) return { ok: false, reason: 'No resource', cost };
    if (!tile.ownerCityId) return { ok: false, reason: 'Outside your territory', cost };
    const city = this.cities.get(tile.ownerCityId);
    if (!city || city.ownerId !== tribeId) return { ok: false, reason: 'Not your city', cost };
    const reqTech = RESOURCE_TECH[tile.resource];
    if (!this.players[tribeId].techs.has(reqTech)) {
      return { ok: false, reason: `Requires ${TECHS[reqTech].name}`, cost };
    }
    if (this.players[tribeId].gold < cost) return { ok: false, reason: 'Need 2 Gold', cost };
    return { ok: true, cost };
  }

  harvestTile(tribeId: TribeId, tileKey: string): boolean {
    const check = this.canHarvest(tribeId, tileKey);
    if (!check.ok) return false;
    const tile = this.tiles.get(tileKey)!;
    const city = this.cities.get(tile.ownerCityId!)!;
    this.players[tribeId].gold -= check.cost;
    tile.resource = null;
    this.addCityDev(city, 1);
    this.pushEvent({ type: 'harvest', tileKey, tribeId, message: `Harvested resource (+1 Dev to ${city.name})` });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  canBuild(tribeId: TribeId, tileKey: string, buildingType: BuildingType): { ok: boolean; reason?: string; cost: number; devGain: number } {
    const bDef = BUILDINGS[buildingType];
    const tile = this.tiles.get(tileKey);
    const devGain = this.computeBuildingDevGain(tileKey, buildingType);
    if (!tile) return { ok: false, reason: 'Invalid tile', cost: bDef.cost, devGain };
    if (tile.building) return { ok: false, reason: 'Already has building', cost: bDef.cost, devGain };
    if (this.getCityAt(tileKey)) return { ok: false, reason: 'City tile', cost: bDef.cost, devGain };
    if (!bDef.allowedTerrains.includes(tile.terrain)) {
      return { ok: false, reason: 'Wrong terrain', cost: bDef.cost, devGain };
    }
    if (!tile.ownerCityId) return { ok: false, reason: 'Outside territory', cost: bDef.cost, devGain };
    const city = this.cities.get(tile.ownerCityId);
    if (!city || city.ownerId !== tribeId) return { ok: false, reason: 'Not your territory', cost: bDef.cost, devGain };
    if (!this.players[tribeId].techs.has(bDef.tech)) {
      return { ok: false, reason: `Requires ${TECHS[bDef.tech].name}`, cost: bDef.cost, devGain };
    }
    if (this.players[tribeId].gold < bDef.cost) return { ok: false, reason: `Need ${bDef.cost} Gold`, cost: bDef.cost, devGain };
    return { ok: true, cost: bDef.cost, devGain };
  }

  computeBuildingDevGain(tileKey: string, buildingType: BuildingType): number {
    const bDef = BUILDINGS[buildingType];
    let gain = bDef.devPoints;
    const tile = this.tiles.get(tileKey);
    if (tile && bDef.bonusAdjacent) {
      for (const nc of hexNeighbors(tile)) {
        const nt = this.tiles.get(hexKey(nc.q, nc.r));
        if (nt && nt.building === bDef.bonusAdjacent) gain += 1;
      }
    }
    return gain;
  }

  buildOnTile(tribeId: TribeId, tileKey: string, buildingType: BuildingType): boolean {
    const check = this.canBuild(tribeId, tileKey, buildingType);
    if (!check.ok) return false;
    const tile = this.tiles.get(tileKey)!;
    const city = this.cities.get(tile.ownerCityId!)!;
    this.players[tribeId].gold -= check.cost;
    tile.building = buildingType;
    tile.resource = null;
    this.addCityDev(city, check.devGain);
    this.pushEvent({
      type: 'build',
      tileKey,
      tribeId,
      message: `Built ${BUILDINGS[buildingType].name} (+${check.devGain} Dev to ${city.name})`,
    });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  buildCityWall(tribeId: TribeId, cityId: string): boolean {
    const city = this.cities.get(cityId);
    if (!city || city.ownerId !== tribeId || city.hasWall) return false;
    if (!this.players[tribeId].techs.has('city_wall')) return false;
    if (this.players[tribeId].gold < 6) return false;

    this.players[tribeId].gold -= 6;
    city.hasWall = true;
    this.addCityDev(city, 1);
    this.pushEvent({ type: 'build', tileKey: city.tileKey, tribeId, message: `Fortified ${city.name} with City Walls!` });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  canTrainUnit(tribeId: TribeId, cityId: string, unitType: UnitTypeId): { ok: boolean; reason?: string } {
    const city = this.cities.get(cityId);
    const def = UNITS[unitType];
    if (!city || city.ownerId !== tribeId) return { ok: false, reason: 'Not your city' };
    if (def.isGuardian) return { ok: false, reason: 'Summoned at City Lv 5+' };
    if (def.tribeOnly && def.tribeOnly !== tribeId) return { ok: false, reason: 'Other tribe unique' };
    if (def.tech && !this.players[tribeId].techs.has(def.tech)) {
      return { ok: false, reason: `Requires ${TECHS[def.tech].name}` };
    }
    if (this.getUnitAt(city.tileKey)) return { ok: false, reason: 'City occupied' };
    if (this.getCityPopCount(cityId) >= this.getCityPopCap(city)) {
      return { ok: false, reason: 'City pop full' };
    }
    if (this.players[tribeId].gold < def.cost) return { ok: false, reason: `Need ${def.cost} Gold` };
    return { ok: true };
  }

  trainUnit(tribeId: TribeId, cityId: string, unitType: UnitTypeId): boolean {
    const check = this.canTrainUnit(tribeId, cityId, unitType);
    if (!check.ok) return false;
    const city = this.cities.get(cityId)!;
    const def = UNITS[unitType];
    this.players[tribeId].gold -= def.cost;
    const unit = this.spawnUnit(unitType, tribeId, cityId, city.tileKey, true);
    this.pushEvent({
      type: 'train',
      tileKey: city.tileKey,
      unitId: unit.id,
      tribeId,
      message: `Trained ${def.name} in ${city.name}`,
    });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private addCityDev(city: City, amount: number): void {
    city.devPoints += amount;
    while (city.devPoints >= city.devNeeded) {
      city.devPoints -= city.devNeeded;
      city.level += 1;
      city.devNeeded = city.level + 1;
      city.pendingUpgrades.push(city.level);
      this.pushEvent({
        type: 'levelup',
        tileKey: city.tileKey,
        tribeId: city.ownerId ?? undefined,
        message: `${city.name} reached Level ${city.level}!`,
      });
    }
  }

  getNextPendingUpgrade(tribeId: TribeId): CityUpgradeChoice | null {
    for (const city of this.getPlayerCities(tribeId)) {
      if (city.pendingUpgrades.length > 0) {
        const level = city.pendingUpgrades[0];
        const tribeDef = TRIBES[tribeId];
        if (level === 2) {
          return {
            cityId: city.id,
            level,
            optionA: { id: 'gold5', label: '+5 Gold', desc: 'Instant treasury boost', icon: '🪙' },
            optionB: { id: 'sight1', label: '+1 Sight', desc: 'Reveal wide area around city', icon: '👁️' },
          };
        }
        if (level === 3) {
          return {
            cityId: city.id,
            level,
            optionA: { id: 'territory', label: '+1 Territory', desc: 'Expand city borders outward', icon: '🗺️' },
            optionB: { id: 'pop2', label: '+2 Population', desc: 'Support 2 more units in this city', icon: '👥' },
          };
        }
        if (level === 4) {
          return {
            cityId: city.id,
            level,
            optionA: { id: 'dev3', label: '+3 Dev Points', desc: 'Accelerate toward Guardian Lv 5!', icon: '⚡' },
            optionB: { id: 'income1', label: '+1 Gold/Turn', desc: 'Permanent economy boost', icon: '💰' },
          };
        }
        // Level 5+ offers BOTH Primary & Secondary Tribe Guardians!
        const g1 = UNITS[tribeDef.guardianUnit];
        const g2 = UNITS[tribeDef.secondaryGuardian];
        return {
          cityId: city.id,
          level,
          isGuardian: true,
          guardianTypeA: g1.id,
          guardianTypeB: g2.id,
          optionA: {
            id: `guardian:${g1.id}`,
            label: g1.name,
            desc: `${g1.description} (HP ${g1.stats.hp} • ATK ${g1.stats.attack} • DEF ${g1.stats.defense})`,
            icon: '👑',
          },
          optionB: {
            id: `guardian:${g2.id}`,
            label: g2.name,
            desc: `${g2.description} (HP ${g2.stats.hp} • ATK ${g2.stats.attack} • DEF ${g2.stats.defense})`,
            icon: '✨',
          },
        };
      }
    }
    return null;
  }

  applyCityUpgrade(cityId: string, optionId: string): boolean {
    const city = this.cities.get(cityId);
    if (!city || !city.ownerId || city.pendingUpgrades.length === 0) return false;
    const tribeId = city.ownerId;
    const level = city.pendingUpgrades.shift()!;

    if (optionId === 'gold5') {
      this.players[tribeId].gold += 5;
    } else if (optionId === 'sight1') {
      city.sightBonus += 1;
      this.revealAround(tribeId, city.q, city.r, 3 + city.sightBonus);
    } else if (optionId === 'territory') {
      city.borderRadius += 1;
      for (const c of hexInRange({ q: city.q, r: city.r }, city.borderRadius)) {
        const t = this.tiles.get(hexKey(c.q, c.r));
        if (t && !t.ownerCityId) t.ownerCityId = city.id;
      }
      this.revealAround(tribeId, city.q, city.r, city.borderRadius + 1);
    } else if (optionId === 'pop2') {
      city.popBonus += 2;
    } else if (optionId === 'dev3') {
      this.addCityDev(city, 3);
    } else if (optionId === 'income1') {
      city.goldBonus += 1;
    } else if (optionId.startsWith('guardian:') || level >= 5) {
      const requested = optionId.startsWith('guardian:')
        ? (optionId.slice('guardian:'.length) as UnitTypeId)
        : TRIBES[tribeId].guardianUnit;
      this.summonGuardian(city, tribeId, requested);
    }

    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private summonGuardian(city: City, tribeId: TribeId, gType: UnitTypeId): void {
    const existing = this.getUnitAt(city.tileKey);
    let spawnKey = city.tileKey;
    if (existing) {
      const freeAdj = hexNeighbors(city)
        .map((c) => this.tiles.get(hexKey(c.q, c.r)))
        .find((t) => t && t.terrain !== 'ocean' && t.terrain !== 'water' && !this.getUnitAt(t.key));
      if (freeAdj) {
        if (existing.ownerId === tribeId) {
          existing.q = freeAdj.q;
          existing.r = freeAdj.r;
          existing.tileKey = freeAdj.key;
        } else {
          spawnKey = freeAdj.key;
        }
      } else {
        const anyFree = hexInRange(city, 2)
          .map((c) => this.tiles.get(hexKey(c.q, c.r)))
          .find((t) => t && !this.getUnitAt(t.key));
        if (anyFree) spawnKey = anyFree.key;
      }
    }

    const gUnit = this.spawnUnit(gType, tribeId, city.id, spawnKey, false);
    this.pushEvent({
      type: 'guardian',
      tileKey: gUnit.tileKey,
      unitId: gUnit.id,
      unitType: gType,
      tribeId,
      message: `${TRIBES[tribeId].name} summoned ${UNITS[gType].name}!`,
    });
  }

  startTribeTurn(tribeId: TribeId): void {
    const p = this.players[tribeId];
    if (!p.alive) return;

    for (const city of this.cities.values()) {
      if (city.capturingBy === tribeId) {
        const occupier = this.getUnitAt(city.tileKey);
        if (occupier && occupier.ownerId === tribeId) {
          const prevOwner = city.ownerId;
          city.ownerId = tribeId;
          city.capturingBy = null;
          city.hasWall = false;
          city.connectedToCapital = false;
          this.tiles.get(city.tileKey)!.hasRoad = true;
          for (const c of hexInRange({ q: city.q, r: city.r }, city.borderRadius)) {
            const t = this.tiles.get(hexKey(c.q, c.r));
            if (t && (!t.ownerCityId || this.cities.get(t.ownerCityId)?.ownerId === prevOwner)) {
              t.ownerCityId = city.id;
            }
          }
          this.revealAround(tribeId, city.q, city.r, city.borderRadius + 1);
          this.pushEvent({
            type: 'capture',
            tileKey: city.tileKey,
            tribeId,
            message: `${TRIBES[tribeId].name} captured ${city.name}!`,
          });
          this.updateTradeRoutes(tribeId);
        } else {
          city.capturingBy = null;
        }
      }
    }

    p.gold += this.getIncome(tribeId);

    for (const u of this.getPlayerUnits(tribeId)) {
      u.hasMoved = false;
      u.hasAttacked = false;
      u.canRetreat = false;
      u.justTrained = false;
    }

    this.checkEliminations();
    this.recomputeScores();
  }

  advanceTurn(runAiTurnFn: (engine: GameEngine, tribeId: TribeId) => void): void {
    if (this.gameOver) return;

    this.beginBatch();
    try {
      for (const tribeId of TRIBE_LIST) {
        if (tribeId === this.humanTribe) continue;
        if (!this.players[tribeId].alive) continue;
        this.startTribeTurn(tribeId);
        if (this.gameOver) break;
        runAiTurnFn(this, tribeId);
        if (this.gameOver) break;
      }

      if (!this.gameOver) {
        this.turn += 1;
        if (this.config.mode === 'score' && this.turn > this.maxTurns) {
          this.finishByScore();
        } else {
          this.startTribeTurn(this.humanTribe);
          this.pushEvent({ type: 'turn', message: `Turn ${this.turn}` });
        }
      }

      this.recomputeScores();
      this.dirtyDuringBatch = true;
    } finally {
      this.endBatch();
    }
  }

  private checkEliminations(): void {
    if (this.gameOver) return;

    for (const tribeId of TRIBE_LIST) {
      const p = this.players[tribeId];
      if (!p.alive) continue;
      if (this.getPlayerCities(tribeId).length === 0 && this.getPlayerUnits(tribeId).length === 0) {
        p.alive = false;
      }
    }

    const aliveTribes = TRIBE_LIST.filter((t) => this.players[t].alive);
    if (aliveTribes.length === 1) {
      this.winner = aliveTribes[0];
      this.gameOver = true;
      this.pushEvent({
        type: this.winner === this.humanTribe ? 'victory' : 'defeat',
        tribeId: this.winner,
        message: `${TRIBES[this.winner].name} conquered the realm!`,
      });
      return;
    }

    const capitals = Array.from(this.cities.values()).filter((c) => c.isCapital);
    for (const tribeId of aliveTribes) {
      if (capitals.every((c) => c.ownerId === tribeId)) {
        this.winner = tribeId;
        this.gameOver = true;
        this.pushEvent({
          type: tribeId === this.humanTribe ? 'victory' : 'defeat',
          tribeId,
          message: `${TRIBES[tribeId].name} controls all 4 Capitals!`,
        });
        return;
      }
    }

    if (!this.players[this.humanTribe].alive) {
      this.gameOver = true;
      this.winner = aliveTribes[0] ?? null;
      this.pushEvent({ type: 'defeat', message: `Your tribe has fallen!` });
    }
  }

  private finishByScore(): void {
    this.recomputeScores();
    let bestTribe: TribeId = this.humanTribe;
    let bestScore = -1;
    for (const t of TRIBE_LIST) {
      if (this.players[t].score > bestScore) {
        bestScore = this.players[t].score;
        bestTribe = t;
      }
    }
    this.winner = bestTribe;
    this.gameOver = true;
    this.pushEvent({
      type: bestTribe === this.humanTribe ? 'victory' : 'defeat',
      tribeId: bestTribe,
      message: `30 Turns Complete! ${TRIBES[bestTribe].name} wins with ${bestScore} pts!`,
    });
  }

  recomputeScores(): void {
    for (const tribeId of TRIBE_LIST) {
      const p = this.players[tribeId];
      const cities = this.getPlayerCities(tribeId);
      const units = this.getPlayerUnits(tribeId);
      let score = 0;
      for (const c of cities) {
        score += 100 + c.level * 50 + (c.isCapital ? 100 : 0);
      }
      score += p.techs.size * 60;
      score += units.length * 25;
      score += p.explored.size * 3;
      p.score = score;
    }
  }
}
