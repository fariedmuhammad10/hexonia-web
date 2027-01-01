import { describe, expect, it } from 'vitest';
import { runAiTurn } from '../src/game/ai';
import { GameEngine } from '../src/game/engine';

describe('AI simulation stability & tactical features', () => {
  it('runs 12 full turns on Hard Continents without crashing or overlapping units', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'frelia',
        mapSize: 'small',
        mapType: 'continents',
        tribeCount: 4,
        difficulty: 'hard',
        mode: 'domination',
      },
      undefined,
      false,
      2027
    );

    for (let i = 0; i < 12 && !engine.gameOver; i++) {
      // Also run AI for human tribe to simulate full 4-way battle
      runAiTurn(engine, engine.humanTribe);
      engine.advanceTurn(runAiTurn);

      // Invariant: NO two units ever share the same hex!
      const occupied = new Set<string>();
      for (const u of engine.units.values()) {
        expect(occupied.has(u.tileKey)).toBe(false);
        occupied.add(u.tileKey);
        expect(u.hp).toBeGreaterThan(0);
        expect(u.hp).toBeLessThanOrEqual(u.maxHp);
      }
    }

    expect(engine.turn).toBeGreaterThan(1);
  });

  it('AI builds walls and roads when unlocked and funded', () => {
    const engine = new GameEngine(
      {
        playerTribe: 'frelia',
        mapSize: 'small',
        mapType: 'pangaea',
        tribeCount: 2,
        difficulty: 'hard',
        mode: 'domination',
      },
      undefined,
      false,
      5151
    );
    const aiTribe = engine.activeTribes.find((t) => t !== 'frelia')!;
    const aiCap = engine.getPlayerCities(aiTribe)[0];
    engine.players[aiTribe].techs.add('city_wall');
    engine.players[aiTribe].gold = 30;

    runAiTurn(engine, aiTribe);
    expect(aiCap.hasWall).toBe(true);
  });
});
