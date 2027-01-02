import { bloodKernel, BloodBenchResult } from '../game/bloodKernel';
import { BUILDINGS, RESOURCE_INFO, TECH_BANDS, TECHS, TRAINABLE_UNITS, TRIBES, TRIBE_LIST, UNITS } from '../game/data';
import { GameEngine } from '../game/engine';
import { hexToWorld } from '../game/hex';
import { sound } from '../game/sound';
import { getGlbLoadProgress } from '../render/glbRegistry';
import { P2PStatus } from '../net/p2pMultiplayer';
import {
  BuildingType,
  CombatPreview,
  Difficulty,
  GameConfig,
  GameMode,
  MapSize,
  MapType,
  TechId,
  TribeCount,
  TribeId,
  UnitTypeId,
} from '../game/types';

export interface HudCallbacks {
  onStartGame: (config: GameConfig) => void;
  onHostOnline: (config: GameConfig) => void;
  onJoinOnline: (roomCode: string) => void;
  onCopyInvite: () => void;
  onContinueSave: () => void;
  onResumeActive: () => void;
  onEndTurn: () => void;
  onSkipAiTurn: () => void;
  onCycleReadyUnit: () => void;
  onUndoMove: () => void;
  onRotateCamera: (delta: number) => void;
  onHarvest: (tileKey: string) => void;
  onBuild: (tileKey: string, bType: BuildingType) => void;
  onDestroyBuilding: (tileKey: string) => void;
  onBuildRoad: (tileKey: string) => void;
  onBuildWall: (cityId: string) => void;
  onTrain: (cityId: string, unitType: UnitTypeId) => void;
  onHealUnit: (unitId: string) => void;
  onCastHealAura: (unitId: string) => void;
  onDisbandUnit: (unitId: string) => void;
  onResearch: (techId: TechId) => void;
  onApplyUpgrade: (cityId: string, optionId: string) => void;
  onSelectLayer: (layer: 'unit' | 'board') => void;
  onConfirmAttack: () => void;
  onCancelAttack: () => void;
}

export class HudController {
  private callbacks: HudCallbacks;
  private engine: GameEngine | null = null;
  private selectedTileKey: string | null = null;
  private selectionLayer: 'unit' | 'board' = 'unit';
  private pendingDisbandUnitId: string | null = null;
  private pendingDemolishTileKey: string | null = null;
  private lastBenchResult: BloodBenchResult | null = null;

  private setupConfig: GameConfig = {
    playerTribe: 'frelia',
    mapSize: 'normal',
    mapType: 'continents',
    tribeCount: 6,
    humanCount: 1,
    difficulty: 'normal',
    mode: 'domination',
  };
  private hotseatReadyCb: (() => void) | null = null;
  private replayTimerId: number | null = null;
  private replayFrameIdx = 0;
  private codexCategory: 'all' | 'core' | 'unique' | 'guardian' = 'all';

  private topHud = document.getElementById('top-hud')!;
  private bottomHud = document.getElementById('bottom-hud')!;
  private startScreen = document.getElementById('start-screen')!;
  private techModal = document.getElementById('tech-modal')!;
  private techDetailOverlay = document.getElementById('tech-detail-overlay')!;
  private techDetailCard = document.getElementById('tech-detail-card')!;
  private upgradeModal = document.getElementById('upgrade-modal')!;
  private hotseatModal = document.getElementById('hotseat-modal')!;
  private codexModal = document.getElementById('codex-modal')!;
  private gameoverModal = document.getElementById('gameover-modal')!;
  private leaderboardPanel = document.getElementById('leaderboard-panel')!;
  private bloodPanel = document.getElementById('blood-panel')!;
  private logPanel = document.getElementById('log-panel')!;
  private inspectorCard = document.getElementById('inspector-card')!;
  private combatTooltip = document.getElementById('combat-tooltip')!;
  private attackConfirmBar = document.getElementById('attack-confirm-bar')!;
  private aiTurnBanner = document.getElementById('ai-turn-banner')!;
  private aiTurnText = document.getElementById('ai-turn-text')!;
  private toastContainer = document.getElementById('toast-container')!;
  private continueBtn = document.getElementById('btn-continue-save')!;
  private resumeActiveBtn = document.getElementById('btn-resume-active')!;
  private toolsGroup = document.getElementById('hud-tools-group')!;

  constructor(callbacks: HudCallbacks) {
    this.callbacks = callbacks;
    this.initStartScreen();
    this.bindStaticButtons();
    this.syncAudioButtons();
    this.refreshContinueButton();
    this.updateBloodPill();
    bloodKernel.onChange(() => {
      this.updateBloodPill();
      if (!this.bloodPanel.classList.contains('hidden')) this.renderBloodPanel();
    });
  }

  private updateBloodPill(): void {
    const pill = document.getElementById('btn-blood');
    const label = document.getElementById('hud-blood-status');
    if (!pill || !label) return;
    if (bloodKernel.isActive()) {
      pill.classList.add('active');
      pill.classList.remove('off');
      label.textContent = 'Blood';
    } else if (bloodKernel.ready) {
      pill.classList.remove('active');
      pill.classList.add('off');
      label.textContent = 'TS';
    } else {
      pill.classList.remove('active');
      pill.classList.add('off');
      label.textContent = 'JS';
    }
  }

  private renderBloodPanel(): void {
    const body = document.getElementById('blood-panel-body')!;
    const kb = (bloodKernel.wasmBytes / 1024).toFixed(1);
    const active = bloodKernel.isActive();
    const statusText = active
      ? `<span style="color:#4ade80;font-weight:800">ACTIVE (wasm32 • ${kb} KB)</span>`
      : bloodKernel.ready
        ? `<span style="color:#fbbf24;font-weight:800">PAUSED (TS Fallback)</span>`
        : `<span style="color:#f87171;font-weight:800">FALLBACK (${bloodKernel.getError() ?? 'Loading...'})</span>`;

    const benchHtml = this.lastBenchResult
      ? `
        <div class="blood-bench-result">
          <div class="blood-kv"><span>Blood WASM (${(this.lastBenchResult.iters / 1000).toFixed(0)}k):</span><strong style="color:#4ade80">${this.lastBenchResult.wasmMs.toFixed(2)} ms</strong></div>
          <div class="blood-kv"><span>JavaScript JIT:</span><strong>${this.lastBenchResult.jsMs.toFixed(2)} ms</strong></div>
          <div class="blood-kv"><span>Speedup:</span><strong style="color:#fde047">${this.lastBenchResult.speedup.toFixed(2)}×</strong></div>
          <div class="blood-kv"><span>Bit-Exact Parity:</span><strong style="color:${this.lastBenchResult.parityOk ? '#4ade80' : '#f87171'}">${this.lastBenchResult.parityOk ? '✓ MATCH' : '✗ MISMATCH'} (${this.lastBenchResult.wasmChecksum})</strong></div>
        </div>
      `
      : '';

    const glb = getGlbLoadProgress();
    body.innerHTML = `
      <div class="blood-kv"><span>Engine:</span>${statusText}</div>
      <div class="blood-kv"><span>Version:</span><strong>${bloodKernel.versionHex || '—'}</strong></div>
      <div class="blood-kv"><span>3D Models:</span><strong style="color:#7dd3fc">${glb.loaded}/${glb.total} Blender GLB</strong></div>
      <div class="blood-kv"><span>Combat Calls:</span><strong>${bloodKernel.calls.combat.toLocaleString()}</strong></div>
      <div class="blood-kv"><span>Dijkstra Calls:</span><strong>${bloodKernel.calls.pathfinding.toLocaleString()}</strong></div>
      <div class="blood-kv"><span>AI Brain Calls:</span><strong style="color:#fde047">${bloodKernel.calls.ai.toLocaleString()}</strong></div>
      <div class="blood-actions">
        <button id="btn-blood-toggle" class="btn btn-secondary" ${bloodKernel.ready ? '' : 'disabled'}>
          ${bloodKernel.enabled ? '⏸ Switch to TS' : '▶ Enable Blood WASM'}
        </button>
        <button id="btn-blood-bench" class="btn btn-primary" ${bloodKernel.ready ? '' : 'disabled'}>
          ⚡ Bench 100K
        </button>
      </div>
      ${benchHtml}
    `;

    document.getElementById('btn-blood-toggle')?.addEventListener('click', () => {
      sound.click();
      bloodKernel.setEnabled(!bloodKernel.enabled);
      this.showToast(bloodKernel.isActive() ? '🩸 Blood WASM Kernel enabled!' : 'Switched to TypeScript fallback');
    });

    document.getElementById('btn-blood-bench')?.addEventListener('click', () => {
      sound.click();
      const res = bloodKernel.runBenchmark(100_000, 42);
      if (res) {
        this.lastBenchResult = res;
        this.renderBloodPanel();
      }
    });
  }

  private syncAudioButtons(): void {
    const musicBtn = document.getElementById('btn-music') as HTMLButtonElement;
    const muteBtn = document.getElementById('btn-mute') as HTMLButtonElement;
    musicBtn.style.opacity = sound.musicMuted ? '0.45' : '1';
    muteBtn.textContent = sound.muted ? '🔇' : '🔊';
  }

  refreshContinueButton(): void {
    const saved = GameEngine.loadSavedSummary();
    if (saved) {
      const tribe = TRIBES[saved.tribe];
      this.continueBtn.innerHTML = `
        <span>▶ CONTINUE SAVED MATCH — ${tribe.name} (Turn ${saved.turn}, ${saved.mode})</span>
        <span style="font-size:12px;opacity:0.85">Resume →</span>
      `;
      this.continueBtn.classList.remove('hidden');
    } else {
      this.continueBtn.classList.add('hidden');
    }
  }

  showStartMenu(canResumeActive: boolean): void {
    this.refreshContinueButton();
    if (canResumeActive) {
      this.resumeActiveBtn.classList.remove('hidden');
      this.continueBtn.classList.add('hidden');
    } else {
      this.resumeActiveBtn.classList.add('hidden');
    }
    this.startScreen.classList.remove('hidden');
  }

  hideStartMenu(): void {
    this.startScreen.classList.add('hidden');
  }

  isStartScreenOpen(): boolean {
    return !this.startScreen.classList.contains('hidden');
  }

  isTechDetailOpen(): boolean {
    return !this.techDetailOverlay.classList.contains('hidden');
  }

  closeTechDetail(): void {
    this.techDetailOverlay.classList.add('hidden');
  }

  setP2PStatus(status: P2PStatus): void {
    const lobbyBadge = document.getElementById('p2p-lobby-status');
    const copyBtn = document.getElementById('btn-p2p-copy');
    const pill = document.getElementById('btn-p2p-pill');
    const pillText = document.getElementById('hud-p2p-status');

    if (lobbyBadge) lobbyBadge.textContent = status.statusText;
    if (copyBtn) copyBtn.classList.toggle('hidden', status.role !== 'host' || !status.roomCode);
    if (pill && pillText) {
      if (status.role === 'none') {
        pill.classList.add('hidden');
      } else {
        pill.classList.remove('hidden');
        pillText.textContent = status.connected ? `${status.roomCode} ✓` : `${status.roomCode} ⏳`;
      }
    }
  }

  prefillRoomCode(code: string): void {
    const inp = document.getElementById('p2p-code-input') as HTMLInputElement | null;
    if (inp) inp.value = code.toUpperCase();
  }

  setAiTurnBanner(tribeId: TribeId | null, customText?: string): void {
    if (!tribeId && !customText) {
      this.aiTurnBanner.classList.add('hidden');
      return;
    }
    if (customText) {
      this.aiTurnText.innerHTML = customText;
    } else if (tribeId) {
      const t = TRIBES[tribeId];
      this.aiTurnText.innerHTML = `<span class="lb-dot" style="background:${t.colors.primary}"></span>⚔️ ${t.name}'s Turn...`;
    }
    this.aiTurnBanner.classList.remove('hidden');
  }

  private initStartScreen(): void {
    const grid = document.getElementById('tribe-cards')!;
    grid.innerHTML = '';

    for (const tribeId of TRIBE_LIST) {
      const t = TRIBES[tribeId];
      const g1 = UNITS[t.guardianUnit];
      const g2 = UNITS[t.secondaryGuardian];
      const uniq = UNITS[t.uniqueUnit];
      const startTech = TECHS[t.startingTech];
      const card = document.createElement('div');
      card.className = `tribe-card ${tribeId === this.setupConfig.playerTribe ? 'selected' : ''}`;
      card.dataset.tribe = tribeId;
      card.innerHTML = `
        <div class="tribe-stripe" style="background:linear-gradient(90deg, ${t.colors.primary}, ${t.colors.accent})"></div>
        <h3>${t.name}</h3>
        <div class="tribe-sub">${t.title}</div>
        <div class="tribe-desc">${t.description}</div>
        <div class="tribe-meta">
          <span>📚 ${startTech.icon} ${startTech.name}</span>
          <span>⭐ Unique: ${uniq.waterName && uniq.id === 'turtle_ship' ? uniq.waterName : uniq.name}</span>
          <span>👑 ${g1.name} / ${g2.name}</span>
        </div>
      `;
      card.addEventListener('click', () => {
        sound.click();
        this.setupConfig.playerTribe = tribeId;
        grid.querySelectorAll('.tribe-card').forEach((el) => el.classList.remove('selected'));
        card.classList.add('selected');
      });
      grid.appendChild(card);
    }

    document.querySelectorAll<HTMLElement>('.seg-group').forEach((group) => {
      const setting = group.dataset.setting as 'mapSize' | 'mapType' | 'tribeCount' | 'humanCount' | 'difficulty' | 'mode';
      group.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          sound.click();
          group.querySelectorAll('button').forEach((b) => b.classList.remove('active'));
          btn.classList.add('active');
          const val = btn.dataset.val!;
          if (setting === 'mapSize') this.setupConfig.mapSize = val as MapSize;
          if (setting === 'mapType') this.setupConfig.mapType = val as MapType;
          if (setting === 'tribeCount') this.setupConfig.tribeCount = Number(val) as TribeCount;
          if (setting === 'humanCount') this.setupConfig.humanCount = Number(val) as 1 | 2 | 3 | 4 | 5 | 6;
          if (setting === 'difficulty') this.setupConfig.difficulty = val as Difficulty;
          if (setting === 'mode') this.setupConfig.mode = val as GameMode;
        });
      });
    });

    this.resumeActiveBtn.addEventListener('click', () => {
      sound.click();
      this.hideStartMenu();
      this.callbacks.onResumeActive();
    });

    this.continueBtn.addEventListener('click', () => {
      sound.levelUp();
      this.enterGameUi();
      this.callbacks.onContinueSave();
    });

    document.getElementById('btn-start-game')!.addEventListener('click', () => {
      sound.levelUp();
      this.enterGameUi();
      this.callbacks.onStartGame({ ...this.setupConfig });
    });

    document.getElementById('btn-p2p-host')?.addEventListener('click', () => {
      sound.levelUp();
      this.enterGameUi();
      this.callbacks.onHostOnline({ ...this.setupConfig, humanCount: 2 });
    });

    document.getElementById('btn-p2p-join')?.addEventListener('click', () => {
      const inp = document.getElementById('p2p-code-input') as HTMLInputElement | null;
      const code = inp?.value.trim() || '';
      if (!code) {
        this.showToast('Enter a room code (e.g. HEX-4K9P) to join!');
        return;
      }
      sound.click();
      this.callbacks.onJoinOnline(code);
    });

    document.getElementById('btn-p2p-copy')?.addEventListener('click', () => {
      sound.click();
      this.callbacks.onCopyInvite();
    });

    document.getElementById('btn-p2p-pill')?.addEventListener('click', () => {
      sound.click();
      this.callbacks.onCopyInvite();
    });

    document.getElementById('btn-play-again')!.addEventListener('click', () => {
      sound.click();
      this.stopReplay();
      this.gameoverModal.classList.add('hidden');
      this.showStartMenu(false);
    });

    document.getElementById('btn-hotseat-ready')!.addEventListener('click', () => {
      sound.levelUp();
      this.hotseatModal.classList.add('hidden');
      const cb = this.hotseatReadyCb;
      this.hotseatReadyCb = null;
      cb?.();
    });

    document.getElementById('btn-codex')!.addEventListener('click', () => {
      sound.click();
      this.toolsGroup.classList.remove('open');
      this.toggleCodexModal(true);
    });
    document.getElementById('btn-close-codex')!.addEventListener('click', () => {
      sound.click();
      this.toggleCodexModal(false);
    });
    this.codexModal.addEventListener('click', (e) => {
      if (e.target === this.codexModal) {
        sound.click();
        this.toggleCodexModal(false);
      }
    });
    document.querySelectorAll<HTMLButtonElement>('#codex-tabs .codex-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        sound.click();
        this.codexCategory = tab.dataset.cat as 'all' | 'core' | 'unique' | 'guardian';
        document.querySelectorAll('#codex-tabs .codex-tab').forEach((el) => el.classList.remove('active'));
        tab.classList.add('active');
        this.renderCodex();
      });
    });

    document.getElementById('btn-replay-toggle')!.addEventListener('click', () => {
      sound.click();
      if (this.replayTimerId !== null) this.stopReplay();
      else this.startReplay();
    });
    document.getElementById('replay-slider')!.addEventListener('input', (e) => {
      this.stopReplay();
      this.replayFrameIdx = Number((e.target as HTMLInputElement).value);
      this.drawReplayFrame(this.replayFrameIdx);
    });
  }

  enterGameUi(): void {
    this.startScreen.classList.add('hidden');
    this.gameoverModal.classList.add('hidden');
    this.topHud.classList.remove('hidden');
    this.bottomHud.classList.remove('hidden');
  }

  private bindStaticButtons(): void {
    document.getElementById('btn-end-turn')!.addEventListener('click', () => {
      this.callbacks.onEndTurn();
    });
    document.getElementById('btn-skip-ai')!.addEventListener('click', () => {
      sound.click();
      this.callbacks.onSkipAiTurn();
    });
    document.getElementById('btn-next-unit')!.addEventListener('click', () => {
      sound.click();
      this.callbacks.onCycleReadyUnit();
    });
    document.getElementById('btn-next-unit-dock')?.addEventListener('click', () => {
      sound.click();
      this.callbacks.onCycleReadyUnit();
    });
    document.getElementById('btn-undo')!.addEventListener('click', () => {
      this.callbacks.onUndoMove();
    });
    document.getElementById('btn-mobile-tools')!.addEventListener('click', () => {
      sound.click();
      this.toolsGroup.classList.toggle('open');
    });
    document.getElementById('btn-rot-l')!.addEventListener('click', () => {
      this.callbacks.onRotateCamera(-Math.PI / 6);
    });
    document.getElementById('btn-rot-r')!.addEventListener('click', () => {
      this.callbacks.onRotateCamera(Math.PI / 6);
    });
    document.getElementById('btn-tech')!.addEventListener('click', () => {
      sound.click();
      this.toolsGroup.classList.remove('open');
      this.toggleTechModal(true);
    });
    document.getElementById('btn-close-tech')!.addEventListener('click', () => {
      sound.click();
      this.toggleTechModal(false);
    });
    // Backdrop clicks close detail card / tech modal cleanly
    this.techDetailOverlay.addEventListener('click', (e) => {
      if (e.target === this.techDetailOverlay) {
        sound.click();
        this.closeTechDetail();
      }
    });
    this.techModal.addEventListener('click', (e) => {
      if (e.target === this.techModal) {
        sound.click();
        this.toggleTechModal(false);
      }
    });
    document.getElementById('btn-leaderboard')!.addEventListener('click', () => {
      sound.click();
      this.bloodPanel.classList.add('hidden');
      this.leaderboardPanel.classList.toggle('hidden');
      this.renderLeaderboard();
    });
    document.getElementById('btn-blood')!.addEventListener('click', () => {
      sound.click();
      this.leaderboardPanel.classList.add('hidden');
      this.bloodPanel.classList.toggle('hidden');
      this.renderBloodPanel();
    });
    document.getElementById('btn-log')!.addEventListener('click', () => {
      sound.click();
      this.toolsGroup.classList.remove('open');
      this.logPanel.classList.toggle('hidden');
      this.renderLog();
    });
    document.getElementById('btn-music')!.addEventListener('click', () => {
      sound.toggleMusic();
      this.syncAudioButtons();
    });
    document.getElementById('btn-mute')!.addEventListener('click', () => {
      sound.toggleMute();
      this.syncAudioButtons();
    });
    document.getElementById('btn-menu')!.addEventListener('click', () => {
      sound.click();
      this.toolsGroup.classList.remove('open');
      this.showStartMenu(Boolean(this.engine && !this.engine.gameOver));
    });
  }

  toggleTechModal(open?: boolean): void {
    const show = open ?? this.techModal.classList.contains('hidden');
    if (show) {
      this.techDetailOverlay.classList.add('hidden');
      this.techModal.classList.remove('hidden');
      this.renderTechTree();
    } else {
      this.techDetailOverlay.classList.add('hidden');
      this.techModal.classList.add('hidden');
    }
  }

  toggleCodexModal(open?: boolean): void {
    const show = open ?? this.codexModal.classList.contains('hidden');
    if (show) {
      this.codexModal.classList.remove('hidden');
      this.renderCodex();
    } else {
      this.codexModal.classList.add('hidden');
    }
  }

  private renderCodex(): void {
    const grid = document.getElementById('codex-grid')!;
    const allUnits = Object.values(UNITS).filter((u) => {
      if (this.codexCategory === 'guardian') return Boolean(u.isGuardian);
      if (this.codexCategory === 'unique') return Boolean(u.tribeOnly && !u.isGuardian);
      if (this.codexCategory === 'core') return !u.isGuardian && !u.tribeOnly;
      return true;
    });
    grid.innerHTML = allUnits
      .map((u) => {
        const badge = u.isGuardian
          ? '👑 Guardian'
          : u.tribeOnly
            ? `⭐ ${TRIBES[u.tribeOnly].name}`
            : `🪙 ${u.cost}`;
        const ab = u.abilities.length ? u.abilities.map((a) => a.toUpperCase()).join(' • ') : 'STANDARD';
        return `
          <div class="codex-card ${u.isGuardian ? 'guardian' : ''}">
            <div class="codex-card-top">
              <span class="codex-name">${u.name}</span>
              <span class="codex-cost">${badge}</span>
            </div>
            <div class="codex-stats">
              <span>❤️ ${u.stats.hp}</span>
              <span>⚔️ ${u.stats.attack}</span>
              <span>🛡️ ${u.stats.defense}</span>
              <span>👟 ${u.stats.move}</span>
              <span>🎯 R${u.stats.range}</span>
            </div>
            <div class="codex-desc">${u.description}</div>
            <div style="font-size:10px;color:#fbbf24;margin-top:4px;font-weight:700">${ab}</div>
          </div>
        `;
      })
      .join('');
  }

  showHotseatHandoff(tribeId: TribeId, turn: number, onReady: () => void): void {
    const t = TRIBES[tribeId];
    document.getElementById('hotseat-crest')!.textContent = '🛡️';
    document.getElementById('hotseat-title')!.innerHTML = `<span style="color:${t.colors.secondary}">${t.name}</span> — Turn ${turn}`;
    document.getElementById('hotseat-sub')!.textContent = `Pass the device to ${t.name} (${t.title}). Fog of War is shielded until you click Begin Turn.`;
    document.getElementById('btn-hotseat-ready')!.textContent = `⚔️ BEGIN ${t.name.toUpperCase()}'S TURN`;
    this.hotseatReadyCb = onReady;
    this.hotseatModal.classList.remove('hidden');
  }

  isModalOpen(): boolean {
    return (
      !this.startScreen.classList.contains('hidden') ||
      !this.techModal.classList.contains('hidden') ||
      !this.upgradeModal.classList.contains('hidden') ||
      !this.hotseatModal.classList.contains('hidden') ||
      !this.codexModal.classList.contains('hidden') ||
      !this.gameoverModal.classList.contains('hidden')
    );
  }

  bindEngine(engine: GameEngine): void {
    this.engine = engine;
    this.selectedTileKey = null;
    this.pendingDisbandUnitId = null;
    this.pendingDemolishTileKey = null;
    this.refresh();
  }

  setSelectedTile(tileKey: string | null, layer: 'unit' | 'board' = 'unit'): void {
    if (this.selectedTileKey !== tileKey) {
      this.pendingDisbandUnitId = null;
      this.pendingDemolishTileKey = null;
    }
    this.selectedTileKey = tileKey;
    this.selectionLayer = layer;
    this.renderInspector();
  }

  showToast(message: string): void {
    const el = document.createElement('div');
    el.className = 'toast';
    el.textContent = message;
    this.toastContainer.appendChild(el);
    setTimeout(() => {
      el.style.opacity = '0';
      el.style.transition = 'opacity 0.3s';
      setTimeout(() => el.remove(), 320);
    }, 2800);
  }

  private buildCombatPreviewRows(preview: CombatPreview, targetName: string): string {
    const extras: string[] = [];
    if (preview.splashTargets.length > 0) extras.push(`💥 Splash +${preview.splashTargets.length}`);
    if (preview.pierceTargets.length > 0) extras.push(`🔱 Pierce +${preview.pierceTargets.length}`);
    if (preview.hellfireTargets.length > 0) extras.push(`🔥 Hellfire +${preview.hellfireTargets.length}`);
    if (preview.knockbackTo) extras.push(`🪨 Knockback`);
    if (preview.knockbackCrush) extras.push(`🪨 Crush +${preview.knockbackCrushDamage}`);
    const totalDmg = preview.attackerDamage + preview.knockbackCrushDamage;

    return `
      <div class="ct-title">⚔️ Attack ${targetName}</div>
      <div class="ct-row">
        <span>Damage:</span>
        <span class="${preview.willKill ? 'ct-lethal' : ''}">-${totalDmg}${preview.knockbackCrush ? ` (${preview.attackerDamage}+${preview.knockbackCrushDamage})` : ''} ${preview.willKill ? '💀 KILL!' : ''}</span>
      </div>
      <div class="ct-row">
        <span>Counter:</span>
        <span class="${preview.willDie ? 'ct-danger' : ''}">${preview.defenderCounter > 0 ? `-${preview.defenderCounter}` : 'None'}${preview.willDie ? ' ⚠️ LETHAL' : ''}</span>
      </div>
      ${preview.defenseMultiplier > 1 ? `<div class="ct-row"><span>Terrain Def:</span><span>${Math.round(preview.defenseMultiplier * 100)}%</span></div>` : ''}
      ${extras.length ? `<div style="margin-top:4px;color:#fde047;font-weight:700">${extras.join(' • ')}</div>` : ''}
    `;
  }

  showCombatTooltip(preview: CombatPreview | null, targetName: string, clientX: number, clientY: number): void {
    if (!preview) {
      this.combatTooltip.classList.add('hidden');
      return;
    }
    this.combatTooltip.innerHTML = this.buildCombatPreviewRows(preview, targetName);
    this.combatTooltip.style.left = `${Math.min(window.innerWidth - 210, clientX + 16)}px`;
    this.combatTooltip.style.top = `${Math.max(12, clientY - 90)}px`;
    this.combatTooltip.classList.remove('hidden');
  }

  showAttackConfirm(preview: CombatPreview | null, targetName: string): void {
    if (!preview) {
      this.attackConfirmBar.classList.add('hidden');
      return;
    }
    this.attackConfirmBar.innerHTML = `
      <div class="acb-info">${this.buildCombatPreviewRows(preview, targetName)}</div>
      <div class="acb-actions">
        <button id="btn-confirm-atk" class="btn-acb-go">⚔️ Attack</button>
        <button id="btn-cancel-atk" class="btn-acb-cancel">✕</button>
      </div>
    `;
    this.attackConfirmBar.classList.remove('hidden');
    document.getElementById('btn-confirm-atk')!.addEventListener('click', () => this.callbacks.onConfirmAttack());
    document.getElementById('btn-cancel-atk')!.addEventListener('click', () => this.callbacks.onCancelAttack());
  }

  refresh(isAiBusy = false, busyReason?: string): void {
    if (!this.engine) return;
    const hp = this.engine.humanPlayer;
    const tribe = TRIBES[this.engine.humanTribe];

    const badge = document.getElementById('tribe-badge')!;
    badge.textContent = `⬡ ${tribe.name}`;
    badge.style.borderColor = tribe.colors.primary;
    badge.style.color = tribe.colors.secondary;

    document.getElementById('hud-turn')!.textContent =
      this.engine.config.mode === 'score' ? `${this.engine.turn}/${this.engine.maxTurns}` : String(this.engine.turn);
    document.getElementById('hud-gold')!.textContent = String(hp.gold);
    document.getElementById('hud-income')!.textContent = `(+${this.engine.getIncome(this.engine.humanTribe)})`;
    document.getElementById('hud-score')!.textContent = String(hp.score);

    const undoBtn = document.getElementById('btn-undo') as HTMLButtonElement;
    undoBtn.disabled = isAiBusy || !this.engine.canUndoMove();

    const readyUnits = this.engine.getPlayerUnits(this.engine.humanTribe).filter((u) => this.engine!.canUnitAct(u));
    const endBtn = document.getElementById('btn-end-turn') as HTMLButtonElement;
    endBtn.disabled = isAiBusy;
    const readySub = document.getElementById('ready-count')!;
    const dockNextBtn = document.getElementById('btn-next-unit-dock') as HTMLButtonElement | null;
    const dockNextSub = document.getElementById('dock-ready-sub');
    const topNextBadge = document.getElementById('top-ready-badge');
    if (topNextBadge) {
      topNextBadge.textContent = !isAiBusy && readyUnits.length > 0 ? `(${readyUnits.length})` : '';
    }
    if (dockNextBtn && dockNextSub) {
      dockNextBtn.disabled = isAiBusy || readyUnits.length === 0;
      if (isAiBusy) {
        dockNextSub.textContent = 'Wait...';
        dockNextBtn.classList.remove('has-ready');
      } else if (readyUnits.length === 0) {
        dockNextSub.textContent = 'All moved ✓';
        dockNextBtn.classList.remove('has-ready');
      } else {
        dockNextSub.textContent = `${readyUnits.length} left [N]`;
        dockNextBtn.classList.add('has-ready');
      }
    }
    if (isAiBusy) {
      readySub.textContent = busyReason || 'Enemy turn...';
      endBtn.classList.remove('all-done');
    } else if (readyUnits.length === 0) {
      readySub.textContent = 'All units acted';
      endBtn.classList.add('all-done');
    } else {
      readySub.textContent = `${readyUnits.length} unit${readyUnits.length > 1 ? 's' : ''} ready`;
      endBtn.classList.remove('all-done');
    }

    this.renderInspector();
    if (!this.techModal.classList.contains('hidden')) this.renderTechTree();
    if (!this.leaderboardPanel.classList.contains('hidden')) this.renderLeaderboard();
    if (!this.bloodPanel.classList.contains('hidden')) this.renderBloodPanel();
    if (!this.logPanel.classList.contains('hidden')) this.renderLog();

    if (!isAiBusy) {
      this.checkPendingUpgradeModal();
    }
    if (this.engine.gameOver) this.renderGameOver();
  }

  private renderLog(): void {
    if (!this.engine) return;
    const rows = document.getElementById('log-rows')!;
    if (this.engine.turnLog.length === 0) {
      rows.innerHTML = `<div class="log-entry">No events yet — explore the realm!</div>`;
      return;
    }
    rows.innerHTML = this.engine.turnLog.map((line) => `<div class="log-entry">${line}</div>`).join('');
  }

  private renderLeaderboard(): void {
    if (!this.engine) return;
    const rows = document.getElementById('leaderboard-rows')!;
    const sorted = [...this.engine.activeTribes].sort((a, b) => this.engine!.players[b].score - this.engine!.players[a].score);
    rows.innerHTML = sorted
      .map((tid) => {
        const p = this.engine!.players[tid];
        const t = TRIBES[tid];
        const cities = this.engine!.getPlayerCities(tid).length;
        return `
          <div class="lb-row ${p.alive ? '' : 'dead'}">
            <span>
              <span class="lb-dot" style="background:${t.colors.primary}"></span>
              <strong>${t.name}</strong>${p.isHuman ? ' (You)' : ''}
            </span>
            <span>🏰 ${cities} • <strong>${p.score}</strong></span>
          </div>
        `;
      })
      .join('');
  }

  private renderInspector(): void {
    if (!this.engine || !this.selectedTileKey) {
      this.inspectorCard.innerHTML = `
        <div class="inspector-empty">
          Click a unit, city, or tile to command your tribe. Drag/WASD to pan • Right-drag/Q/E to rotate • Scroll to zoom • <strong>T</strong> Tech • <strong>Z</strong> Undo.
        </div>
      `;
      return;
    }

    const tile = this.engine.getTile(this.selectedTileKey);
    if (!tile || !this.engine.humanPlayer.explored.has(tile.key)) {
      this.inspectorCard.innerHTML = `<div class="inspector-empty">☁️ Unexplored clouds — move a unit nearby to reveal this hex.</div>`;
      return;
    }

    const visible = this.engine.getVisibleTiles(this.engine.humanTribe);
    const rawUnit = this.engine.getUnitAt(tile.key);
    const unit = rawUnit && this.engine.isUnitVisibleTo(rawUnit, this.engine.humanTribe, visible) ? rawUnit : undefined;
    const city = this.engine.getCityAt(tile.key);

    if (unit && this.selectionLayer === 'unit') {
      this.renderUnitInspector(unit, Boolean(city));
    } else if (city) {
      this.renderCityInspector(city, Boolean(unit));
    } else {
      this.renderTileInspector(tile.key, Boolean(unit));
    }
  }

  private renderUnitInspector(unit: ReturnType<GameEngine['getUnitAt']>, hasCityHere: boolean): void {
    if (!unit || !this.engine) return;
    const def = UNITS[unit.type];
    const stats = this.engine.getEffectiveStats(unit);
    const tribe = TRIBES[unit.ownerId];
    const displayName = unit.isNaval && def.waterName ? def.waterName : def.name;
    const isMine = unit.ownerId === this.engine.humanTribe;
    const canHeal = isMine && !unit.hasMoved && !unit.hasAttacked && !unit.justTrained && unit.hp < unit.maxHp;
    const healableAllies = isMine && def.abilities.includes('heal_aura') ? this.engine.getHealableAllies(unit) : [];
    const canAura =
      isMine &&
      !unit.hasAttacked &&
      !unit.justTrained &&
      def.abilities.includes('heal_aura') &&
      (healableAllies.length > 0 || unit.hp < unit.maxHp);
    const disbandCheck = isMine ? this.engine.canDisbandUnit(this.engine.humanTribe, unit.id) : { ok: false, refund: 0 };

    const boardLabel = hasCityHere ? '🏰 City' : '⬡ Board';
    const tabsHtml = `<div class="insp-tabs">
         <button class="insp-tab active" data-layer="unit">⚔️ Unit</button>
         <button class="insp-tab" data-layer="board">${boardLabel}</button>
       </div>`;

    const actions: string[] = [];
    if (canAura) {
      actions.push(`
        <button class="action-card unique-unit-card" id="btn-heal-aura">
          <div class="ac-top"><span>✨ Heal Aura</span><span class="ac-cost">AoE</span></div>
          <div class="ac-desc">Mend ${healableAllies.length} adj. ally (+8 HP)</div>
        </button>
      `);
    }
    if (canHeal) {
      actions.push(`
        <button class="action-card" id="btn-heal-unit">
          <div class="ac-top"><span>💚 Rest & Heal</span><span class="ac-cost">Free</span></div>
          <div class="ac-desc">Recover HP this turn</div>
        </button>
      `);
    }
    if (disbandCheck.ok) {
      const armed = this.pendingDisbandUnitId === unit.id;
      actions.push(`
        <button class="action-card danger-card" id="btn-disband-unit">
          <div class="ac-top"><span>${armed ? '⚠️ Confirm Disband' : '🗑️ Disband'}</span><span class="ac-cost">+${disbandCheck.refund}🪙</span></div>
          <div class="ac-desc">${armed ? 'Click again to remove unit' : 'Free pop cap & refund gold'}</div>
        </button>
      `);
    }

    this.inspectorCard.innerHTML = `
      <div class="insp-header">
        <div class="insp-title">
          <span style="color:${tribe.colors.secondary}">${def.isGuardian ? '👑 ' : def.tribeOnly ? '⭐ ' : ''}${displayName}</span>
          ${unit.veteran ? '<span class="chip" style="color:#facc15">★ VETERAN</span>' : ''}
          <span class="chip" style="border-color:${tribe.colors.primary}">${tribe.name}</span>
        </div>
        ${tabsHtml}
      </div>
      <div class="stat-chips">
        <span class="chip">❤️ ${unit.hp}/${unit.maxHp}</span>
        <span class="chip">⚔️ ATK ${stats.attack}</span>
        <span class="chip">🛡️ DEF ${stats.defense}</span>
        <span class="chip">↩️ CTR ${stats.counter}</span>
        <span class="chip">👟 MV ${stats.move}</span>
        <span class="chip">🎯 RNG ${stats.range}</span>
        <span class="chip">👁️ SGT ${stats.sight}</span>
        <span class="chip">💀 Kills ${unit.kills}/3</span>
        ${def.abilities.map((a) => `<span class="chip chip-ability">${a.replace('_', ' ')}</span>`).join('')}
      </div>
      <div class="action-strip">
        ${actions.length ? actions.join('') : `<div class="inspector-empty" style="padding:2px 0">${def.description}</div>`}
      </div>
    `;

    this.bindInspectorTabs();
    document.getElementById('btn-heal-unit')?.addEventListener('click', () => this.callbacks.onHealUnit(unit.id));
    document.getElementById('btn-heal-aura')?.addEventListener('click', () => this.callbacks.onCastHealAura(unit.id));
    document.getElementById('btn-disband-unit')?.addEventListener('click', () => {
      if (this.pendingDisbandUnitId !== unit.id) {
        sound.click();
        this.pendingDisbandUnitId = unit.id;
        this.renderInspector();
      } else {
        this.pendingDisbandUnitId = null;
        this.callbacks.onDisbandUnit(unit.id);
      }
    });
  }

  private renderCityInspector(city: NonNullable<ReturnType<GameEngine['getCityAt']>>, hasUnitHere: boolean): void {
    if (!this.engine) return;
    const isMine = city.ownerId === this.engine.humanTribe;
    const ownerLabel = city.ownerId ? TRIBES[city.ownerId].name : 'Neutral Village';
    const ownerColor = city.ownerId ? TRIBES[city.ownerId].colors.secondary : '#94a3b8';
    const pop = this.engine.getCityPopCount(city.id);
    const popCap = this.engine.getCityPopCap(city);

    const tabsHtml = hasUnitHere
      ? `<div class="insp-tabs">
           <button class="insp-tab" data-layer="unit">⚔️ Unit</button>
           <button class="insp-tab active" data-layer="board">🏰 City</button>
         </div>`
      : '';

    let actionsHtml = '';
    if (isMine) {
      const canWall = this.engine.humanPlayer.techs.has('city_wall') && !city.hasWall;
      const wallBtn = canWall
        ? `<button class="action-card" id="btn-build-wall" ${this.engine.humanPlayer.gold < 6 ? 'disabled' : ''}>
             <div class="ac-top"><span>🏰 City Wall</span><span class="ac-cost">6🪙</span></div>
             <div class="ac-desc">+60% Def & +1 Dev</div>
           </button>`
        : '';

      const unitCards = TRAINABLE_UNITS.map((uType) => {
        const def = UNITS[uType];
        if (def.tribeOnly && def.tribeOnly !== this.engine!.humanTribe) return '';
        const unlocked = !def.tech || this.engine!.humanPlayer.techs.has(def.tech);
        if (!unlocked) return '';
        const check = this.engine!.canTrainUnit(this.engine!.humanTribe, city.id, uType);
        const label = def.tribeOnly ? `⭐ ${def.id === 'turtle_ship' ? 'Turtle Ship' : def.name}` : def.name;
        return `
          <button class="action-card train-btn ${def.tribeOnly ? 'unique-unit-card' : ''}" data-unit="${uType}" ${check.ok ? '' : 'disabled'}>
            <div class="ac-top"><span>${label}</span><span class="ac-cost">${def.cost}🪙</span></div>
            <div class="ac-desc">${check.ok ? `ATK ${def.stats.attack} • DEF ${def.stats.defense} • HP ${def.stats.hp}` : check.reason}</div>
          </button>
        `;
      }).join('');

      actionsHtml = `<div class="action-strip">${wallBtn}${unitCards}</div>`;
    } else {
      actionsHtml = `<div class="inspector-empty">Move a unit onto this ${city.ownerId ? 'enemy city' : 'neutral village'} and hold for 1 turn to capture it!</div>`;
    }

    this.inspectorCard.innerHTML = `
      <div class="insp-header">
        <div class="insp-title">
          <span style="color:${ownerColor}">🏰 ${city.isCapital ? '★ ' : ''}${city.name}</span>
          <span class="chip">${ownerLabel}</span>
          ${city.hasWall ? '<span class="chip" style="color:#7dd3fc">🛡️ Walled</span>' : ''}
          ${city.ownerId && !city.isCapital && city.connectedToCapital ? '<span class="chip" style="color:#4ade80">🔗 Trade Linked</span>' : ''}
        </div>
        ${tabsHtml}
      </div>
      <div class="stat-chips">
        <span class="chip">⭐ Level ${city.level}</span>
        <span class="chip">📈 Dev ${city.devPoints}/${city.devNeeded}</span>
        ${city.ownerId ? `<span class="chip">👥 Pop ${pop}/${popCap}</span>` : ''}
        ${city.ownerId ? `<span class="chip">🪙 +${(city.isCapital ? 1 : 0) + city.level + city.goldBonus}/turn</span>` : ''}
      </div>
      ${actionsHtml}
    `;

    this.bindInspectorTabs();
    document.getElementById('btn-build-wall')?.addEventListener('click', () => this.callbacks.onBuildWall(city.id));
    this.inspectorCard.querySelectorAll<HTMLButtonElement>('.train-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.callbacks.onTrain(city.id, btn.dataset.unit as UnitTypeId));
    });
  }

  private renderTileInspector(tileKey: string, hasUnitHere = false): void {
    if (!this.engine) return;
    const tile = this.engine.getTile(tileKey)!;
    const ownerCity = tile.ownerCityId ? this.engine.cities.get(tile.ownerCityId) : null;
    const isMyTerritory = ownerCity?.ownerId === this.engine.humanTribe;
    const terrainLabel = tile.terrain.charAt(0).toUpperCase() + tile.terrain.slice(1);
    const defBonus = tile.terrain === 'mountain' ? '+40% Def • +1 Sight' : tile.terrain === 'forest' ? '+20% Def' : 'Standard';
    const isVisible = this.engine.getVisibleTiles(this.engine.humanTribe).has(tileKey);

    const buttons: string[] = [];

    if (isMyTerritory && tile.resource) {
      const resInfo = RESOURCE_INFO[tile.resource];
      const check = this.engine.canHarvest(this.engine.humanTribe, tileKey);
      buttons.push(`
        <button class="action-card" id="btn-harvest" ${check.ok ? '' : 'disabled'}>
          <div class="ac-top"><span>${resInfo.icon} Harvest ${resInfo.name}</span><span class="ac-cost">${check.cost}🪙</span></div>
          <div class="ac-desc">${check.ok ? '+1 Dev to ' + ownerCity!.name : check.reason}</div>
        </button>
      `);
    }

    if ((tile.terrain === 'plain' || tile.terrain === 'forest') && !tile.hasRoad) {
      const roadCheck = this.engine.canBuildRoad(this.engine.humanTribe, tileKey);
      if (roadCheck.ok || roadCheck.reason === 'Need 3 Gold') {
        buttons.push(`
          <button class="action-card" id="btn-road" ${roadCheck.ok ? '' : 'disabled'}>
            <div class="ac-top"><span>🛣️ Build Road</span><span class="ac-cost">${roadCheck.cost}🪙</span></div>
            <div class="ac-desc">${roadCheck.ok ? '2x Move & Trade Routes' : roadCheck.reason}</div>
          </button>
        `);
      }
    }

    if (isMyTerritory && !tile.building) {
      for (const bType of Object.keys(BUILDINGS) as BuildingType[]) {
        const bDef = BUILDINGS[bType];
        if (!bDef.allowedTerrains.includes(tile.terrain)) continue;
        if (!this.engine.humanPlayer.techs.has(bDef.tech)) continue;
        const check = this.engine.canBuild(this.engine.humanTribe, tileKey, bType);
        buttons.push(`
          <button class="action-card build-btn" data-building="${bType}" ${check.ok ? '' : 'disabled'}>
            <div class="ac-top"><span>🏗️ ${bDef.name}</span><span class="ac-cost">${bDef.cost}🪙</span></div>
            <div class="ac-desc">${check.ok ? `+${check.devGain} Dev to ${ownerCity!.name}` : check.reason}</div>
          </button>
        `);
      }
    }

    if (isMyTerritory && tile.building) {
      const armed = this.pendingDemolishTileKey === tileKey;
      buttons.push(`
        <button class="action-card danger-card" id="btn-demolish">
          <div class="ac-top"><span>${armed ? '⚠️ Confirm Clear' : '🔨 Clear Building'}</span><span class="ac-cost">Free</span></div>
          <div class="ac-desc">${armed ? 'Click again to clear tile' : `Remove ${BUILDINGS[tile.building].name}`}</div>
        </button>
      `);
    }

    const resBadge = tile.resource ? `<span class="chip">${RESOURCE_INFO[tile.resource].icon} ${RESOURCE_INFO[tile.resource].name}</span>` : '';
    const bldBadge = tile.building ? `<span class="chip" style="color:#4ade80">🏗️ ${BUILDINGS[tile.building].name}</span>` : '';
    const roadBadge = tile.hasRoad ? `<span class="chip" style="color:#e7d5b8">🛣️ Road</span>` : '';
    const ruinBadge = tile.hasRuins ? `<span class="chip" style="color:#fde047">✨ Ancient Ruins</span>` : '';
    const fogBadge = !isVisible ? `<span class="chip" style="color:#94a3b8">🌫️ Shrouded (No Sight)</span>` : '';

    const tabsHtml = hasUnitHere
      ? `<div class="insp-tabs">
           <button class="insp-tab" data-layer="unit">⚔️ Unit</button>
           <button class="insp-tab active" data-layer="board">⬡ Board</button>
         </div>`
      : '';

    this.inspectorCard.innerHTML = `
      <div class="insp-header">
        <div class="insp-title">
          <span>⬡ ${terrainLabel}</span>
          <span class="chip">${defBonus}</span>
          ${
            ownerCity
              ? `<span class="chip" style="border-color:#facc15;background:rgba(250,204,21,0.16);color:#fef08a;font-weight:800">🏰 ${ownerCity.isCapital ? '★ ' : ''}${ownerCity.name} (Lv ${ownerCity.level} • Dev ${ownerCity.devPoints}/${ownerCity.devNeeded})</span>`
              : '<span class="chip">Wilderness</span>'
          }
        </div>
        ${tabsHtml}
      </div>
      <div class="stat-chips">${resBadge}${bldBadge}${roadBadge}${ruinBadge}${fogBadge}</div>
      ${
        buttons.length > 0
          ? `<div class="action-strip">${buttons.join('')}</div>`
          : `<div class="inspector-empty">${
              isMyTerritory
                ? tile.resource
                  ? `Research ${TECHS[tile.resource as TechId]?.name ?? 'tech'} to harvest this resource, or unlock buildings in the Tech Tree.`
                  : 'Research building techs in the Tech Tree to develop this tile.'
                : 'Capture nearby cities or expand borders to develop this tile.'
            }</div>`
      }
    `;

    this.bindInspectorTabs();
    document.getElementById('btn-harvest')?.addEventListener('click', () => this.callbacks.onHarvest(tileKey));
    document.getElementById('btn-road')?.addEventListener('click', () => this.callbacks.onBuildRoad(tileKey));
    document.getElementById('btn-demolish')?.addEventListener('click', () => {
      if (this.pendingDemolishTileKey !== tileKey) {
        sound.click();
        this.pendingDemolishTileKey = tileKey;
        this.renderInspector();
      } else {
        this.pendingDemolishTileKey = null;
        this.callbacks.onDestroyBuilding(tileKey);
      }
    });
    this.inspectorCard.querySelectorAll<HTMLButtonElement>('.build-btn').forEach((btn) => {
      btn.addEventListener('click', () => this.callbacks.onBuild(tileKey, btn.dataset.building as BuildingType));
    });
  }

  private bindInspectorTabs(): void {
    this.inspectorCard.querySelectorAll<HTMLButtonElement>('.insp-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.click();
        this.callbacks.onSelectLayer(btn.dataset.layer as 'unit' | 'board');
      });
    });
  }

  private renderTechTree(): void {
    if (!this.engine) return;
    const p = this.engine.humanPlayer;
    document.getElementById('tech-gold')!.textContent = String(p.gold);
    document.getElementById('tech-income')!.textContent = `+${this.engine.getIncome(this.engine.humanTribe)}`;
    document.getElementById('tech-score')!.textContent = String(p.score);
    document.getElementById('tech-turn')!.textContent = String(this.engine.turn);

    const grid = document.getElementById('tech-tree-grid')!;
    grid.innerHTML = '';

    const coords = {
      root: { x: 64, y: 112 },
      u1: { x: 182, y: 54 },
      u2: { x: 298, y: 54 },
      l1: { x: 182, y: 168 },
      l2: { x: 298, y: 168 },
      mastery: { x: 416, y: 112 },
    };

    for (const band of TECH_BANDS) {
      const bandEl = document.createElement('div');
      bandEl.className = 'research-band';

      const lineColor = (from: TechId, to: TechId) =>
        p.techs.has(from) && p.techs.has(to) ? '#38bdf8' : p.techs.has(from) ? '#648599' : '#334b57';

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'research-lines');
      svg.setAttribute('viewBox', '0 0 480 224');
      svg.setAttribute('preserveAspectRatio', 'none');

      const paths: Array<{ d: string; color: string }> = [
        { d: `M ${coords.root.x} ${coords.root.y} L 118 112 L 138 ${coords.u1.y} L ${coords.u1.x} ${coords.u1.y}`, color: lineColor(band.root, band.upper[0]) },
        { d: `M ${coords.root.x} ${coords.root.y} L 118 112 L 138 ${coords.l1.y} L ${coords.l1.x} ${coords.l1.y}`, color: lineColor(band.root, band.lower[0]) },
        { d: `M ${coords.u1.x} ${coords.u1.y} L ${coords.u2.x} ${coords.u2.y}`, color: lineColor(band.upper[0], band.upper[1]) },
        { d: `M ${coords.l1.x} ${coords.l1.y} L ${coords.l2.x} ${coords.l2.y}`, color: lineColor(band.lower[0], band.lower[1]) },
        { d: `M ${coords.u2.x} ${coords.u2.y} L 346 ${coords.u2.y} L 366 112 L ${coords.mastery.x} ${coords.mastery.y}`, color: lineColor(band.upper[1], band.mastery) },
        { d: `M ${coords.l2.x} ${coords.l2.y} L 346 ${coords.l2.y} L 366 112 L ${coords.mastery.x} ${coords.mastery.y}`, color: lineColor(band.lower[1], band.mastery) },
      ];

      for (const seg of paths) {
        const pathEl = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        pathEl.setAttribute('d', seg.d);
        pathEl.setAttribute('fill', 'none');
        pathEl.setAttribute('stroke', seg.color);
        pathEl.setAttribute('stroke-width', seg.color === '#38bdf8' ? '3.5' : '2.8');
        pathEl.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(pathEl);
      }
      bandEl.appendChild(svg);

      const placements: Array<{ id: TechId; x: number; y: number }> = [
        { id: band.root, ...coords.root },
        { id: band.upper[0], ...coords.u1 },
        { id: band.upper[1], ...coords.u2 },
        { id: band.lower[0], ...coords.l1 },
        { id: band.lower[1], ...coords.l2 },
        { id: band.mastery, ...coords.mastery },
      ];

      for (const item of placements) {
        const tech = TECHS[item.id];
        const owned = p.techs.has(item.id);
        const prereqMet = this.engine.hasTechPrereqs(this.engine.humanTribe, item.id);
        const cost = this.engine.getTechCost(this.engine.humanTribe, item.id);
        const affordable = p.gold >= cost;

        const stateCls = owned ? 'owned' : prereqMet ? (affordable ? 'available' : 'available cant-afford') : 'locked';

        const btn = document.createElement('button');
        btn.className = `hex-node ${stateCls}`;
        btn.style.left = `${(item.x / 480) * 100}%`;
        btn.style.top = `${(item.y / 224) * 100}%`;

        if (!owned && prereqMet) {
          btn.innerHTML = `
            <div class="hex-border">
              <div class="hex-inner"><span class="hex-icon">${tech.icon}</span></div>
            </div>
            <div class="hex-ribbon">
              <span class="hex-ribbon-name">${tech.name}</span>
              <span class="hex-ribbon-cost">🪙 ${cost}</span>
            </div>
          `;
        } else if (owned) {
          btn.innerHTML = `
            <div class="hex-border">
              <div class="hex-inner"><span class="hex-icon">${tech.icon}</span></div>
            </div>
            <div class="hex-label">${tech.name}</div>
          `;
        } else {
          btn.innerHTML = `
            <div class="hex-border">
              <div class="hex-inner"><span class="hex-icon">${tech.icon}</span></div>
            </div>
            <div class="hex-label">${tech.name}</div>
            <div class="hex-subcost">🪙 ${cost}</div>
          `;
        }

        btn.addEventListener('click', () => {
          sound.click();
          this.openTechDetail(item.id);
        });
        bandEl.appendChild(btn);
      }

      grid.appendChild(bandEl);
    }
  }

  private openTechDetail(techId: TechId): void {
    if (!this.engine) return;
    const p = this.engine.humanPlayer;
    const tech = TECHS[techId];
    const owned = p.techs.has(techId);
    const prereqMet = this.engine.hasTechPrereqs(this.engine.humanTribe, techId);
    const cost = this.engine.getTechCost(this.engine.humanTribe, techId);
    const canBuy = !owned && prereqMet && p.gold >= cost;

    const missing = tech.prereqs.filter((r) => !p.techs.has(r)).map((r) => TECHS[r].name);
    const hexState = owned ? 'owned' : prereqMet ? 'available' : 'locked';

    this.techDetailCard.innerHTML = `
      <div class="td-hex-wrap">
        <div class="hex-node ${hexState}" style="position:static;transform:none;pointer-events:none">
          <div class="hex-border">
            <div class="hex-inner"><span class="hex-icon">${tech.icon}</span></div>
          </div>
        </div>
      </div>
      <h3 class="td-title">${tech.name}</h3>
      <p class="td-desc">${tech.description}</p>
      ${missing.length ? `<div class="td-req">🔒 Requires: ${missing.join(' + ')}</div>` : ''}
      <div class="td-actions">
        <button id="btn-td-close" class="btn-td-close">Close</button>
        ${
          owned
            ? `<button class="btn-td-research" disabled>✓ Researched</button>`
            : `<button id="btn-td-buy" class="btn-td-research" ${canBuy ? '' : 'disabled'}>Research 🪙 ${cost}</button>`
        }
      </div>
    `;

    this.techDetailOverlay.classList.remove('hidden');

    document.getElementById('btn-td-close')!.addEventListener('click', () => {
      sound.click();
      this.techDetailOverlay.classList.add('hidden');
    });

    document.getElementById('btn-td-buy')?.addEventListener('click', () => {
      this.callbacks.onResearch(techId);
      this.techDetailOverlay.classList.add('hidden');
    });
  }

  private checkPendingUpgradeModal(): void {
    if (!this.engine || this.engine.gameOver) return;
    const choice = this.engine.getNextPendingUpgrade(this.engine.humanTribe);
    if (!choice) {
      this.upgradeModal.classList.add('hidden');
      return;
    }

    const city = this.engine.cities.get(choice.cityId)!;
    document.getElementById('upgrade-title')!.textContent = choice.isGuardian
      ? `👑 ${city.name} Level ${choice.level} — CHOOSE YOUR GUARDIAN!`
      : `🏰 ${city.name} reached Level ${choice.level}!`;
    document.getElementById('upgrade-sub')!.textContent = choice.isGuardian
      ? 'Select which legendary tribe Guardian to summon into battle:'
      : 'Choose a development reward for this city:';

    const opts = document.getElementById('upgrade-options')!;
    const cardCls = choice.isGuardian ? 'upgrade-card guardian-card' : 'upgrade-card';
    opts.innerHTML = `
      <button class="${cardCls}" data-opt="${choice.optionA.id}">
        <div class="uc-icon">${choice.optionA.icon}</div>
        <div class="uc-label">${choice.optionA.label}</div>
        <div class="uc-desc">${choice.optionA.desc}</div>
      </button>
      <button class="${cardCls}" data-opt="${choice.optionB.id}">
        <div class="uc-icon">${choice.optionB.icon}</div>
        <div class="uc-label">${choice.optionB.label}</div>
        <div class="uc-desc">${choice.optionB.desc}</div>
      </button>
    `;

    opts.querySelectorAll<HTMLButtonElement>('.upgrade-card').forEach((btn) => {
      btn.addEventListener('click', () => this.callbacks.onApplyUpgrade(choice.cityId, btn.dataset.opt!));
    });

    this.upgradeModal.classList.remove('hidden');
  }

  private renderGameOver(): void {
    if (!this.engine) return;
    const isWin = this.engine.winner === this.engine.humanTribe;
    document.getElementById('gameover-icon')!.textContent = isWin ? '🏆' : '💀';
    document.getElementById('gameover-title')!.textContent = isWin ? 'GLORIOUS VICTORY!' : 'DEFEAT';
    document.getElementById('gameover-msg')!.textContent = isWin
      ? `${TRIBES[this.engine.humanTribe].name} reigns supreme on Turn ${this.engine.turn}!`
      : `${this.engine.winner ? TRIBES[this.engine.winner].name : 'Rivals'} claimed the realm.`;

    const standings = document.getElementById('gameover-standings')!;
    const sorted = [...this.engine.activeTribes].sort((a, b) => this.engine!.players[b].score - this.engine!.players[a].score);
    standings.innerHTML = sorted
      .map((tid, idx) => {
        const p = this.engine!.players[tid];
        const t = TRIBES[tid];
        return `
          <div class="lb-row ${p.alive ? '' : 'dead'}">
            <span>#${idx + 1} <span class="lb-dot" style="background:${t.colors.primary}"></span><strong>${t.name}</strong>${p.isHuman ? ' (You)' : ''}</span>
            <span><strong>${p.score} pts</strong></span>
          </div>
        `;
      })
      .join('');

    this.gameoverModal.classList.remove('hidden');
    this.initReplayPlayer();
  }

  private initReplayPlayer(): void {
    if (!this.engine) return;
    const hist = this.engine.replayHistory;
    const box = document.getElementById('replay-box')!;
    if (!hist || hist.length === 0) {
      box.classList.add('hidden');
      return;
    }
    box.classList.remove('hidden');
    const slider = document.getElementById('replay-slider') as HTMLInputElement;
    slider.min = '0';
    slider.max = String(Math.max(0, hist.length - 1));
    this.replayFrameIdx = 0;
    slider.value = '0';
    this.drawReplayFrame(0);
    if (hist.length > 1) this.startReplay();
  }

  private startReplay(): void {
    if (!this.engine || this.engine.replayHistory.length <= 1) return;
    this.stopReplay();
    document.getElementById('btn-replay-toggle')!.textContent = '⏸ Pause';
    this.replayTimerId = window.setInterval(() => {
      if (!this.engine) return;
      const len = this.engine.replayHistory.length;
      this.replayFrameIdx = (this.replayFrameIdx + 1) % len;
      (document.getElementById('replay-slider') as HTMLInputElement).value = String(this.replayFrameIdx);
      this.drawReplayFrame(this.replayFrameIdx);
    }, 650);
  }

  private stopReplay(): void {
    if (this.replayTimerId !== null) {
      window.clearInterval(this.replayTimerId);
      this.replayTimerId = null;
    }
    const btn = document.getElementById('btn-replay-toggle');
    if (btn) btn.textContent = '▶ Play';
  }

  private drawReplayFrame(idx: number): void {
    if (!this.engine) return;
    const snap = this.engine.replayHistory[idx];
    if (!snap) return;
    document.getElementById('replay-turn-label')!.textContent = `Turn ${snap.turn} / ${this.engine.turn}`;

    const canvas = document.getElementById('replay-canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c2747';
    ctx.fillRect(0, 0, w, h);

    const maxSpan = this.engine.radius * 1.9 * 1.05 + 1.5;
    const scale = (w * 0.45) / Math.max(1, maxSpan);
    const cx = w / 2;
    const cy = h / 2;

    for (const t of this.engine.tiles.values()) {
      const wp = hexToWorld(t.q, t.r);
      const sx = cx + wp.x * scale;
      const sy = cy + wp.z * scale;
      ctx.fillStyle =
        t.terrain === 'ocean'
          ? '#0f3057'
          : t.terrain === 'water'
            ? '#1d5b8c'
            : t.terrain === 'mountain'
              ? '#64748b'
              : t.terrain === 'forest'
                ? '#2f6f3e'
                : '#5a9e50';
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(2.6, scale * 0.92), 0, Math.PI * 2);
      ctx.fill();
    }

    for (const c of snap.cities) {
      const wp = hexToWorld(c.q, c.r);
      const sx = cx + wp.x * scale;
      const sy = cy + wp.z * scale;
      ctx.fillStyle = c.ownerId ? TRIBES[c.ownerId].colors.primary : '#cbd5e1';
      ctx.strokeStyle = c.isCapital ? '#fde047' : '#ffffff';
      ctx.lineWidth = c.isCapital ? 2.2 : 1.2;
      ctx.beginPath();
      ctx.arc(sx, sy, Math.max(4.5, scale * 1.15), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    for (const u of snap.units) {
      const wp = hexToWorld(u.q, u.r);
      const sx = cx + wp.x * scale;
      const sy = cy + wp.z * scale;
      ctx.fillStyle = TRIBES[u.ownerId].colors.secondary;
      ctx.fillRect(sx - 2.5, sy - 2.5, 5, 5);
    }
  }
}
