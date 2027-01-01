import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { bloodKernel } from '../src/game/bloodKernel';
import { GameEngine } from '../src/game/engine';
import { hexKey, hexNeighbors } from '../src/game/hex';

describe('Blood WebAssembly kernel parity with TypeScript engine', () => {
  beforeAll(() => {
    const wasmPath = resolve(__dirname, '../public/hexonia_blood.wasm');
    const bytes = readFileSync(wasmPath);
    expect(bloodKernel.initFromBytes(new Uint8Array(bytes))).toBe(true);
  });

  it('loads freestanding wasm32 binary with zero host imports', () => {
    const wasmPath = resolve(__dirname, '../public/hexonia_blood.wasm');
    const mod = new WebAssembly.Module(readFileSync(wasmPath));
    expect(WebAssembly.Module.imports(mod)).toHaveLength(0);
    expect(bloodKernel.ready).toBe(true);
    expect(bloodKernel.versionHex).toBe('0x06000030');
    expect(bloodKernel.dist(-2, 3, 2, -1)).toBe(4);
    expect(bloodKernel.dir(0, 0, 1, 0)).toBe(0);
  });

  it('matches TypeScript previewCombat bit-for-bit (standard, terrain def, and knockback crush)', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'frelia',
        mapSize: 'small',
        mapType: 'pangaea',
        tribeCount: 2,
        difficulty: 'normal',
        mode: 'domination',
      },
      undefined,
      false,
      9001
    );
    const enemyTribe = engine.activeTribes.find((t) => t !== 'frelia')!;

    for (const k of [hexKey(0, 0), hexKey(1, 0), hexKey(2, 0)]) {
      const u = engine.getUnitAt(k);
      if (u) engine.units.delete(u.id);
    }
    engine.tiles.get(hexKey(0, 0))!.terrain = 'forest';
    engine.tiles.get(hexKey(1, 0))!.terrain = 'mountain';
    engine.tiles.get(hexKey(2, 0))!.terrain = 'water';

    const golem = engine.spawnUnit('stone_golem', 'frelia', null, hexKey(0, 0), false);
    const enemy = engine.spawnUnit('guard', enemyTribe, null, hexKey(1, 0), false);
    enemy.hp = 12;

    bloodKernel.setEnabled(true);
    const wasmPreview = engine.previewCombat(golem, enemy.tileKey)!;

    bloodKernel.setEnabled(false);
    const tsPreview = engine.previewCombat(golem, enemy.tileKey)!;

    bloodKernel.setEnabled(true);
    expect(wasmPreview).toEqual(tsPreview);
    expect(bloodKernel.calls.combat).toBeGreaterThan(0);
  });

  it('matches TypeScript getReachableTiles bit-for-bit (roads, forests, mountains, ZoC, Stealth, Water Mastery)', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'arabis',
        mapSize: 'normal',
        mapType: 'continents',
        tribeCount: 2,
        difficulty: 'normal',
        mode: 'domination',
      },
      undefined,
      false,
      31415
    );
    engine.players.arabis.techs.add('water_bomber');
    engine.players.arabis.techs.add('ocean_admiral');
    engine.players.arabis.techs.add('water_mastery');

    const cap = engine.getPlayerCities('arabis')[0];
    // Add roads around capital
    for (const nc of hexNeighbors(cap)) {
      const t = engine.tiles.get(hexKey(nc.q, nc.r));
      if (t && (t.terrain === 'plain' || t.terrain === 'forest')) t.hasRoad = true;
    }

    const knight = engine.spawnUnit('knight', 'arabis', cap.id, cap.tileKey, false);
    const assassinSpot = hexNeighbors(cap)
      .map((c) => engine.tiles.get(hexKey(c.q, c.r)))
      .find((t) => t && !engine.getUnitAt(t.key) && t.terrain !== 'ocean')!;
    const assassin = engine.spawnUnit('assassin', 'arabis', cap.id, assassinSpot.key, false);

    for (const u of [knight, assassin]) {
      bloodKernel.setEnabled(true);
      const wasmReach = engine.getReachableTiles(u).sort();

      bloodKernel.setEnabled(false);
      const tsReach = engine.getReachableTiles(u).sort();

      bloodKernel.setEnabled(true);
      expect(wasmReach).toEqual(tsReach);
    }
    expect(bloodKernel.calls.pathfinding).toBeGreaterThan(0);
  });

  it('matches Blood WASM and JavaScript tactical benchmark checksums exactly', () => {
    const res = bloodKernel.runBenchmark(20_000, 42);
    expect(res).not.toBeNull();
    expect(res!.parityOk).toBe(true);
    expect(res!.wasmChecksum).toBe(res!.jsChecksum);
  });

  it('computes enemy threat map and tactical AI move selection inside Blood WASM v5.0', () => {
    const threat = bloodKernel.computeThreatMap(
      2,
      new Int32Array([0]),
      new Int32Array([0]),
      new Int32Array([12]),
      new Int32Array([1]),
      new Int32Array([2])
    );
    expect(threat).not.toBeNull();
    expect(threat![12]).toBe(24);
    expect(threat![17]).toBe(24);
    expect(threat![22]).toBe(12);

    const pick = bloodKernel.pickAiMove(
      new Uint32Array([0, 1]),
      new Int32Array([48, 0]),
      new Int32Array([2, 0]),
      new Int32Array([0, 1]),
      new Int32Array([6, 14]),
      new Int32Array([8, 0]),
      18,
      20,
      1,
      true
    );
    expect(pick).not.toBeNull();
    expect(pick!.bestIdx).toBe(1);
    expect(pick!.scores[1]).toBeGreaterThan(pick!.scores[0]);
  });

  it('supports Pass & Play Hotseat turns and records Turn-by-Turn War Replay snapshots', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'frelia',
        mapSize: 'small',
        mapType: 'continents',
        tribeCount: 2,
        humanCount: 2,
        difficulty: 'normal',
        mode: 'domination',
      },
      undefined,
      false,
      9001
    );
    expect(engine.isHotseatMatch()).toBe(true);
    expect(engine.aliveHumanTribes.length).toBe(2);
    expect(engine.humanTribe).toBe('frelia');
    const second = engine.getNextHotseatHuman();
    expect(second).not.toBeNull();
    expect(second).not.toBe('frelia');
    engine.switchToHumanTribe(second!, true);
    expect(engine.humanTribe).toBe(second);
    expect(engine.replayHistory.length).toBeGreaterThanOrEqual(1);
  });

  it('computes v6.0 Blood WASM multi-unit coordinated focus-fire priorities', () => {
    const res = bloodKernel.computeFocusFire(
      new Int32Array([20, 24]),
      new Int32Array([20, 45]),
      new Int32Array([9, 28]),
      new Int32Array([1, 2]),
      new Int32Array([20, 65]),
      new Uint32Array([0, 3]),
      true
    );
    expect(res).not.toBeNull();
    expect(res!.bestIdx).toBe(1);
    expect(res!.priorities[1]).toBeGreaterThan(res!.priorities[0] + 200);
  });

  it('initializes all 6 playable tribes (including Katumba and Ragnar) with unique units and guardians', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'katumba',
        mapSize: 'normal',
        mapType: 'continents',
        tribeCount: 6,
        difficulty: 'normal',
        mode: 'domination',
      },
      undefined,
      false,
      6060
    );
    expect(engine.activeTribes).toHaveLength(6);
    expect(engine.activeTribes).toContain('katumba');
    expect(engine.activeTribes).toContain('ragnar');
    expect(engine.players.katumba.techs.has('meat')).toBe(true);
    expect(engine.players.ragnar.techs.has('gem')).toBe(true);
    const katCap = engine.getPlayerCities('katumba')[0];
    const ragCap = engine.getPlayerCities('ragnar')[0];
    expect(katCap).toBeDefined();
    expect(ragCap).toBeDefined();
    const quetzal = engine.spawnUnit('quetzal', 'katumba', katCap.id, katCap.tileKey, false);
    const yeti = engine.spawnUnit('frost_yeti', 'ragnar', ragCap.id, ragCap.tileKey, false);
    expect(quetzal.maxHp).toBe(38);
    expect(yeti.maxHp).toBe(48);
  });
});
