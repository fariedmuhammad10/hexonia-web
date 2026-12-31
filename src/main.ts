import { runAiTurn } from './game/ai';
import { UNITS } from './game/data';
import { GameEngine } from './game/engine';
import { sound } from './game/sound';
import { BuildingType, GameConfig, GameEvent, TechId, UnitTypeId } from './game/types';
import { Scene3D } from './render/scene3d';
import { HudController } from './ui/hud';
import { Minimap } from './ui/minimap';

let engine: GameEngine | null = null;
let scene3d: Scene3D | null = null;
let selectedTileKey: string | null = null;
let selectedUnitId: string | null = null;
let selectionLayer: 'unit' | 'board' = 'unit';
let cycleIndex = 0;

const viewport = document.getElementById('viewport')!;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const minimap = new Minimap(minimapCanvas, (wx, wz) => {
  scene3d?.focusOnWorld(wx, wz);
});

const hud = new HudController({
  onStartGame(config: GameConfig) {
    attachEngine(new GameEngine(config), `Lead ${config.playerTribe.toUpperCase()} to glory!`);
  },
  onContinueSave() {
    const restored = GameEngine.loadFromStorage();
    if (restored) {
      attachEngine(restored, `Resumed Turn ${restored.turn}!`);
    }
  },
  onEndTurn() {
    if (!engine || engine.gameOver) return;
    sound.turn();
    clearSelection();
    engine.advanceTurn(runAiTurn);
  },
  onCycleReadyUnit() {
    if (!engine || !scene3d) return;
    const ready = engine.getPlayerUnits(engine.humanTribe).filter((u) => engine!.canUnitAct(u));
    if (ready.length === 0) {
      hud.showToast('All units have finished acting this turn!');
      return;
    }
    const target = ready[cycleIndex % ready.length];
    cycleIndex++;
    selectTile(target.tileKey);
    scene3d.focusOnTile(target.tileKey);
  },
  onRotateCamera(delta: number) {
    scene3d?.rotateCamera(delta);
  },
  onHarvest(tileKey: string) {
    if (!engine) return;
    if (engine.harvestTile(engine.humanTribe, tileKey)) sound.coin();
  },
  onBuild(tileKey: string, bType: BuildingType) {
    if (!engine) return;
    if (engine.buildOnTile(engine.humanTribe, tileKey, bType)) sound.build();
  },
  onBuildRoad(tileKey: string) {
    if (!engine) return;
    if (engine.buildRoad(engine.humanTribe, tileKey)) sound.build();
  },
  onBuildWall(cityId: string) {
    if (!engine) return;
    if (engine.buildCityWall(engine.humanTribe, cityId)) sound.build();
  },
  onTrain(cityId: string, unitType: UnitTypeId) {
    if (!engine) return;
    if (engine.trainUnit(engine.humanTribe, cityId, unitType)) sound.build();
  },
  onHealUnit(unitId: string) {
    if (!engine) return;
    if (engine.healUnit(unitId)) {
      sound.coin();
      clearSelection();
    }
  },
  onCastHealAura(unitId: string) {
    if (!engine) return;
    if (engine.castHealAura(unitId)) {
      sound.levelUp();
      clearSelection();
    }
  },
  onResearch(techId: TechId) {
    if (!engine) return;
    if (engine.researchTech(engine.humanTribe, techId)) sound.levelUp();
  },
  onApplyUpgrade(cityId: string, optionId: string) {
    if (!engine) return;
    const isGuardian = optionId.startsWith('guardian:');
    if (engine.applyCityUpgrade(cityId, optionId)) {
      if (isGuardian) sound.guardian();
      else sound.levelUp();
    }
  },
  onSelectLayer(layer: 'unit' | 'board') {
    if (!engine || !selectedTileKey) return;
    selectionLayer = layer;
    if (layer === 'unit') {
      const unit = engine.getUnitAt(selectedTileKey);
      selectedUnitId = unit && unit.ownerId === engine.humanTribe ? unit.id : null;
    } else {
      selectedUnitId = null;
    }
    syncSelectionHighlights();
  },
});

function attachEngine(newEngine: GameEngine, welcomeToast: string): void {
  engine = newEngine;
  sound.setMusicTheme(engine.humanTribe);
  selectedTileKey = null;
  selectedUnitId = null;
  cycleIndex = 0;

  if (!scene3d) {
    scene3d = new Scene3D(viewport, engine, handleTileClick, handleTileHover, (x, z) => minimap.setCameraPos(x, z));
  } else {
    scene3d.setEngine(engine);
  }

  minimap.setEngine(engine);
  const cam = scene3d.getCameraTarget();
  minimap.setCameraPos(cam.x, cam.z);

  engine.onChange(() => {
    if (!engine || !scene3d) return;
    const events = engine.consumeEvents();
    scene3d.rebuildAll();
    scene3d.handleEvents(events);
    minimap.render();
    processSoundAndToasts(events);
    syncSelectionHighlights();
    hud.refresh();
  });

  hud.bindEngine(engine);
  hud.showToast(welcomeToast);
}

function processSoundAndToasts(events: GameEvent[]): void {
  if (!engine) return;
  for (const ev of events) {
    if (ev.type === 'victory') sound.victory();
    else if (ev.type === 'guardian') sound.guardian();
    else if (ev.type === 'levelup' && ev.tribeId === engine.humanTribe) sound.levelUp();

    if (
      ev.message &&
      (ev.tribeId === engine.humanTribe ||
        ev.type === 'capture' ||
        ev.type === 'guardian' ||
        ev.type === 'victory' ||
        ev.type === 'defeat')
    ) {
      hud.showToast(ev.message);
    }
  }
}

function clearSelection(): void {
  selectedTileKey = null;
  selectedUnitId = null;
  selectionLayer = 'unit';
  scene3d?.setSelection(null, [], []);
  hud.setSelectedTile(null, 'board');
  hud.showCombatTooltip(null, '', 0, 0);
}

function syncSelectionHighlights(): void {
  if (!engine || !scene3d) return;
  if (selectedUnitId && !engine.units.has(selectedUnitId)) {
    selectedUnitId = null;
    selectionLayer = 'board';
  }

  let reachable: string[] = [];
  let attackable: string[] = [];

  if (selectedUnitId && selectionLayer === 'unit') {
    const unit = engine.units.get(selectedUnitId);
    if (unit && unit.ownerId === engine.humanTribe) {
      selectedTileKey = unit.tileKey;
      reachable = engine.getReachableTiles(unit);
      attackable = engine.getAttackableTiles(unit);
    }
  }

  scene3d.setSelection(selectedTileKey, reachable, attackable);
  hud.setSelectedTile(selectedTileKey, selectionLayer);
}

function selectTile(tileKey: string, allowToggle = false): void {
  if (!engine) return;
  const unit = engine.getUnitAt(tileKey);

  // Authentic Hexonia behavior: tapping the SAME hex a 2nd time toggles between Unit <-> City/Board underneath!
  if (allowToggle && selectedTileKey === tileKey && unit) {
    if (selectionLayer === 'unit') {
      selectionLayer = 'board';
      selectedUnitId = null;
    } else {
      selectionLayer = 'unit';
      selectedUnitId = unit.ownerId === engine.humanTribe ? unit.id : null;
    }
    syncSelectionHighlights();
    return;
  }

  selectedTileKey = tileKey;
  if (unit) {
    selectionLayer = 'unit';
    selectedUnitId = unit.ownerId === engine.humanTribe ? unit.id : null;
  } else {
    selectionLayer = 'board';
    selectedUnitId = null;
  }
  syncSelectionHighlights();
}

function handleTileClick(tileKey: string): void {
  if (!engine || hud.isModalOpen()) return;

  if (selectedUnitId && selectionLayer === 'unit') {
    const activeUnit = engine.units.get(selectedUnitId);
    if (activeUnit && activeUnit.ownerId === engine.humanTribe) {
      if (engine.getAttackableTiles(activeUnit).includes(tileKey)) {
        sound.attack();
        engine.attackUnit(activeUnit.id, tileKey);
        hud.showCombatTooltip(null, '', 0, 0);
        return;
      }
      if (engine.getReachableTiles(activeUnit).includes(tileKey)) {
        sound.move();
        engine.moveUnit(activeUnit.id, tileKey);
        return;
      }
    }
  }

  sound.click();
  selectTile(tileKey, true);
}

function handleTileHover(tileKey: string | null, clientX: number, clientY: number): void {
  if (!engine || !tileKey || !selectedUnitId || hud.isModalOpen()) {
    hud.showCombatTooltip(null, '', 0, 0);
    return;
  }
  const activeUnit = engine.units.get(selectedUnitId);
  if (!activeUnit || activeUnit.ownerId !== engine.humanTribe) {
    hud.showCombatTooltip(null, '', 0, 0);
    return;
  }
  if (!engine.getAttackableTiles(activeUnit).includes(tileKey)) {
    hud.showCombatTooltip(null, '', 0, 0);
    return;
  }
  const defender = engine.getUnitAt(tileKey);
  const preview = engine.previewCombat(activeUnit, tileKey);
  if (defender && preview) {
    const def = UNITS[defender.type];
    const name = defender.isNaval && def.waterName ? def.waterName : def.name;
    hud.showCombatTooltip(preview, name, clientX, clientY);
  } else {
    hud.showCombatTooltip(null, '', 0, 0);
  }
}

window.addEventListener('keydown', (e) => {
  if (!engine) return;
  if (e.key === 'Escape') {
    if (!document.getElementById('tech-modal')!.classList.contains('hidden')) hud.toggleTechModal(false);
    else clearSelection();
    return;
  }
  if (hud.isModalOpen() && e.key.toLowerCase() !== 't') return;

  if (e.key.toLowerCase() === 't') hud.toggleTechModal();
  else if (e.key.toLowerCase() === 'q') scene3d?.rotateCamera(-Math.PI / 8);
  else if (e.key.toLowerCase() === 'e') scene3d?.rotateCamera(Math.PI / 8);
  else if (e.key === 'Tab') {
    e.preventDefault();
    document.getElementById('btn-next-unit')!.click();
  } else if (e.key === 'Enter') {
    document.getElementById('btn-end-turn')!.click();
  }
});

// Preview 3D map behind title screen (autoSave=false so it never overwrites saved match!)
const previewEngine = new GameEngine(
  {
    playerTribe: 'frelia',
    mapSize: 'small',
    difficulty: 'normal',
    mode: 'domination',
  },
  undefined,
  false
);
for (const k of previewEngine.tiles.keys()) previewEngine.humanPlayer.explored.add(k);
scene3d = new Scene3D(viewport, previewEngine, handleTileClick, handleTileHover, (x, z) => minimap.setCameraPos(x, z));
