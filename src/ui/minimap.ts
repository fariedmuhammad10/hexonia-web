import { TRIBES } from '../game/data';
import { GameEngine } from '../game/engine';
import { HEX_SIZE, hexToWorld } from '../game/hex';

export class Minimap {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private engine: GameEngine | null = null;
  private camX = 0;
  private camZ = 0;
  private scale = 4;
  private isPointerDown = false;
  private onJump: (worldX: number, worldZ: number) => void;

  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;

  constructor(canvas: HTMLCanvasElement, onJump: (worldX: number, worldZ: number) => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onJump = onJump;

    const handlePointer = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      // Scale CSS pixels to internal canvas resolution (fixes mobile 104px vs 164px offset!)
      const scaleX = this.canvas.width / rect.width;
      const scaleY = this.canvas.height / rect.height;
      const mx = (e.clientX - rect.left) * scaleX;
      const my = (e.clientY - rect.top) * scaleY;
      const wx = (mx - this.canvas.width / 2) / this.scale;
      const wz = (my - this.canvas.height / 2) / this.scale;
      this.onJump(wx, wz);
    };

    this.onPointerDownBound = (e: PointerEvent) => {
      this.isPointerDown = true;
      handlePointer(e);
    };
    this.onPointerMoveBound = (e: PointerEvent) => {
      if (this.isPointerDown) handlePointer(e);
    };
    this.onPointerUpBound = () => {
      this.isPointerDown = false;
    };

    this.canvas.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    window.addEventListener('pointercancel', this.onPointerUpBound);
  }

  dispose(): void {
    this.canvas.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    window.removeEventListener('pointercancel', this.onPointerUpBound);
  }

  setEngine(engine: GameEngine): void {
    this.engine = engine;
    const worldRadius = (engine.radius + 1.2) * HEX_SIZE * 1.75;
    this.scale = (this.canvas.width * 0.48) / worldRadius;
    this.render();
  }

  setCameraPos(x: number, z: number): void {
    this.camX = x;
    this.camZ = z;
    this.render();
  }

  render(): void {
    if (!this.engine) return;
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    const cx = w / 2;
    const cy = h / 2;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0c3b59';
    ctx.fillRect(0, 0, w, h);

    const explored = this.engine.humanPlayer.explored;
    const visible = this.engine.getVisibleTiles(this.engine.humanTribe);
    const hexR = Math.max(2.6, HEX_SIZE * this.scale * 0.98);

    // Draw hexes
    for (const tile of this.engine.tiles.values()) {
      const p = hexToWorld(tile.q, tile.r);
      const sx = cx + p.x * this.scale;
      const sy = cy + p.z * this.scale;

      if (!explored.has(tile.key)) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.22)';
      } else if (tile.terrain === 'ocean') {
        ctx.fillStyle = '#156594';
      } else if (tile.terrain === 'water') {
        ctx.fillStyle = '#29a3d6';
      } else if (tile.ownerCityId && this.engine.cities.get(tile.ownerCityId)?.ownerId) {
        const owner = this.engine.cities.get(tile.ownerCityId)!.ownerId!;
        ctx.fillStyle = TRIBES[owner].colors.primary;
      } else if (tile.terrain === 'mountain') {
        ctx.fillStyle = '#8d99ae';
      } else if (tile.terrain === 'forest') {
        ctx.fillStyle = '#3d8b40';
      } else {
        ctx.fillStyle = TRIBES[tile.biome].colors.plain;
      }

      ctx.beginPath();
      ctx.arc(sx, sy, hexR, 0, Math.PI * 2);
      ctx.fill();

      // Subtle shroud overlay for explored-but-not-currently-visible tiles
      if (explored.has(tile.key) && !visible.has(tile.key)) {
        ctx.fillStyle = 'rgba(8, 22, 38, 0.36)';
        ctx.beginPath();
        ctx.arc(sx, sy, hexR, 0, Math.PI * 2);
        ctx.fill();
      }

      if (tile.hasRoad && explored.has(tile.key)) {
        ctx.fillStyle = '#e7d5b8';
        ctx.fillRect(sx - 1.2, sy - 1.2, 2.4, 2.4);
      }
    }

    // Draw Cities
    for (const city of this.engine.cities.values()) {
      if (!explored.has(city.tileKey)) continue;
      const p = hexToWorld(city.q, city.r);
      const sx = cx + p.x * this.scale;
      const sy = cy + p.z * this.scale;
      ctx.fillStyle = city.ownerId ? TRIBES[city.ownerId].colors.accent : '#ffffff';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 1.5;
      const sz = city.isCapital ? 4.4 : 3.2;
      ctx.fillRect(sx - sz, sy - sz, sz * 2, sz * 2);
      ctx.strokeRect(sx - sz, sy - sz, sz * 2, sz * 2);
    }

    // Draw Units (respects 2-layer Active Vision + Assassin Stealth!)
    for (const unit of this.engine.units.values()) {
      if (!this.engine.isUnitVisibleTo(unit, this.engine.humanTribe, visible)) continue;
      const p = hexToWorld(unit.q, unit.r);
      const sx = cx + p.x * this.scale;
      const sy = cy + p.z * this.scale;
      ctx.fillStyle = unit.ownerId === this.engine.humanTribe ? '#ffffff' : '#ef4444';
      ctx.beginPath();
      ctx.arc(sx, sy, 2.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Camera viewport reticle
    const vx = cx + this.camX * this.scale;
    const vy = cy + this.camZ * this.scale;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 1.8;
    ctx.strokeRect(vx - 16, vy - 12, 32, 24);
  }
}
