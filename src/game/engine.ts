import { bloodKernel } from './bloodKernel';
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
  ReplaySnapshot,
  SerializedGameState,
  TechId,
  Tile,
  TribeId,
  Unit,
  UnitStats,
  UnitTypeId,
} from './types';

export const SAVE_STORAGE_KEY = 'hexonia_reborn_autosave_v2';

interface MoveUndoSnapshot {
  unitId: string;
  prevQ: number;
  prevR: number;
  prevTileKey: string;
  prevHp: number;
  prevMaxHp: number;
  prevIsNaval: boolean;
  prevHasMoved: boolean;
  prevHasAttacked: boolean;
  prevCanRetreat: boolean;
  prevCapturingCityId: string | null;
  prevTurnLogLen: number;
}

export class GameEngine {
  config: GameConfig;
  activeTribes: TribeId[];
  activeHumanTribe: TribeId;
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
  replayHistory: ReplaySnapshot[] = [];
  revealAllForPreview = false;

  private autoSave = true;
  private batchDepth = 0;
  private dirtyDuringBatch = false;
  private listeners: Array<() => void> = [];
  private lastUndo: MoveUndoSnapshot | null = null;
  private seed?: number;

  constructor(config: GameConfig, savedState?: SerializedGameState, autoSave = true, seed?: number) {
    this.autoSave = autoSave;
    this.seed = seed;
    this.config = savedState
      ? {
          ...savedState.config,
          mapType: savedState.config.mapType ?? 'continents',
          tribeCount: savedState.config.tribeCount ?? 4,
          humanCount: savedState.config.humanCount ?? 1,
        }
      : {
          ...config,
          mapType: config.mapType ?? 'continents',
          tribeCount: config.tribeCount ?? 4,
          humanCount: config.humanCount ?? 1,
        };
    this.maxTurns = this.config.mode === 'score' ? 30 : 999;
    this.activeTribes = this.resolveActiveTribes(savedState?.activeTribes);
    this.activeHumanTribe = savedState?.activeHumanTribe ?? this.config.playerTribe;
    this.players = {} as Record<TribeId, PlayerState>;

    if (savedState) {
      this.hydrate(savedState);
    } else {
      this.initGame();
    }
  }

  private resolveActiveTribes(savedTribes?: TribeId[]): TribeId[] {
    if (savedTribes && savedTribes.length >= 2) return [...savedTribes];
    const count = this.config.tribeCount ?? 4;
    const picked: TribeId[] = [this.config.playerTribe];
    for (const t of TRIBE_LIST) {
      if (picked.length >= count) break;
      if (!picked.includes(t)) picked.push(t);
    }
    return picked;
  }

  static loadSavedSummary(): { tribe: TribeId; turn: number; savedAt: number; mode: string } | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as SerializedGameState;
      if ((data.version !== 2 && data.version !== 3) || data.gameOver) return null;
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
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw) as SerializedGameState;
      if (data.version !== 2 && data.version !== 3) return null;
      return new GameEngine(data.config, data);
    } catch {
      return null;
    }
  }

  serialize(): SerializedGameState {
    return {
      version: 3,
      savedAt: Date.now(),
      config: this.config,
      activeTribes: [...this.activeTribes],
      activeHumanTribe: this.activeHumanTribe,
      turn: this.turn,
      maxTurns: this.maxTurns,
      radius: this.radius,
      nextUnitId: this.nextUnitId,
      winner: this.winner,
      gameOver: this.gameOver,
      turnLog: [...this.turnLog],
      replayHistory: this.replayHistory.slice(-60),
      tiles: Array.from(this.tiles.values()),
      cities: Array.from(this.cities.values()).map((c) => ({
        ...c,
        pendingUpgrades: [...c.pendingUpgrades],
        tradeGrantedTribes: c.tradeGrantedTribes ? [...c.tradeGrantedTribes] : [],
      })),
      units: Array.from(this.units.values()).map((u) => ({ ...u })),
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
  }

  saveToStorage(): void {
    if (!this.autoSave || typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, JSON.stringify(this.serialize()));
    } catch {
      // ignore storage quota errors
    }
  }

  /** Applies an authoritative state received over Online P2P WebRTC */
  applyRemoteState(s: SerializedGameState): void {
    this.config = {
      ...s.config,
      mapType: s.config.mapType ?? 'continents',
      tribeCount: s.config.tribeCount ?? 4,
      humanCount: s.config.humanCount ?? 2,
    };
    this.activeTribes = this.resolveActiveTribes(s.activeTribes);
    this.hydrate(s);
    this.emitChange();
  }

  private hydrate(s: SerializedGameState): void {
    this.turn = s.turn;
    this.maxTurns = s.maxTurns;
    this.radius = s.radius;
    this.nextUnitId = s.nextUnitId;
    this.winner = s.winner;
    this.gameOver = s.gameOver;
    this.turnLog = s.turnLog ? [...s.turnLog] : [];
    this.replayHistory = s.replayHistory ? [...s.replayHistory] : [];
    this.activeHumanTribe = s.activeHumanTribe ?? s.config.playerTribe;
    this.lastUndo = null;
    this.tiles.clear();
    for (const t of s.tiles) this.tiles.set(t.key, { ...t });
    this.cities.clear();
    for (const c of s.cities) {
      this.cities.set(c.id, {
        ...c,
        isOriginalCapital: c.isOriginalCapital ?? c.isCapital,
        tradeGrantedTribes: c.tradeGrantedTribes
          ? [...c.tradeGrantedTribes]
          : c.connectedToCapital && c.ownerId
            ? [c.ownerId]
            : [],
        pendingUpgrades: [...c.pendingUpgrades],
      });
    }
    this.units.clear();
    for (const u of s.units) this.units.set(u.id, { ...u });
    for (const tid of TRIBE_LIST) {
      const p = s.players.find((pl) => pl.tribeId === tid);
      if (p) {
        this.players[tid] = {
          tribeId: p.tribeId,
          isHuman: p.isHuman,
          alive: p.alive,
          gold: p.gold,
          score: p.score,
          techs: new Set(p.techs),
          explored: new Set(p.explored),
        };
      } else {
        this.players[tid] = {
          tribeId: tid,
          isHuman: false,
          alive: false,
          gold: 0,
          score: 0,
          techs: new Set(),
          explored: new Set(),
        };
      }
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

  beginBatch(): void {
    this.batchDepth++;
  }

  endBatch(): void {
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
      if (this.turnLog.length > 35) this.turnLog.pop();
    }
  }

  private clearUndo(): void {
    this.lastUndo = null;
  }

  canUndoMove(): boolean {
    if (!this.lastUndo || this.gameOver) return false;
    return this.units.has(this.lastUndo.unitId);
  }

  undoLastMove(): boolean {
    if (!this.lastUndo || this.gameOver) return false;
    const snap = this.lastUndo;
    const unit = this.units.get(snap.unitId);
    if (!unit) {
      this.lastUndo = null;
      return false;
    }
    // Ensure destination isn't occupied (shouldn't be since undo clears on other actions)
    const occ = this.getUnitAt(snap.prevTileKey);
    if (occ && occ.id !== unit.id) {
      this.lastUndo = null;
      return false;
    }

    const fromKey = unit.tileKey;
    const currCity = this.getCityAt(fromKey);
    if (currCity && currCity.capturingBy === unit.ownerId) {
      currCity.capturingBy = null;
    }

    unit.q = snap.prevQ;
    unit.r = snap.prevR;
    unit.tileKey = snap.prevTileKey;
    unit.hp = snap.prevHp;
    unit.maxHp = snap.prevMaxHp;
    unit.isNaval = snap.prevIsNaval;
    unit.hasMoved = snap.prevHasMoved;
    unit.hasAttacked = snap.prevHasAttacked;
    unit.canRetreat = snap.prevCanRetreat;

    if (snap.prevCapturingCityId) {
      const prevCity = this.cities.get(snap.prevCapturingCityId);
      if (prevCity && prevCity.ownerId !== unit.ownerId) {
        prevCity.capturingBy = unit.ownerId;
      }
    }

    while (this.turnLog.length > snap.prevTurnLogLen) {
      this.turnLog.shift();
    }

    this.lastUndo = null;
    this.pushEvent({
      type: 'undo',
      unitId: unit.id,
      fromKey,
      toKey: unit.tileKey,
      tribeId: unit.ownerId,
      message: 'Undid last move',
    });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  private initGame(): void {
    this.nextUnitId = 1;
    this.lastUndo = null;
    const generated = generateMap(
      this.config.mapSize,
      this.seed,
      this.config.mapType ?? 'continents',
      this.activeTribes
    );
    this.radius = generated.radius;
    this.tiles = generated.tiles;
    this.cities = generated.cities;
    this.activeTribes = generated.activeTribes;
    this.units.clear();
    this.turn = 1;
    this.winner = null;
    this.gameOver = false;
    this.events = [];
    this.turnLog = [];
    this.replayHistory = [];
    const desiredHumans = Math.min(this.activeTribes.length, Math.max(1, this.config.humanCount ?? 1));
    const humanTribeSet = new Set<TribeId>(this.activeTribes.slice(0, desiredHumans));
    this.activeHumanTribe = this.config.playerTribe;

    for (const tribeId of TRIBE_LIST) {
      const isActive = this.activeTribes.includes(tribeId);
      const def = TRIBES[tribeId];
      const isHuman = isActive && humanTribeSet.has(tribeId);
      const diffBonus = !isHuman && this.config.difficulty === 'hard' ? 4 : 0;
      const startGold = isActive ? 5 + (def.startingExtraGold ?? 0) + diffBonus : 0;

      this.players[tribeId] = {
        tribeId,
        isHuman,
        alive: isActive,
        gold: startGold,
        score: 0,
        techs: isActive ? new Set<TechId>([def.startingTech]) : new Set<TechId>(),
        explored: new Set<string>(),
      };

      if (!isActive) continue;

      const capKey = generated.capitalKeys[tribeId]!;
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
      const tile = this.tiles.get(unit.tileKey);
      const mountainSight = tile?.terrain === 'mountain' ? 1 : 0;
      this.revealAround(unit.ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1 + mountainSight);
    }

    this.recomputeScores();
    this.recordReplaySnapshot();
    this.saveToStorage();
  }

  get humanTribe(): TribeId {
    return this.activeHumanTribe;
  }

  get humanPlayer(): PlayerState {
    return this.players[this.humanTribe];
  }

  get aliveHumanTribes(): TribeId[] {
    return this.activeTribes.filter((t) => this.players[t].isHuman && this.players[t].alive);
  }

  isHotseatMatch(): boolean {
    return this.activeTribes.filter((t) => this.players[t].isHuman).length > 1;
  }

  getNextHotseatHuman(): TribeId | null {
    const humans = this.aliveHumanTribes;
    if (humans.length <= 1) return null;
    const idx = humans.indexOf(this.activeHumanTribe);
    if (idx < 0 || idx >= humans.length - 1) return null;
    return humans[idx + 1];
  }

  switchToHumanTribe(tribeId: TribeId, startTurnNow = true): void {
    if (!this.players[tribeId]?.isHuman || !this.players[tribeId].alive) return;
    this.clearUndo();
    this.activeHumanTribe = tribeId;
    if (startTurnNow) {
      this.startTribeTurn(tribeId);
      this.pushEvent({ type: 'turn', tribeId, message: `${TRIBES[tribeId].name}'s Turn (Turn ${this.turn})` });
    }
    this.recomputeScores();
    this.emitChange();
  }

  recordReplaySnapshot(): void {
    const scores = {} as Record<TribeId, number>;
    for (const tid of TRIBE_LIST) scores[tid] = this.players[tid]?.score ?? 0;
    const snap: ReplaySnapshot = {
      turn: this.turn,
      cities: Array.from(this.cities.values()).map((c) => ({
        q: c.q,
        r: c.r,
        ownerId: c.ownerId,
        isCapital: c.isCapital,
      })),
      units: Array.from(this.units.values()).map((u) => ({
        q: u.q,
        r: u.r,
        ownerId: u.ownerId,
      })),
      scores,
    };
    const last = this.replayHistory[this.replayHistory.length - 1];
    if (last && last.turn === this.turn) {
      this.replayHistory[this.replayHistory.length - 1] = snap;
    } else {
      this.replayHistory.push(snap);
      if (this.replayHistory.length > 60) this.replayHistory.shift();
    }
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

  /** Fixed: only counts units belonging to the city's CURRENT owner (excludes Guardians) */
  getCityPopCount(cityId: string): number {
    const city = this.cities.get(cityId);
    if (!city || !city.ownerId) return 0;
    let count = 0;
    for (const u of this.units.values()) {
      if (u.homeCityId === cityId && u.ownerId === city.ownerId && !UNITS[u.type].isGuardian) count++;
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
    if (tribeId === this.humanTribe) this.clearUndo();
    const p = this.players[tribeId];
    const cost = this.getTechCost(tribeId, techId);
    p.gold -= cost;
    p.techs.add(techId);
    // Earth mastery increases ranged sight — update explored tiles!
    if (techId === 'earth_mastery') {
      for (const u of this.getPlayerUnits(tribeId)) {
        const t = this.tiles.get(u.tileKey);
        const mBonus = t?.terrain === 'mountain' ? 1 : 0;
        this.revealAround(tribeId, u.q, u.r, this.getEffectiveStats(u).sight + 1 + mBonus);
      }
    }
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

  /** 2-Layer Fog of War: computes tiles currently within active sight of tribe's cities & units */
  getVisibleTiles(tribeId: TribeId): Set<string> {
    if (this.revealAllForPreview) {
      return new Set(this.tiles.keys());
    }
    const visible = new Set<string>();
    const addRange = (q: number, r: number, rad: number) => {
      for (const c of hexInRange({ q, r }, rad)) {
        const k = hexKey(c.q, c.r);
        if (this.tiles.has(k)) visible.add(k);
      }
    };

    for (const city of this.cities.values()) {
      if (city.ownerId !== tribeId) continue;
      addRange(city.q, city.r, Math.max(2, city.borderRadius + 1 + city.sightBonus));
    }

    for (const unit of this.units.values()) {
      if (unit.ownerId !== tribeId) continue;
      const tile = this.tiles.get(unit.tileKey);
      const mountainSight = tile?.terrain === 'mountain' ? 1 : 0;
      addRange(unit.q, unit.r, this.getEffectiveStats(unit).sight + 1 + mountainSight);
    }

    return visible;
  }

  /** Checks active vision + Assassin Stealth in forests/mountains */
  isUnitVisibleTo(unit: Unit, viewerTribe: TribeId, precomputedVisible?: Set<string>): boolean {
    if (unit.ownerId === viewerTribe || this.revealAllForPreview) return true;
    const visible = precomputedVisible ?? this.getVisibleTiles(viewerTribe);
    if (!visible.has(unit.tileKey)) return false;

    // Stealth units in forest or mountain are concealed unless viewer has adjacent unit or city
    if (UNITS[unit.type].abilities.includes('stealth')) {
      const tile = this.tiles.get(unit.tileKey);
      if (tile && (tile.terrain === 'forest' || tile.terrain === 'mountain')) {
        for (const u of this.units.values()) {
          if (u.ownerId === viewerTribe && hexDist(u, unit) <= 1) return true;
        }
        for (const c of this.cities.values()) {
          if (c.ownerId === viewerTribe && hexDist(c, unit) <= 1) return true;
        }
        return false;
      }
    }
    return true;
  }

  computeUnitMaxHp(type: UnitTypeId, isNaval: boolean, veteran: boolean): number {
    const def = UNITS[type];
    const base = isNaval && def.waterStats ? def.waterStats.hp : def.stats.hp;
    return base + (veteran ? 5 : 0);
  }

  private setUnitNavalState(unit: Unit, nowNaval: boolean): void {
    if (unit.isNaval === nowNaval) return;
    const damageTaken = Math.max(0, unit.maxHp - unit.hp);
    unit.isNaval = nowNaval;
    unit.maxHp = this.computeUnitMaxHp(unit.type, nowNaval, unit.veteran);
    unit.hp = Math.max(1, Math.min(unit.maxHp, unit.maxHp - damageTaken));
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
    const maxHp = this.computeUnitMaxHp(type, isNaval, false);
    const unit: Unit = {
      id: `u_${this.nextUnitId++}`,
      type,
      ownerId,
      homeCityId,
      q: tile.q,
      r: tile.r,
      tileKey,
      hp: maxHp,
      maxHp,
      kills: 0,
      veteran: false,
      hasMoved: justTrained,
      hasAttacked: justTrained,
      canRetreat: false,
      isNaval,
      justTrained,
    };
    this.units.set(unit.id, unit);
    const mountainSight = tile.terrain === 'mountain' ? 1 : 0;
    this.revealAround(ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1 + mountainSight);
    return unit;
  }

  getEffectiveStats(unit: Unit, navalOverride?: boolean): UnitStats {
    const def = UNITS[unit.type];
    const naval = navalOverride ?? unit.isNaval;
    const base = naval && def.waterStats ? { ...def.waterStats } : { ...def.stats };
    const p = this.players[unit.ownerId];

    if (naval) {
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
    if (unit.ownerId === this.humanTribe) this.clearUndo();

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
    const p = this.players[unit.ownerId];
    const canFly = def.abilities.includes('flight');
    const isStealth = def.abilities.includes('stealth');
    const canWater = canFly || p.techs.has('water_bomber');
    const canOcean = canFly || p.techs.has('ocean_admiral');
    const hasWaterMastery = p.techs.has('water_mastery');
    const landMove = this.getEffectiveStats(unit, false).move;
    const navalMove = this.getEffectiveStats(unit, true).move;

    // Fast path: run Dijkstra pathfinding natively in Blood WebAssembly when loaded!
    if (bloodKernel.isActive()) {
      const side = this.radius * 2 + 1;
      const total = side * side;
      const board = new Uint8Array(total);
      const terrainCode = (t: Tile['terrain']): number =>
        t === 'ocean' ? 1 : t === 'water' ? 2 : t === 'plain' ? 3 : t === 'forest' ? 4 : 5;

      // Mark occupied tiles and ZoC (tiles adjacent to enemy units)
      const zocSet = new Set<string>();
      for (const other of this.units.values()) {
        if (other.ownerId !== unit.ownerId) {
          for (const nc of hexNeighbors(other)) {
            zocSet.add(hexKey(nc.q, nc.r));
          }
        }
      }

      for (const tile of this.tiles.values()) {
        const idx = (tile.q + this.radius) * side + (tile.r + this.radius);
        let b = terrainCode(tile.terrain);
        if (tile.hasRoad) b |= 8;
        if (this.getUnitAt(tile.key)) b |= 16;
        if (zocSet.has(tile.key)) b |= 32;
        board[idx] = b;
      }

      const startIdx = (unit.q + this.radius) * side + (unit.r + this.radius);
      const flags =
        (unit.isNaval ? 1 : 0) |
        (canFly ? 2 : 0) |
        (isStealth ? 4 : 0) |
        (canWater ? 8 : 0) |
        (canOcean ? 16 : 0) |
        (hasWaterMastery ? 32 : 0) |
        (unit.canRetreat ? 64 : 0);

      const reachMask = bloodKernel.dijkstraReachable(this.radius, board, startIdx, flags, landMove, navalMove);
      if (reachMask) {
        const out: string[] = [];
        for (let idx = 0; idx < total; idx++) {
          if (reachMask[idx] === 1) {
            const q = Math.floor(idx / side) - this.radius;
            const r = (idx % side) - this.radius;
            out.push(hexKey(q, r));
          }
        }
        return out;
      }
    }

    const startRemaining = unit.canRetreat ? 1 : unit.isNaval ? navalMove : landMove;

    // Best remaining movement points seen per tile
    const bestRem = new Map<string, number>();
    bestRem.set(unit.tileKey, startRemaining);
    const queue: Array<{ key: string; remaining: number; naval: boolean }> = [
      { key: unit.tileKey, remaining: startRemaining, naval: unit.isNaval },
    ];
    const resultSet = new Set<string>();

    while (queue.length > 0) {
      queue.sort((a, b) => b.remaining - a.remaining);
      const curr = queue.shift()!;
      if (curr.remaining <= 0.001) continue;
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
        const crossing = !canFly && curr.naval !== targetNaval;

        let stepCost = currTile.hasRoad && nt.hasRoad ? 0.5 : 1;
        let nextRem = curr.remaining - stepCost;

        if (!canFly) {
          if (nt.terrain === 'mountain') {
            nextRem = 0; // Entering mountain ends movement (allowed as long as curr.remaining > 0)
          } else if (nt.terrain === 'forest' && !nt.hasRoad && landMove > 1 && !targetNaval) {
            stepCost = 2;
            nextRem = curr.remaining - stepCost;
            // Allow entering adjacent forest if starting with 1 remaining move? Standard Hexonia: costs 2 (or ends move if < 2)
            if (nextRem < 0 && curr.key === unit.tileKey) {
              nextRem = 0;
            }
          }

          if (crossing) {
            if (!hasWaterMastery || unit.canRetreat) {
              nextRem = 0; // Embarking/disembarking consumes remaining turn movement
            } else if (!curr.naval && targetNaval) {
              // Embarking with Water Mastery: transition to naval movement budget minus steps already used
              const stepsUsed = Math.max(0, startRemaining - curr.remaining);
              nextRem = Math.max(0, navalMove - stepsUsed - 1);
            } else {
              // Disembarking with Water Mastery: cap remaining inland movement to landMove - 1
              nextRem = Math.min(curr.remaining - 1, Math.max(0, landMove - 1));
            }
          }
        }

        if (nextRem < -0.001) continue;

        // Zone of Control (Flight and Stealth/Assassin ignore ZoC!)
        const adjEnemy =
          !canFly &&
          !isStealth &&
          hexNeighbors(nt).some((ac) => {
            const au = this.getUnitAt(hexKey(ac.q, ac.r));
            return au && au.ownerId !== unit.ownerId;
          });

        const finalRem = adjEnemy ? 0 : Math.max(0, nextRem);
        const prevBest = bestRem.get(nk);
        if (prevBest === undefined || finalRem > prevBest + 0.001) {
          bestRem.set(nk, finalRem);
          resultSet.add(nk);
          if (finalRem > 0.001) {
            queue.push({ key: nk, remaining: finalRem, naval: targetNaval });
          }
        }
      }
    }

    return Array.from(resultSet);
  }

  getAttackableTiles(unit: Unit): string[] {
    if (unit.justTrained || unit.hasAttacked) return [];
    const def = UNITS[unit.type];
    if (unit.hasMoved && !def.abilities.includes('rush')) return [];

    const stats = this.getEffectiveStats(unit);
    const visible = this.getVisibleTiles(unit.ownerId);
    const results: string[] = [];

    for (const enemy of this.units.values()) {
      if (enemy.ownerId === unit.ownerId) continue;
      if (!this.isUnitVisibleTo(enemy, unit.ownerId, visible)) continue;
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
    const atkDefMult = this.getTerrainDefenseMultiplier(attacker.tileKey, attacker.ownerId);
    const dist = hexDist(attacker, defender);

    let knockbackTo: string | null = null;
    let knockbackCrush = false;
    let potentialCrush = 0;

    if (atkDef.abilities.includes('knockback') && dist === 1) {
      const behind = getTileBehind(attacker, defender);
      if (behind) {
        const bk = hexKey(behind.q, behind.r);
        const bt = this.tiles.get(bk);
        const blocked = !bt || bt.terrain === 'ocean' || bt.terrain === 'water' || Boolean(this.getUnitAt(bk));
        if (blocked) {
          knockbackCrush = true;
          potentialCrush = 6;
        } else {
          knockbackTo = bk;
        }
      } else {
        knockbackCrush = true;
        potentialCrush = 6;
      }
    }

    let attackerDamage: number;
    let defenderCounter: number;
    let willKill: boolean;
    let willDie: boolean;
    let knockbackCrushDamage: number;

    const wasmCombat = bloodKernel.combatCalc(
      atkStats.attack,
      atkStats.defense,
      attacker.hp,
      attacker.maxHp,
      Math.round(atkDefMult * 100),
      defStats.defense,
      defStats.counter,
      defender.hp,
      defender.maxHp,
      Math.round(defMult * 100),
      dist <= defStats.range,
      potentialCrush
    );

    if (wasmCombat) {
      attackerDamage = wasmCombat.attackerDamage;
      defenderCounter = wasmCombat.defenderCounter;
      willKill = wasmCombat.willKill;
      willDie = wasmCombat.willDie;
      knockbackCrushDamage = wasmCombat.knockbackCrushDamage;
      if (defender.hp - attackerDamage <= 0) {
        knockbackTo = null;
        knockbackCrush = false;
      }
    } else {
      const atkHpFactor = 0.45 + 0.55 * (attacker.hp / attacker.maxHp);
      const defHpFactor = 0.45 + 0.55 * (defender.hp / defender.maxHp);

      const atkForce = atkStats.attack * atkHpFactor;
      const defForce = defStats.defense * defMult * defHpFactor;
      attackerDamage = Math.max(2, Math.round(atkForce * 1.45 * (atkForce / (atkForce + defForce * 0.85))));

      const primaryRemaining = defender.hp - attackerDamage;
      if (primaryRemaining <= 0) {
        knockbackTo = null;
        knockbackCrush = false;
        knockbackCrushDamage = 0;
      } else {
        knockbackCrushDamage = potentialCrush;
      }

      const remainingDefHp = primaryRemaining - knockbackCrushDamage;
      willKill = remainingDefHp <= 0;

      defenderCounter = 0;
      if (!willKill && dist <= defStats.range) {
        const counterHpFactor = 0.45 + 0.55 * (remainingDefHp / defender.maxHp);
        const ctrForce = defStats.counter * counterHpFactor;
        const atkDefForce = atkStats.defense * atkDefMult * atkHpFactor;
        defenderCounter = Math.max(1, Math.round(ctrForce * 1.3 * (ctrForce / (ctrForce + atkDefForce * 0.9))));
      }

      willDie = attacker.hp - defenderCounter <= 0;
    }

    const splashTargets: string[] = [];
    const pierceTargets: string[] = [];
    const hellfireTargets: string[] = [];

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
      knockbackCrushDamage,
    };
  }

  moveUnit(unitId: string, toKey: string): boolean {
    const unit = this.units.get(unitId);
    if (!unit) return false;
    if (!this.getReachableTiles(unit).includes(toKey)) return false;

    const fromKey = unit.tileKey;
    const toTile = this.tiles.get(toKey)!;
    const def = UNITS[unit.type];
    const wasNaval = unit.isNaval;
    const nowNaval = (toTile.terrain === 'water' || toTile.terrain === 'ocean') && !def.abilities.includes('flight');

    // Track whether human move reveals new information (for fair Undo)
    const isHuman = unit.ownerId === this.humanTribe;
    const prevExploredSize = isHuman ? this.humanPlayer.explored.size : 0;
    const prevVisibleEnemies = isHuman
      ? new Set(
          Array.from(this.units.values())
            .filter((u) => u.ownerId !== this.humanTribe && this.isUnitVisibleTo(u, this.humanTribe))
            .map((u) => u.id)
        )
      : null;

    const fromCity = this.getCityAt(fromKey);
    const undoCandidate: MoveUndoSnapshot | null = isHuman
      ? {
          unitId: unit.id,
          prevQ: unit.q,
          prevR: unit.r,
          prevTileKey: unit.tileKey,
          prevHp: unit.hp,
          prevMaxHp: unit.maxHp,
          prevIsNaval: unit.isNaval,
          prevHasMoved: unit.hasMoved,
          prevHasAttacked: unit.hasAttacked,
          prevCanRetreat: unit.canRetreat,
          prevCapturingCityId: fromCity && fromCity.capturingBy === unit.ownerId ? fromCity.id : null,
          prevTurnLogLen: this.turnLog.length,
        }
      : null;

    if (fromCity && fromCity.capturingBy === unit.ownerId) {
      fromCity.capturingBy = null;
    }

    unit.q = toTile.q;
    unit.r = toTile.r;
    unit.tileKey = toKey;
    this.setUnitNavalState(unit, nowNaval);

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

    const mountainSight = toTile.terrain === 'mountain' ? 1 : 0;
    this.revealAround(unit.ownerId, unit.q, unit.r, this.getEffectiveStats(unit).sight + 1 + mountainSight);
    this.pushEvent({ type: 'move', unitId: unit.id, fromKey, toKey, tribeId: unit.ownerId });

    let triggeredIrreversible = false;
    if (toTile.hasRuins) {
      this.claimRuins(unit, toTile);
      triggeredIrreversible = true;
    }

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

    if (isHuman) {
      const revealedNewTiles = this.humanPlayer.explored.size > prevExploredSize;
      let revealedNewEnemy = false;
      if (prevVisibleEnemies) {
        const nowVis = this.getVisibleTiles(this.humanTribe);
        for (const u of this.units.values()) {
          if (u.ownerId !== this.humanTribe && !prevVisibleEnemies.has(u.id) && this.isUnitVisibleTo(u, this.humanTribe, nowVis)) {
            revealedNewEnemy = true;
            break;
          }
        }
      }
      this.lastUndo = !triggeredIrreversible && !revealedNewTiles && !revealedNewEnemy ? undoCandidate : null;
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
        this.updateTradeRoutes(unit.ownerId);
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
    if (attacker.ownerId === this.humanTribe) this.clearUndo();

    const atkDef = UNITS[attacker.type];
    const dist = hexDist(attacker, defender);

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
        if (preview.knockbackTo && !this.getUnitAt(preview.knockbackTo)) {
          const oldCity = this.getCityAt(defender.tileKey);
          if (oldCity && oldCity.capturingBy === defender.ownerId) {
            oldCity.capturingBy = null;
          }
          const kt = this.tiles.get(preview.knockbackTo)!;
          defender.q = kt.q;
          defender.r = kt.r;
          defender.tileKey = kt.key;
          const defCanFly = UNITS[defender.type].abilities.includes('flight');
          const defNowNaval = (kt.terrain === 'water' || kt.terrain === 'ocean') && !defCanFly;
          this.setUnitNavalState(defender, defNowNaval);
          this.revealAround(
            defender.ownerId,
            defender.q,
            defender.r,
            this.getEffectiveStats(defender).sight + 1 + (kt.terrain === 'mountain' ? 1 : 0)
          );
          this.pushEvent({
            type: 'move',
            unitId: defender.id,
            fromKey: targetKey,
            toKey: kt.key,
            tribeId: defender.ownerId,
          });
          if (kt.hasRuins) this.claimRuins(defender, kt);
          const pushedCity = this.getCityAt(kt.key);
          if (pushedCity && pushedCity.ownerId !== defender.ownerId) {
            pushedCity.capturingBy = defender.ownerId;
          }
        } else if (preview.knockbackCrush && preview.knockbackCrushDamage > 0) {
          defender.hp -= preview.knockbackCrushDamage;
          this.pushEvent({
            type: 'attack',
            fromKey: attacker.tileKey,
            toKey: targetKey,
            damage: preview.knockbackCrushDamage,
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
          const nowNaval = (tt.terrain === 'water' || tt.terrain === 'ocean') && !canFly;
          this.setUnitNavalState(attacker, nowNaval);
          const mBonus = tt.terrain === 'mountain' ? 1 : 0;
          this.revealAround(attacker.ownerId, attacker.q, attacker.r, this.getEffectiveStats(attacker).sight + 1 + mBonus);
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
        killer.maxHp = this.computeUnitMaxHp(killer.type, killer.isNaval, true);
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
    if (unit.ownerId === this.humanTribe) this.clearUndo();

    const tile = this.tiles.get(unit.tileKey);
    const inFriendly = tile?.ownerCityId
      ? this.cities.get(tile.ownerCityId)?.ownerId === unit.ownerId
      : false;
    let healAmt = inFriendly ? 6 : 4;
    if (
      (unit.type === 'spearman' || unit.type === 'swordsman' || unit.type === 'jaguar_warrior' || unit.type === 'berserker') &&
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

  canDisbandUnit(tribeId: TribeId, unitId: string): { ok: boolean; refund: number; reason?: string } {
    const unit = this.units.get(unitId);
    if (!unit || unit.ownerId !== tribeId) return { ok: false, refund: 0, reason: 'Not your unit' };
    const def = UNITS[unit.type];
    if (def.isGuardian) return { ok: false, refund: 0, reason: 'Cannot disband Guardian' };
    const refund = Math.max(1, Math.floor(def.cost * 0.5));
    return { ok: true, refund };
  }

  disbandUnit(tribeId: TribeId, unitId: string): boolean {
    const check = this.canDisbandUnit(tribeId, unitId);
    if (!check.ok) return false;
    if (tribeId === this.humanTribe) this.clearUndo();
    const unit = this.units.get(unitId)!;
    const city = this.getCityAt(unit.tileKey);
    if (city && city.capturingBy === unit.ownerId) city.capturingBy = null;
    this.units.delete(unitId);
    this.players[tribeId].gold += check.refund;
    this.pushEvent({
      type: 'disband',
      tileKey: unit.tileKey,
      unitId: unit.id,
      tribeId,
      message: `Disbanded ${UNITS[unit.type].name} (+${check.refund} Gold)`,
    });
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  canDestroyBuilding(tribeId: TribeId, tileKey: string): { ok: boolean; reason?: string } {
    const tile = this.tiles.get(tileKey);
    if (!tile || !tile.building) return { ok: false, reason: 'No building' };
    const ownerCity = tile.ownerCityId ? this.cities.get(tile.ownerCityId) : null;
    if (!ownerCity || ownerCity.ownerId !== tribeId) return { ok: false, reason: 'Not your territory' };
    return { ok: true };
  }

  destroyBuilding(tribeId: TribeId, tileKey: string): boolean {
    if (!this.canDestroyBuilding(tribeId, tileKey).ok) return false;
    if (tribeId === this.humanTribe) this.clearUndo();
    const tile = this.tiles.get(tileKey)!;
    const oldName = BUILDINGS[tile.building!].name;
    tile.building = null;
    this.pushEvent({
      type: 'demolish',
      tileKey,
      tribeId,
      message: `Cleared ${oldName}`,
    });
    this.recomputeScores();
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
    if (tribeId === this.humanTribe) this.clearUndo();
    const tile = this.tiles.get(tileKey)!;
    this.players[tribeId].gold -= check.cost;
    tile.hasRoad = true;
    this.pushEvent({ type: 'road', tileKey, tribeId, message: 'Built Road (2x move speed & trade links)' });
    this.updateTradeRoutes(tribeId);
    this.recomputeScores();
    this.emitChange();
    return true;
  }

  /** Fixed: shallow water requires water_bomber, deep ocean requires ocean_admiral, explored & unblocked, no recapture Dev farming */
  private updateTradeRoutes(tribeId: TribeId): void {
    const myCities = this.getPlayerCities(tribeId);
    const capital = myCities.find((c) => c.isCapital);
    if (!capital) return;

    const p = this.players[tribeId];
    const canWater = p.techs.has('water_bomber');
    const canOcean = p.techs.has('ocean_admiral');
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

        const occupier = this.getUnitAt(nk);
        const blockedByEnemy = occupier !== undefined && occupier.ownerId !== tribeId;
        if (blockedByEnemy) continue;

        const isMyCity = this.getCityAt(nk)?.ownerId === tribeId;
        const seaPassable =
          p.explored.has(nk) &&
          ((nt.terrain === 'water' && canWater) || (nt.terrain === 'ocean' && canOcean));
        const traversable = nt.hasRoad || isMyCity || seaPassable;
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
      const isNowConnected = visited.has(c.tileKey);
      c.connectedToCapital = isNowConnected;
      if (isNowConnected) {
        if (!c.tradeGrantedTribes) c.tradeGrantedTribes = [];
        if (!c.tradeGrantedTribes.includes(tribeId)) {
          c.tradeGrantedTribes.push(tribeId);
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
    if (tribeId === this.humanTribe) this.clearUndo();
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

  canBuild(
    tribeId: TribeId,
    tileKey: string,
    buildingType: BuildingType
  ): { ok: boolean; reason?: string; cost: number; devGain: number } {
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
    if (tribeId === this.humanTribe) this.clearUndo();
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

  canBuildCityWall(tribeId: TribeId, cityId: string): boolean {
    const city = this.cities.get(cityId);
    if (!city || city.ownerId !== tribeId || city.hasWall) return false;
    if (!this.players[tribeId].techs.has('city_wall')) return false;
    return this.players[tribeId].gold >= 6;
  }

  buildCityWall(tribeId: TribeId, cityId: string): boolean {
    if (!this.canBuildCityWall(tribeId, cityId)) return false;
    if (tribeId === this.humanTribe) this.clearUndo();
    const city = this.cities.get(cityId)!;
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
    if (tribeId === this.humanTribe) this.clearUndo();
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

  hasActiveGuardianFromCity(cityId: string, tribeId: TribeId): boolean {
    for (const u of this.units.values()) {
      if (u.ownerId === tribeId && u.homeCityId === cityId && UNITS[u.type].isGuardian) {
        return true;
      }
    }
    return false;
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

        // Level 5+: Summon Guardian if this city has no living Guardian; otherwise offer grand metropolis rewards!
        if (this.hasActiveGuardianFromCity(city.id, tribeId)) {
          return {
            cityId: city.id,
            level,
            optionA: {
              id: 'grand_treasury',
              label: '+2 Gold/Turn',
              desc: 'Metropolis prosperity (Guardian already active from this city)',
              icon: '💰',
            },
            optionB: {
              id: 'grand_levy',
              label: '+10 Gold & +3 Pop',
              desc: 'War chest + support 3 more units in this city',
              icon: '⚔️',
            },
          };
        }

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
    if (tribeId === this.humanTribe) this.clearUndo();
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
    } else if (optionId === 'grand_treasury') {
      city.goldBonus += 2;
    } else if (optionId === 'grand_levy') {
      this.players[tribeId].gold += 10;
      city.popBonus += 3;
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

  /** Fixed: NEVER stacks two units onto the same hex */
  private summonGuardian(city: City, tribeId: TribeId, gType: UnitTypeId): void {
    const gCanFly = UNITS[gType].abilities.includes('flight');
    const p = this.players[tribeId];
    const canTileHost = (t: Tile, canFlyUnit: boolean) => {
      if (this.getUnitAt(t.key)) return false;
      if (t.terrain === 'ocean') return canFlyUnit || p.techs.has('ocean_admiral');
      if (t.terrain === 'water') return canFlyUnit || p.techs.has('water_bomber');
      return true;
    };

    const findFreeTileNear = (canFlyUnit: boolean): Tile | undefined => {
      for (const rad of [1, 2, 3]) {
        const candidates = hexInRange(city, rad)
          .map((c) => this.tiles.get(hexKey(c.q, c.r)))
          .filter((t): t is Tile => Boolean(t && t.key !== city.tileKey && canTileHost(t, canFlyUnit)));
        // Prefer land tiles first
        const land = candidates.find((t) => t.terrain !== 'water' && t.terrain !== 'ocean');
        if (land) return land;
        if (candidates[0]) return candidates[0];
      }
      return undefined;
    };

    const existing = this.getUnitAt(city.tileKey);
    let spawnKey: string | null = city.tileKey;

    if (existing) {
      if (existing.ownerId === tribeId) {
        const existingCanFly = UNITS[existing.type].abilities.includes('flight');
        const relocTile = findFreeTileNear(existingCanFly);
        if (relocTile) {
          existing.q = relocTile.q;
          existing.r = relocTile.r;
          existing.tileKey = relocTile.key;
          const nowNaval = (relocTile.terrain === 'water' || relocTile.terrain === 'ocean') && !existingCanFly;
          this.setUnitNavalState(existing, nowNaval);
          spawnKey = city.tileKey;
        } else {
          const fallback = findFreeTileNear(gCanFly);
          spawnKey = fallback ? fallback.key : null;
        }
      } else {
        const fallback = findFreeTileNear(gCanFly);
        spawnKey = fallback ? fallback.key : null;
      }
    }

    if (!spawnKey || this.getUnitAt(spawnKey)) {
      // Board completely packed around city: grant compensation instead of corrupting board
      p.gold += 15;
      this.pushEvent({
        type: 'levelup',
        tileKey: city.tileKey,
        tribeId,
        message: `No space near ${city.name} for Guardian — received +15 Gold instead!`,
      });
      return;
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
          const wasPrevCapital = city.isCapital;
          city.ownerId = tribeId;
          city.capturingBy = null;
          city.hasWall = false;
          city.connectedToCapital = false;
          city.pendingUpgrades = [];

          // Detach previous owner's units from this city so they don't eat new owner's Pop Cap
          for (const u of this.units.values()) {
            if (u.homeCityId === city.id && u.ownerId !== tribeId) {
              u.homeCityId = null;
            }
          }

          // If capturing tribe had lost its capital earlier, or prevOwner lost its capital, update acting capital
          if (wasPrevCapital && prevOwner) {
            city.isCapital = false;
            const prevRemaining = this.getPlayerCities(prevOwner).sort((a, b) => b.level - a.level);
            if (prevRemaining.length > 0 && !prevRemaining.some((c) => c.isCapital)) {
              prevRemaining[0].isCapital = true;
              prevRemaining[0].connectedToCapital = true;
              this.updateTradeRoutes(prevOwner);
            }
          }
          if (!this.getPlayerCities(tribeId).some((c) => c.isCapital)) {
            city.isCapital = true;
            city.connectedToCapital = true;
          }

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

  /** Starts the next human turn after AI tribes have finished (used by both sync & animated turns) */
  finishAiPhaseAndStartHumanTurn(): void {
    this.clearUndo();
    if (!this.gameOver) {
      this.turn += 1;
      const firstHuman = this.aliveHumanTribes[0];
      if (firstHuman) this.activeHumanTribe = firstHuman;
      if (this.config.mode === 'score' && this.turn > this.maxTurns) {
        this.finishByScore();
      } else {
        this.startTribeTurn(this.humanTribe);
        this.pushEvent({ type: 'turn', message: `Turn ${this.turn}` });
      }
    }
    this.recomputeScores();
    this.recordReplaySnapshot();
    this.emitChange();
  }

  advanceTurn(runAiTurnFn: (engine: GameEngine, tribeId: TribeId) => void): void {
    if (this.gameOver) return;
    this.clearUndo();

    this.beginBatch();
    try {
      for (const tribeId of this.activeTribes) {
        if (this.players[tribeId].isHuman) continue;
        if (!this.players[tribeId].alive) continue;
        this.startTribeTurn(tribeId);
        if (this.gameOver) break;
        runAiTurnFn(this, tribeId);
        if (this.gameOver) break;
      }

      if (!this.gameOver) {
        this.turn += 1;
        const firstHuman = this.aliveHumanTribes[0];
        if (firstHuman) this.activeHumanTribe = firstHuman;
        if (this.config.mode === 'score' && this.turn > this.maxTurns) {
          this.finishByScore();
        } else {
          this.startTribeTurn(this.humanTribe);
          this.pushEvent({ type: 'turn', message: `Turn ${this.turn}` });
        }
      }

      this.recomputeScores();
      this.recordReplaySnapshot();
      this.dirtyDuringBatch = true;
    } finally {
      this.endBatch();
    }
  }

  private checkEliminations(): void {
    if (this.gameOver) return;

    for (const tribeId of this.activeTribes) {
      const p = this.players[tribeId];
      if (!p.alive) continue;
      if (this.getPlayerCities(tribeId).length === 0 && this.getPlayerUnits(tribeId).length === 0) {
        p.alive = false;
      }
    }

    const aliveTribes = this.activeTribes.filter((t) => this.players[t].alive);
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

    const origCapitals = Array.from(this.cities.values()).filter((c) => c.isOriginalCapital ?? c.isCapital);
    if (origCapitals.length >= 2) {
      for (const tribeId of aliveTribes) {
        if (origCapitals.every((c) => c.ownerId === tribeId)) {
          this.winner = tribeId;
          this.gameOver = true;
          this.pushEvent({
            type: tribeId === this.humanTribe ? 'victory' : 'defeat',
            tribeId,
            message: `${TRIBES[tribeId].name} controls all ${origCapitals.length} Capitals!`,
          });
          return;
        }
      }
    }

    if (this.aliveHumanTribes.length === 0) {
      this.gameOver = true;
      this.winner = aliveTribes[0] ?? null;
      this.recordReplaySnapshot();
      this.pushEvent({ type: 'defeat', message: `Your tribe has fallen!` });
    }
  }

  private finishByScore(): void {
    this.recomputeScores();
    let bestTribe: TribeId = this.humanTribe;
    let bestScore = -1;
    for (const t of this.activeTribes) {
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
    for (const tribeId of this.activeTribes) {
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
