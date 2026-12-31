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

  constructor(canvas: HTMLCanvasElement, onJump: (worldX: number, worldZ: number) => void) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d')!;
    this.onJump = onJump;

    const handlePointer = (e: PointerEvent) => {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const wx = (mx - this.canvas.width / 2) / this.scale;
      const wz = (my - this.canvas.height / 2) / this.scale;
      this.onJump(wx, wz);
    };

    this.canvas.addEventListener('pointerdown', (e) => {
      this.isPointerDown = true;
      handlePointer(e);
    });
    window.addEventListener('pointermove', (e) => {
      if (this.isPointerDown) handlePointer(e);
    });
    window.addEventListener('pointerup', () => {
      this.isPointerDown = false;
    });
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
    const hexR = Math.max(2.6, HEX_SIZE * this.scale * 0.98);

    // Draw hexes
    for (const tile of this.engine.tiles.values()) {
      const p = hexToWorld(tile.q, tile.r);
      const sx = cx + p.x * this.scale;
      const sy = cy + p.z * this.scale;

      if (!explored.has(tile.key)) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.25)';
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

    // Draw Units
    for (const unit of this.engine.units.values()) {
      if (!explored.has(unit.tileKey)) continue;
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
