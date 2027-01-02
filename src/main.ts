import { runAiTurnSteps } from './game/ai';
import { bloodKernel } from './game/bloodKernel';
import { TRIBES, UNITS } from './game/data';
import { GameEngine } from './game/engine';
import { sound } from './game/sound';
import { BuildingType, GameConfig, GameEvent, SerializedGameState, TechId, TribeId, UnitTypeId } from './game/types';
import { P2PMultiplayer } from './net/p2pMultiplayer';
import { Scene3D } from './render/scene3d';
import { preloadHexoniaGlbs } from './render/glbRegistry';
import { HudController } from './ui/hud';
import { Minimap } from './ui/minimap';

let engine: GameEngine | null = null;
let scene3d: Scene3D | null = null;
let selectedTileKey: string | null = null;
let selectedUnitId: string | null = null;
let pendingAttackKey: string | null = null;
let selectionLayer: 'unit' | 'board' = 'unit';
let cycleIndex = 0;

let isAiTurnRunning = false;
let skipAiAnimation = false;
let lastEnterWarnAt = 0;
let suppressP2PBroadcast = false;

const viewport = document.getElementById('viewport')!;
const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
const minimap = new Minimap(minimapCanvas, (wx, wz) => {
  scene3d?.focusOnWorld(wx, wz);
});

function isWaitingForRemotePeer(): boolean {
  if (!engine || !p2p.isActive()) return false;
  return !p2p.isMyTurn(engine.activeHumanTribe);
}

function isInputLocked(): boolean {
  return isAiTurnRunning || isWaitingForRemotePeer();
}

function refreshHudWithOnlineState(): void {
  if (!engine) return;
  if (isAiTurnRunning) {
    hud.refresh(true, 'Enemy turn...');
    return;
  }
  if (isWaitingForRemotePeer()) {
    const active = TRIBES[engine.activeHumanTribe];
    hud.setAiTurnBanner(
      engine.activeHumanTribe,
      `<span class="lb-dot" style="background:${active.colors.primary}"></span>🌐 Waiting for ${active.name} (Online)...`
    );
    hud.refresh(true, `Waiting for ${active.name}...`);
  } else {
    hud.setAiTurnBanner(null);
    hud.refresh(false);
  }
}

const p2p = new P2PMultiplayer({
  onStatusChange(st) {
    hud.setP2PStatus(st);
  },
  onPeerConnected(remoteTribe) {
    hud.showToast(`🌐 ${TRIBES[remoteTribe].name} joined your room! Match is live!`);
    refreshHudWithOnlineState();
  },
  onReceiveState(remoteState: SerializedGameState, localTribe: TribeId, toast?: string) {
    suppressP2PBroadcast = true;
    try {
      if (!engine || p2p.status.role === 'guest') {
        hud.enterGameUi();
        if (!engine) {
          attachEngine(new GameEngine(remoteState.config, remoteState, false), toast || `Synced Turn ${remoteState.turn}!`);
        } else {
          engine.applyRemoteState(remoteState);
        }
      } else {
        engine.applyRemoteState(remoteState);
      }
      if (engine) {
        // When it's NOT our turn, still keep HUD & Fog of War showing our local perspective on next sync;
        // when it IS our turn, switch camera & theme to our tribe!
        if (engine.activeHumanTribe === localTribe) {
          sound.turn();
          sound.setMusicTheme(localTribe);
          hud.showToast(toast || `⚔️ Your turn (${TRIBES[localTribe].name}, Turn ${engine.turn})!`);
        } else if (toast) {
          hud.showToast(toast);
        }
        // If Host received state after Guest ended turn and no other humans remain, Host runs AI turns & syncs back!
        if (p2p.status.role === 'host' && engine.activeHumanTribe === p2p.status.localTribe && !engine.gameOver) {
          refreshHudWithOnlineState();
        } else {
          refreshHudWithOnlineState();
        }
      }
    } finally {
      suppressP2PBroadcast = false;
    }
  },
  onToast(msg) {
    hud.showToast(msg);
  },
});

const hud = new HudController({
  onStartGame(config: GameConfig) {
    p2p.disconnect();
    isAiTurnRunning = false;
    skipAiAnimation = true;
    hud.setAiTurnBanner(null);
    attachEngine(new GameEngine(config), `Lead ${TRIBES[config.playerTribe].name} to glory!`);
  },
  onHostOnline(config: GameConfig) {
    isAiTurnRunning = false;
    skipAiAnimation = true;
    hud.setAiTurnBanner(null);
    const onlineCfg: GameConfig = { ...config, humanCount: 2 };
    const newEngine = new GameEngine(onlineCfg, undefined, false);
    const hostTribe = newEngine.activeTribes[0];
    const guestTribe = newEngine.activeTribes[1];
    attachEngine(newEngine, `Hosting Online Match as ${TRIBES[hostTribe].name}!`);
    p2p.hostRoom(hostTribe, guestTribe, () => {
      if (!engine) return null;
      return { state: engine.serialize(), guestTribe };
    });
    refreshHudWithOnlineState();
  },
  onJoinOnline(roomCode: string) {
    isAiTurnRunning = false;
    skipAiAnimation = true;
    p2p.joinRoom(roomCode);
  },
  onCopyInvite() {
    const url = p2p.getShareUrl();
    const text = `Join my HEXONIA v6.0 match! Room: ${p2p.status.roomCode} — ${url}`;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).then(
        () => hud.showToast(`📋 Invite link copied (${p2p.status.roomCode})!`),
        () => hud.showToast(text)
      );
    } else {
      hud.showToast(text);
    }
  },
  onContinueSave() {
    p2p.disconnect();
    const restored = GameEngine.loadFromStorage();
    if (restored) {
      isAiTurnRunning = false;
      hud.setAiTurnBanner(null);
      attachEngine(restored, `Resumed Turn ${restored.turn}!`);
    }
  },
  onResumeActive() {
    refreshHudWithOnlineState();
  },
  onEndTurn() {
    if (!engine || engine.gameOver || isInputLocked()) return;
    sound.turn();
    clearSelection();

    const nextHuman = engine.getNextHotseatHuman();
    if (p2p.isActive()) {
      if (nextHuman) {
        engine.switchToHumanTribe(nextHuman, true);
        p2p.broadcastState(engine.serialize(), `⚔️ ${TRIBES[nextHuman].name}'s Turn (Turn ${engine.turn})`);
        refreshHudWithOnlineState();
        return;
      }
      // Last human in online turn finished -> run AI turns & broadcast back to peer!
      void runAnimatedAiPhase();
      return;
    }

    if (nextHuman) {
      const turnNum = engine.turn;
      hud.showHotseatHandoff(nextHuman, turnNum, () => {
        if (!engine || !scene3d) return;
        engine.switchToHumanTribe(nextHuman, true);
        sound.setMusicTheme(nextHuman);
        const cap = engine.getPlayerCities(nextHuman).find((c) => c.isCapital) ?? engine.getPlayerCities(nextHuman)[0];
        if (cap) scene3d.focusOnTile(cap.tileKey);
        hud.refresh(false);
      });
      return;
    }
    void runAnimatedAiPhase();
  },
  onSkipAiTurn() {
    skipAiAnimation = true;
  },
  onCycleReadyUnit() {
    if (!engine || !scene3d || isInputLocked()) return;
    const ready = engine.getPlayerUnits(engine.humanTribe).filter((u) => engine!.canUnitAct(u));
    if (ready.length === 0) {
      hud.showToast('All units have finished acting this turn!');
      return;
    }
    const curIdx = selectedUnitId ? ready.findIndex((u) => u.id === selectedUnitId) : -1;
    const nextIdx = curIdx >= 0 ? (curIdx + 1) % ready.length : cycleIndex % ready.length;
    const target = ready[nextIdx];
    cycleIndex = nextIdx + 1;
    selectTile(target.tileKey);
    scene3d.focusOnTile(target.tileKey);
  },
  onUndoMove() {
    if (!engine || isInputLocked()) return;
    if (engine.undoLastMove()) {
      sound.undo();
      clearPendingAttack();
    }
  },
  onRotateCamera(delta: number) {
    scene3d?.rotateCamera(delta);
  },
  onHarvest(tileKey: string) {
    if (!engine || isInputLocked()) return;
    if (engine.harvestTile(engine.humanTribe, tileKey)) sound.coin();
  },
  onBuild(tileKey: string, bType: BuildingType) {
    if (!engine || isInputLocked()) return;
    if (engine.buildOnTile(engine.humanTribe, tileKey, bType)) sound.build();
  },
  onDestroyBuilding(tileKey: string) {
    if (!engine || isInputLocked()) return;
    if (engine.destroyBuilding(engine.humanTribe, tileKey)) sound.click();
  },
  onBuildRoad(tileKey: string) {
    if (!engine || isInputLocked()) return;
    if (engine.buildRoad(engine.humanTribe, tileKey)) sound.build();
  },
  onBuildWall(cityId: string) {
    if (!engine || isInputLocked()) return;
    if (engine.buildCityWall(engine.humanTribe, cityId)) sound.build();
  },
  onTrain(cityId: string, unitType: UnitTypeId) {
    if (!engine || isInputLocked()) return;
    if (engine.trainUnit(engine.humanTribe, cityId, unitType)) sound.build();
  },
  onHealUnit(unitId: string) {
    if (!engine || isInputLocked()) return;
    if (engine.healUnit(unitId)) {
      sound.coin();
      clearSelection();
    }
  },
  onCastHealAura(unitId: string) {
    if (!engine || isInputLocked()) return;
    if (engine.castHealAura(unitId)) {
      sound.levelUp();
      clearSelection();
    }
  },
  onDisbandUnit(unitId: string) {
    if (!engine || isInputLocked()) return;
    if (engine.disbandUnit(engine.humanTribe, unitId)) {
      sound.coin();
      clearSelection();
    }
  },
  onResearch(techId: TechId) {
    if (!engine || isInputLocked()) return;
    if (engine.researchTech(engine.humanTribe, techId)) sound.levelUp();
  },
  onApplyUpgrade(cityId: string, optionId: string) {
    if (!engine || isInputLocked()) return;
    const isGuardian = optionId.startsWith('guardian:');
    if (engine.applyCityUpgrade(cityId, optionId)) {
      if (isGuardian) sound.guardian();
      else sound.levelUp();
    }
  },
  onSelectLayer(layer: 'unit' | 'board') {
    if (!engine || !selectedTileKey || isInputLocked()) return;
    clearPendingAttack();
    selectionLayer = layer;
    if (layer === 'unit') {
      const visible = engine.getVisibleTiles(engine.humanTribe);
      const unit = engine.getUnitAt(selectedTileKey);
      selectedUnitId =
        unit && unit.ownerId === engine.humanTribe && engine.isUnitVisibleTo(unit, engine.humanTribe, visible)
          ? unit.id
          : null;
    } else {
      selectedUnitId = null;
    }
    syncSelectionHighlights();
  },
  onConfirmAttack() {
    executePendingAttack();
  },
  onCancelAttack() {
    sound.click();
    clearPendingAttack();
    syncSelectionHighlights();
  },
});

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function runAnimatedAiPhase(): Promise<void> {
  if (!engine || !scene3d) return;
  const activeEngine = engine;
  isAiTurnRunning = true;
  skipAiAnimation = false;
  refreshHudWithOnlineState();

  try {
    for (const tribeId of activeEngine.activeTribes) {
      if (engine !== activeEngine || activeEngine.gameOver) break;
      if (activeEngine.players[tribeId].isHuman) continue;
      if (!activeEngine.players[tribeId].alive) continue;

      if (!skipAiAnimation) {
        hud.setAiTurnBanner(tribeId);
      }

      activeEngine.beginBatch();
      activeEngine.startTribeTurn(tribeId);
      activeEngine.endBatch();
      if (activeEngine.gameOver) break;

      const gen = runAiTurnSteps(activeEngine, tribeId);
      for (const step of gen) {
        if (engine !== activeEngine || activeEngine.gameOver) break;
        if (step.visible && !skipAiAnimation) {
          if (step.tileKey) scene3d.focusOnTile(step.tileKey);
          await sleep(230);
        }
      }
    }

    if (engine === activeEngine) {
      activeEngine.finishAiPhaseAndStartHumanTurn();
      if (p2p.isActive()) {
        p2p.broadcastState(
          activeEngine.serialize(),
          `Turn ${activeEngine.turn} — ${TRIBES[activeEngine.humanTribe].name}'s Turn!`
        );
      } else if (activeEngine.isHotseatMatch() && !activeEngine.gameOver) {
        const nextTribe = activeEngine.humanTribe;
        sound.setMusicTheme(nextTribe);
        hud.showHotseatHandoff(nextTribe, activeEngine.turn, () => {
          const cap =
            activeEngine.getPlayerCities(nextTribe).find((c) => c.isCapital) ??
            activeEngine.getPlayerCities(nextTribe)[0];
          if (cap) scene3d?.focusOnTile(cap.tileKey);
          hud.refresh(false);
        });
      }
    }
  } finally {
    if (engine === activeEngine) {
      isAiTurnRunning = false;
      refreshHudWithOnlineState();
    }
  }
}

function attachEngine(newEngine: GameEngine, welcomeToast: string): void {
  engine = newEngine;
  sound.setMusicTheme(engine.humanTribe);
  selectedTileKey = null;
  selectedUnitId = null;
  pendingAttackKey = null;
  cycleIndex = 0;

  if (!scene3d) {
    scene3d = new Scene3D(
      viewport,
      engine,
      handleTileClick,
      handleTileHover,
      (x, z) => minimap.setCameraPos(x, z),
      () => hud.isModalOpen()
    );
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
    refreshHudWithOnlineState();

    // Live incremental sync to online peer whenever local peer acts!
    if (p2p.isConnected() && !suppressP2PBroadcast && !isAiTurnRunning && p2p.isMyTurn(engine.activeHumanTribe)) {
      p2p.broadcastState(engine.serialize());
    }
  });

  hud.bindEngine(engine);
  hud.showToast(welcomeToast);
}

function processSoundAndToasts(events: GameEvent[]): void {
  if (!engine) return;
  const visible = engine.getVisibleTiles(engine.humanTribe);
  let playedKill = false;
  let playedAiAttack = false;

  for (const ev of events) {
    if (ev.type === 'victory') sound.victory();
    else if (ev.type === 'guardian' && (!ev.tileKey || visible.has(ev.tileKey))) sound.guardian();
    else if (ev.type === 'levelup' && ev.tribeId === engine.humanTribe) sound.levelUp();
    else if (ev.type === 'kill' && !playedKill && (!ev.tileKey || visible.has(ev.tileKey))) {
      sound.kill();
      playedKill = true;
    } else if (
      ev.type === 'attack' &&
      ev.tribeId !== engine.humanTribe &&
      !playedAiAttack &&
      ev.toKey &&
      visible.has(ev.toKey)
    ) {
      sound.attack();
      playedAiAttack = true;
    }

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

function clearPendingAttack(): void {
  pendingAttackKey = null;
  hud.showAttackConfirm(null, '');
}

function clearSelection(): void {
  selectedTileKey = null;
  selectedUnitId = null;
  clearPendingAttack();
  selectionLayer = 'unit';
  scene3d?.setSelection(null, [], [], null);
  hud.setSelectedTile(null, 'board');
  hud.showCombatTooltip(null, '', 0, 0);
}

function syncSelectionHighlights(): void {
  if (!engine || !scene3d) return;
  if (selectedUnitId && !engine.units.has(selectedUnitId)) {
    selectedUnitId = null;
    selectionLayer = 'board';
    clearPendingAttack();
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

  if (pendingAttackKey && !attackable.includes(pendingAttackKey)) {
    clearPendingAttack();
  }

  scene3d.setSelection(selectedTileKey, reachable, attackable, pendingAttackKey);
  hud.setSelectedTile(selectedTileKey, selectionLayer);
}

function executePendingAttack(): void {
  if (!engine || !selectedUnitId || !pendingAttackKey || isInputLocked()) return;
  const activeUnit = engine.units.get(selectedUnitId);
  const targetKey = pendingAttackKey;
  clearPendingAttack();
  if (activeUnit && activeUnit.ownerId === engine.humanTribe && engine.getAttackableTiles(activeUnit).includes(targetKey)) {
    sound.attack();
    engine.attackUnit(activeUnit.id, targetKey);
    hud.showCombatTooltip(null, '', 0, 0);
  }
}

function selectTile(tileKey: string, allowToggle = false): void {
  if (!engine) return;
  clearPendingAttack();
  const visible = engine.getVisibleTiles(engine.humanTribe);
  const rawUnit = engine.getUnitAt(tileKey);
  const unit = rawUnit && engine.isUnitVisibleTo(rawUnit, engine.humanTribe, visible) ? rawUnit : undefined;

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

function handleTileClick(tileKey: string, pointerType: string): void {
  if (!engine || hud.isModalOpen() || isInputLocked()) return;

  if (selectedUnitId && selectionLayer === 'unit') {
    const activeUnit = engine.units.get(selectedUnitId);
    if (activeUnit && activeUnit.ownerId === engine.humanTribe) {
      if (engine.getAttackableTiles(activeUnit).includes(tileKey)) {
        if (pointerType !== 'mouse' && pendingAttackKey !== tileKey) {
          const defender = engine.getUnitAt(tileKey);
          const preview = engine.previewCombat(activeUnit, tileKey);
          if (defender && preview) {
            sound.click();
            pendingAttackKey = tileKey;
            const def = UNITS[defender.type];
            const name = defender.isNaval && def.waterName ? def.waterName : def.name;
            hud.showAttackConfirm(preview, name);
            syncSelectionHighlights();
            return;
          }
        }
        clearPendingAttack();
        sound.attack();
        engine.attackUnit(activeUnit.id, tileKey);
        hud.showCombatTooltip(null, '', 0, 0);
        return;
      }
      if (engine.getReachableTiles(activeUnit).includes(tileKey)) {
        clearPendingAttack();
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
  if (!engine || !tileKey || !selectedUnitId || hud.isModalOpen() || isInputLocked()) {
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
    if (hud.isTechDetailOpen()) {
      hud.closeTechDetail();
    } else if (!document.getElementById('codex-modal')!.classList.contains('hidden')) {
      hud.toggleCodexModal(false);
    } else if (!document.getElementById('tech-modal')!.classList.contains('hidden')) {
      hud.toggleTechModal(false);
    } else if (hud.isStartScreenOpen() && !engine.gameOver) {
      hud.hideStartMenu();
    } else if (pendingAttackKey) {
      clearPendingAttack();
      syncSelectionHighlights();
    } else {
      clearSelection();
    }
    return;
  }
  if (hud.isModalOpen() && e.key.toLowerCase() !== 't' && e.key.toLowerCase() !== 'c') return;
  if (isInputLocked()) return;

  if (e.key.toLowerCase() === 't') {
    hud.toggleTechModal();
  } else if (e.key.toLowerCase() === 'c') {
    hud.toggleCodexModal();
  } else if (e.key.toLowerCase() === 'q') {
    scene3d?.rotateCamera(-Math.PI / 8);
  } else if (e.key.toLowerCase() === 'e') {
    scene3d?.rotateCamera(Math.PI / 8);
  } else if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
    if (engine.canUndoMove()) {
      e.preventDefault();
      if (engine.undoLastMove()) {
        sound.undo();
        clearPendingAttack();
      }
    }
  } else if (e.key === 'Tab' || e.key.toLowerCase() === 'n') {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    e.preventDefault();
    document.getElementById('btn-next-unit')!.click();
  } else if (e.key === 'Enter') {
    if (document.activeElement && (document.activeElement.tagName === 'BUTTON' || document.activeElement.tagName === 'INPUT')) return;
    const readyCount = engine.getPlayerUnits(engine.humanTribe).filter((u) => engine!.canUnitAct(u)).length;
    const now = Date.now();
    if (readyCount > 0 && now - lastEnterWarnAt > 1800) {
      lastEnterWarnAt = now;
      hud.showToast(`Press Enter again to End Turn (${readyCount} unit${readyCount > 1 ? 's' : ''} ready)`);
      return;
    }
    lastEnterWarnAt = 0;
    document.getElementById('btn-end-turn')!.click();
  }
});

// Check for ?room=HEX-XXXX invite parameter on page load!
const roomParam = new URLSearchParams(window.location.search).get('room');
if (roomParam) {
  hud.prefillRoomCode(roomParam);
  hud.showToast(`🌐 Room ${roomParam.toUpperCase()} detected! Click "Join Room" to connect.`);
}

// Initialize freestanding Blood WebAssembly v6.0 kernel + preload all 56 Blender 3D GLB models!
void bloodKernel.init('./hexonia_blood.wasm');
preloadHexoniaGlbs(() => {
  scene3d?.rebuildAll();
});

// Preview 3D 6-tribe world behind title screen (autoSave=false so it never overwrites saved match!)
const previewEngine = new GameEngine(
  {
    playerTribe: 'katumba',
    mapSize: 'small',
    mapType: 'continents',
    tribeCount: 6,
    difficulty: 'normal',
    mode: 'domination',
  },
  undefined,
  false
);
previewEngine.revealAllForPreview = true;
for (const k of previewEngine.tiles.keys()) previewEngine.humanPlayer.explored.add(k);
scene3d = new Scene3D(
  viewport,
  previewEngine,
  handleTileClick,
  handleTileHover,
  (x, z) => minimap.setCameraPos(x, z),
  () => hud.isModalOpen()
);
