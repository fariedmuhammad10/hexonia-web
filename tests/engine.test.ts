import { describe, expect, it } from 'vitest';
import { GameEngine } from '../src/game/engine';
import { hexKey, hexNeighbors } from '../src/game/hex';
import { GameConfig, TribeId } from '../src/game/types';

function makeEngine(overrides: Partial<GameConfig> = {}, seed = 4242): GameEngine {
  return new GameEngine(
    {
      playerTribe: 'frelia',
      mapSize: 'small',
      mapType: 'pangaea',
      tribeCount: 2,
      difficulty: 'normal',
      mode: 'domination',
      ...overrides,
    },
    undefined,
    false,
    seed
  );
}

describe('GameEngine critical fixes & 4X rules', () => {
  it('fixes Pop Cap bug: previous owner units do not consume captured city Pop Cap', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const enemyTribe: TribeId = engine.activeTribes.find((t) => t !== 'frelia')!;
    const enemyCap = engine.getPlayerCities(enemyTribe)[0];

    // Move enemy units out of enemyCap while keeping their homeCityId pointing to enemyCap
    const enemyUnits = engine.getPlayerUnits(enemyTribe);
    for (const eu of enemyUnits) {
      if (eu.tileKey === enemyCap.tileKey) {
        const free = Array.from(engine.tiles.values()).find(
          (t) => t.terrain === 'plain' && t.key !== enemyCap.tileKey && !engine.getUnitAt(t.key)
        )!;
        eu.q = free.q;
        eu.r = free.r;
        eu.tileKey = free.key;
      }
      eu.homeCityId = enemyCap.id;
    }

    // Place a Frelia warrior on enemyCap sieging it
    const freliaUnit = engine.spawnUnit('warrior', 'frelia', null, enemyCap.tileKey, false);
    enemyCap.capturingBy = 'frelia';

    // Capture completes on startTribeTurn
    engine.startTribeTurn('frelia');
    expect(enemyCap.ownerId).toBe('frelia');
    expect(engine.getCityPopCount(enemyCap.id)).toBe(0);
    // Remove warrior so city tile is empty and verify Frelia can train a new unit
    engine.units.delete(freliaUnit.id);
    engine.players.frelia.gold = 20;
    expect(engine.canTrainUnit('frelia', enemyCap.id, 'warrior').ok).toBe(true);
  });

  it('fixes Turtle Ship naval HP scaling without embark/disembark heal exploit', () => {
    const engine = makeEngine({ playerTribe: 'hann', tribeCount: 2 });
    engine.players.hann.techs.add('water_bomber');
    engine.players.hann.techs.add('water_mastery');

    // Create adjacent plain and water tiles cleanly
    const tLand = engine.tiles.get(hexKey(0, 0))!;
    const tWater = engine.tiles.get(hexKey(1, 0))!;
    tLand.terrain = 'plain';
    tWater.terrain = 'water';
    // Clear any units on those tiles
    for (const k of [tLand.key, tWater.key]) {
      const u = engine.getUnitAt(k);
      if (u) engine.units.delete(u.id);
    }

    const ship = engine.spawnUnit('turtle_ship', 'hann', null, tLand.key, false);
    expect(ship.maxHp).toBe(30);
    expect(ship.hp).toBe(30);

    // Take 5 damage on land -> 25/30
    ship.hp = 25;
    expect(engine.moveUnit(ship.id, tWater.key)).toBe(true);
    expect(ship.isNaval).toBe(true);
    expect(ship.maxHp).toBe(35);
    expect(ship.hp).toBe(30); // preserved 5 damage taken!

    // Next turn disembark back -> 25/30 (no free heal!)
    ship.hasMoved = false;
    ship.hasAttacked = false;
    expect(engine.moveUnit(ship.id, tLand.key)).toBe(true);
    expect(ship.isNaval).toBe(false);
    expect(ship.maxHp).toBe(30);
    expect(ship.hp).toBe(25);
  });

  it('fixes Stone Golem knockback crush preview accuracy & clears siege on push', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const enemyTribe: TribeId = engine.activeTribes.find((t) => t !== 'frelia')!;

    // Clear area around origin
    for (const k of [hexKey(0, 0), hexKey(1, 0), hexKey(2, 0)]) {
      const u = engine.getUnitAt(k);
      if (u) engine.units.delete(u.id);
      const t = engine.tiles.get(k)!;
      t.terrain = 'plain';
    }

    const golem = engine.spawnUnit('stone_golem', 'frelia', null, hexKey(0, 0), false);
    const enemy = engine.spawnUnit('warrior', enemyTribe, null, hexKey(1, 0), false);
    // Block tile behind with water -> triggers knockback crush (+6)
    engine.tiles.get(hexKey(2, 0))!.terrain = 'water';

    const preview = engine.previewCombat(golem, enemy.tileKey)!;
    expect(preview.knockbackCrush).toBe(true);
    expect(preview.knockbackCrushDamage).toBe(6);

    // Tune enemy HP so primary hit alone leaves > 0 HP, but primary + 6 crush kills!
    enemy.hp = preview.attackerDamage + 4;
    const lethalPreview = engine.previewCombat(golem, enemy.tileKey)!;
    expect(lethalPreview.willKill).toBe(true);
    expect(lethalPreview.defenderCounter).toBe(0);

    const golemHpBefore = golem.hp;
    expect(engine.attackUnit(golem.id, enemy.tileKey)).toBe(true);
    expect(engine.units.has(enemy.id)).toBe(false);
    expect(golem.hp).toBe(golemHpBefore); // no counterattack taken!
  });

  it('clears capturingBy when defender is knocked back off a sieged city', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const enemyTribe: TribeId = engine.activeTribes.find((t) => t !== 'frelia')!;
    const freliaCap = engine.getPlayerCities('frelia')[0];

    // Pick neighbor A (attacker) and opposite neighbor B (push target) around freliaCap
    const ring = hexNeighbors(freliaCap);
    const atkCoord = ring[3]; // W of cap
    const pushCoord = ring[0]; // E of cap (directly behind cap from W)
    const atkKey = hexKey(atkCoord.q, atkCoord.r);
    const pushKey = hexKey(pushCoord.q, pushCoord.r);
    if (!engine.tiles.has(atkKey) || !engine.tiles.has(pushKey)) return;

    for (const k of [atkKey, freliaCap.tileKey, pushKey]) {
      const u = engine.getUnitAt(k);
      if (u) engine.units.delete(u.id);
      engine.tiles.get(k)!.terrain = 'plain';
    }

    const golem = engine.spawnUnit('stone_golem', 'frelia', null, atkKey, false);
    const invader = engine.spawnUnit('guard', enemyTribe, null, freliaCap.tileKey, false);
    freliaCap.capturingBy = enemyTribe;

    expect(engine.attackUnit(golem.id, freliaCap.tileKey)).toBe(true);
    expect(invader.tileKey).toBe(pushKey);
    expect(freliaCap.capturingBy).toBeNull();
  });

  it('prevents Trade Route Dev farming on city recapture & requires ocean_admiral for ocean routes', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const cap = engine.getPlayerCities('frelia')[0];
    const village = Array.from(engine.cities.values()).find((c) => c.ownerId === null)!;

    village.ownerId = 'frelia';
    village.connectedToCapital = false;
    village.tradeGrantedTribes = [];

    // Ensure unbroken road network across map (clearing enemy units that could blockade)
    for (const u of Array.from(engine.units.values())) {
      if (u.ownerId !== 'frelia') engine.units.delete(u.id);
    }
    for (const tile of engine.tiles.values()) {
      tile.terrain = 'plain';
      tile.hasRoad = true;
    }

    const capDevBefore = cap.devPoints + cap.level * 10;
    engine.players.frelia.gold = 30;
    engine.researchTech('frelia', 'farm');
    expect(village.connectedToCapital).toBe(true);
    const capDevAfterFirst = cap.devPoints + cap.level * 10;
    expect(capDevAfterFirst).toBeGreaterThan(capDevBefore);

    // Simulate city lost & recaptured by Frelia -> must NOT grant +1 Dev a second time
    village.connectedToCapital = false;
    engine.researchTech('frelia', 'guard');
    const capDevAfterSecond = cap.devPoints + cap.level * 10;
    expect(capDevAfterSecond).toBe(capDevAfterFirst);

    // Verify ocean trade route requires ocean_admiral (not just water_bomber)
    const oceanEngine = makeEngine({ playerTribe: 'arthunion', tribeCount: 2 }, 8888);
    const aCap = oceanEngine.getPlayerCities('arthunion')[0];
    const aVill = Array.from(oceanEngine.cities.values()).find((c) => c.ownerId === null)!;
    aVill.ownerId = 'arthunion';
    aVill.connectedToCapital = false;
    aVill.tradeGrantedTribes = [];
    for (const tile of oceanEngine.tiles.values()) {
      oceanEngine.players.arthunion.explored.add(tile.key);
      if (tile.key !== aCap.tileKey && tile.key !== aVill.tileKey) {
        tile.terrain = 'ocean';
        tile.hasRoad = false;
      }
    }
    oceanEngine.players.arthunion.gold = 40;
    oceanEngine.researchTech('arthunion', 'water_bomber');
    expect(aVill.connectedToCapital).toBe(false);
    oceanEngine.researchTech('arthunion', 'ocean_admiral');
    expect(aVill.connectedToCapital).toBe(true);
  });

  it('never stacks Guardians on occupied tiles & enforces 1 active Guardian per city', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const cap = engine.getPlayerCities('frelia')[0];

    // Push city directly to level 5
    cap.level = 5;
    cap.pendingUpgrades = [5];
    const choice5 = engine.getNextPendingUpgrade('frelia')!;
    expect(choice5.isGuardian).toBe(true);
    expect(engine.applyCityUpgrade(cap.id, choice5.optionA.id)).toBe(true);

    // Verify no two units share the same tileKey
    const keys = Array.from(engine.units.values()).map((u) => u.tileKey);
    expect(new Set(keys).size).toBe(keys.length);

    // Reaching level 6 while Guardian is alive offers Metropolis rewards instead of duplicate Guardian
    cap.level = 6;
    cap.pendingUpgrades = [6];
    const choice6 = engine.getNextPendingUpgrade('frelia')!;
    expect(choice6.isGuardian).toBeFalsy();
  });

  it('supports Disband Unit, Destroy Building, Active Vision Stealth, Undo Move, and Serialization', () => {
    const engine = makeEngine({ playerTribe: 'frelia', tribeCount: 2 });
    const enemyTribe: TribeId = engine.activeTribes.find((t) => t !== 'frelia')!;
    const cap = engine.getPlayerCities('frelia')[0];

    // 1. Disband refunds gold
    const unit = engine.getPlayerUnits('frelia')[0];
    const goldBefore = engine.players.frelia.gold;
    expect(engine.disbandUnit('frelia', unit.id)).toBe(true);
    expect(engine.units.has(unit.id)).toBe(false);
    expect(engine.players.frelia.gold).toBeGreaterThan(goldBefore);

    // 2. Destroy Building works on own territory
    const ownTile = hexNeighbors(cap)
      .map((c) => engine.tiles.get(hexKey(c.q, c.r)))
      .find((t) => t && t.ownerCityId === cap.id)!;
    ownTile.terrain = 'plain';
    ownTile.building = 'farm';
    expect(engine.destroyBuilding('frelia', ownTile.key)).toBe(true);
    expect(ownTile.building).toBeNull();

    // 3. Assassin Stealth in forest hides from non-adjacent viewer even within vision radius
    const forestTile = Array.from(engine.tiles.values()).find(
      (t) =>
        t.key !== cap.tileKey &&
        !engine.getUnitAt(t.key) &&
        !hexNeighbors(cap).some((n) => hexKey(n.q, n.r) === t.key) &&
        engine.getVisibleTiles('frelia').has(t.key)
    );
    if (forestTile) {
      forestTile.terrain = 'forest';
      const assassin = engine.spawnUnit('assassin', enemyTribe, null, forestTile.key, false);
      // Clear any Frelia units adjacent to forestTile
      for (const n of hexNeighbors(forestTile)) {
        const u = engine.getUnitAt(hexKey(n.q, n.r));
        if (u && u.ownerId === 'frelia') engine.units.delete(u.id);
      }
      expect(engine.isUnitVisibleTo(assassin, 'frelia')).toBe(false);
    }

    // 4. Undo Move works when no new fog/enemies revealed
    for (const k of engine.tiles.keys()) engine.players.frelia.explored.add(k);
    const mover = engine.spawnUnit('warrior', 'frelia', cap.id, cap.tileKey, false);
    const dest = engine.getReachableTiles(mover).find((k) => !engine.tiles.get(k)!.hasRuins && !engine.getCityAt(k));
    if (dest) {
      expect(engine.moveUnit(mover.id, dest)).toBe(true);
      expect(engine.canUndoMove()).toBe(true);
      expect(engine.undoLastMove()).toBe(true);
      expect(mover.tileKey).toBe(cap.tileKey);
      expect(mover.hasMoved).toBe(false);
    }

    // 5. Serialization v3 round-trip preserves turnLog & activeTribes
    const serialized = engine.serialize();
    const restored = new GameEngine(serialized.config, serialized, false);
    expect(restored.activeTribes).toEqual(engine.activeTribes);
    expect(restored.turnLog).toEqual(engine.turnLog);
    expect(restored.tiles.size).toBe(engine.tiles.size);
  });
});
