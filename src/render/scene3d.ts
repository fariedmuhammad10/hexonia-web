import * as THREE from 'three';
import { TRIBES, UNITS } from '../game/data';
import { GameEngine } from '../game/engine';
import { getHellfireTiles, HEX_SIZE, hexCorners, hexKey, hexNeighbors, hexToWorld } from '../game/hex';
import { BuildingType, City, GameEvent, ResourceType, Tile, TribeId, Unit } from '../game/types';
import { createDetailedUnitMesh, UnitAnimParts } from './unitModels';

interface FloatingText {
  el: HTMLDivElement;
  worldPos: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
}

interface MoveAnim {
  unitId: string;
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  duration: number;
}

interface LungeAnim {
  unitId: string;
  origin: THREE.Vector3;
  toward: THREE.Vector3;
  t: number;
  duration: number;
}

interface ProjectileAnim {
  mesh: THREE.Mesh;
  from: THREE.Vector3;
  to: THREE.Vector3;
  arcHeight: number;
  t: number;
  duration: number;
}

interface RingWaveAnim {
  mesh: THREE.Mesh;
  age: number;
  maxAge: number;
  maxScale: number;
}

export class Scene3D {
  private container: HTMLElement;
  private labelLayer: HTMLDivElement;
  private engine: GameEngine;

  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;

  private worldGroup = new THREE.Group();
  private tileGroup = new THREE.Group();
  private skirtGroup = new THREE.Group();
  private roadGroup = new THREE.Group();
  private borderGroup = new THREE.Group();
  private propGroup = new THREE.Group();
  private cityGroup = new THREE.Group();
  private unitGroup = new THREE.Group();
  private fogGroup = new THREE.Group();
  private highlightGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private terrainBuiltForEngine: GameEngine | null = null;
  private tilePropSignature = new Map<string, string>();
  private tilePropObjects = new Map<string, THREE.Object3D>();

  private tileMeshes = new Map<string, THREE.Mesh>();
  private unitMeshes = new Map<string, THREE.Group>();
  private unitAnims: UnitAnimParts[] = [];
  private unitFacings = new Map<string, number>();
  private fogMeshes = new Map<string, THREE.Group>();
  private spinningBlades: THREE.Object3D[] = [];
  private swayingTrees: Array<{ obj: THREE.Object3D; phase: number }> = [];
  private foamRings: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  private ambientBirds: Array<{ root: THREE.Group; wingL: THREE.Mesh; wingR: THREE.Mesh; angle: number; radius: number; height: number; speed: number }> = [];
  private ambientMotes: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];
  private hoveringObjects: Array<{ obj: THREE.Object3D; baseY: number; phase: number; amp: number }> = [];

  private cityLabels = new Map<string, HTMLDivElement>();
  private unitLabels = new Map<string, HTMLDivElement>();
  private floatingTexts: FloatingText[] = [];
  private particles: Particle[] = [];
  private moveAnims: MoveAnim[] = [];
  private lungeAnims: LungeAnim[] = [];
  private projectiles: ProjectileAnim[] = [];
  private ringWaves: RingWaveAnim[] = [];

  // Camera orbit/pan state
  private target = new THREE.Vector3(0, 0, 0);
  private camYaw = Math.PI * 0.15;
  private camPitch = 0.82;
  private camDist = 17;
  private isDragging = false;
  private isRotating = false;
  private dragMoved = false;
  private lastPointer = { x: 0, y: 0 };
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastPinchAngle = 0;

  // Interaction state
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private hoveredTileKey: string | null = null;
  private selectedTileKey: string | null = null;
  private reachableKeys: string[] = [];
  private attackableKeys: string[] = [];

  private onTileClickCb: (tileKey: string) => void;
  private onTileHoverCb: (tileKey: string | null, clientX: number, clientY: number) => void;
  private onCameraMoveCb?: (x: number, z: number) => void;

  private animFrameId = 0;
  private clock = new THREE.Clock();
  private waterPlane: THREE.Mesh;

  private hexGeo = new THREE.CylinderGeometry(HEX_SIZE * 0.96, HEX_SIZE * 0.98, 0.5, 6);
  private ringGeo = new THREE.RingGeometry(HEX_SIZE * 0.72, HEX_SIZE * 0.92, 6);

  constructor(
    container: HTMLElement,
    engine: GameEngine,
    onTileClick: (tileKey: string) => void,
    onTileHover: (tileKey: string | null, clientX: number, clientY: number) => void,
    onCameraMove?: (x: number, z: number) => void
  ) {
    this.container = container;
    this.engine = engine;
    this.onTileClickCb = onTileClick;
    this.onTileHoverCb = onTileHover;
    this.onCameraMoveCb = onCameraMove;

    this.labelLayer = document.createElement('div');
    this.labelLayer.className = 'scene-label-layer';
    this.container.appendChild(this.labelLayer);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#9ce2f8');
    this.scene.fog = new THREE.Fog('#b2ebfb', 28, 66);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.5, 120);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    container.appendChild(this.renderer.domElement);

    // Warm Hexonia golden-hour diorama lighting
    const hemi = new THREE.HemisphereLight('#fff9eb', '#4aa8a0', 1.18);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight('#fff2cf', 1.82);
    sun.position.set(16, 28, 16);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 75;
    const d = 24;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight('#7ce8ff', 0.48);
    rim.position.set(-18, 12, -16);
    this.scene.add(rim);

    const oceanGeo = new THREE.PlaneGeometry(170, 170, 28, 28);
    oceanGeo.rotateX(-Math.PI / 2);
    const oceanMat = new THREE.MeshStandardMaterial({
      color: '#1f9cd4',
      roughness: 0.24,
      metalness: 0.14,
      flatShading: false,
    });
    this.waterPlane = new THREE.Mesh(oceanGeo, oceanMat);
    this.waterPlane.position.y = -0.24;
    this.waterPlane.receiveShadow = true;
    this.scene.add(this.waterPlane);

    this.initAmbientLife();

    this.worldGroup.add(
      this.skirtGroup,
      this.tileGroup,
      this.roadGroup,
      this.borderGroup,
      this.propGroup,
      this.cityGroup,
      this.unitGroup,
      this.fogGroup,
      this.highlightGroup,
      this.fxGroup
    );
    this.scene.add(this.worldGroup);

    this.ringGeo.rotateX(-Math.PI / 2);

    this.bindEvents();
    this.rebuildAll();
    this.focusOnHumanCapital();
    this.updateCamera();
    this.animate();
  }

  setEngine(engine: GameEngine): void {
    this.engine = engine;
    this.terrainBuiltForEngine = null;
    this.unitFacings.clear();
    this.selectedTileKey = null;
    this.reachableKeys = [];
    this.attackableKeys = [];
    this.rebuildAll();
    this.focusOnHumanCapital();
  }

  getCameraTarget(): { x: number; z: number } {
    return { x: this.target.x, z: this.target.z };
  }

  focusOnWorld(x: number, z: number): void {
    this.target.set(x, 0, z);
    this.updateCamera();
  }

  focusOnTile(tileKey: string): void {
    const tile = this.engine.getTile(tileKey);
    if (!tile) return;
    const { x, z } = hexToWorld(tile.q, tile.r);
    this.target.set(x, 0, z);
    this.updateCamera();
  }

  focusOnHumanCapital(): void {
    const cap = this.engine.getPlayerCities(this.engine.humanTribe).find((c) => c.isCapital);
    if (cap) this.focusOnTile(cap.tileKey);
  }

  setSelection(selectedKey: string | null, reachable: string[], attackable: string[]): void {
    this.selectedTileKey = selectedKey;
    this.reachableKeys = reachable;
    this.attackableKeys = attackable;
    this.rebuildHighlights();
  }

  private getUnitWorldPos(tileKey: string): THREE.Vector3 {
    const tile = this.engine.getTile(tileKey)!;
    const { x, z } = hexToWorld(tile.q, tile.r);
    const hasCity = Boolean(this.engine.getCityAt(tileKey));
    const mountainLift = tile.terrain === 'mountain' ? 0.32 : 0;
    // Courtyard offset when garrisoned inside a city, perched nicely on mountain peaks!
    return new THREE.Vector3(
      x + (hasCity ? 0.36 : 0),
      this.tileTopY(tile) + mountainLift,
      z + (hasCity ? 0.3 : 0)
    );
  }

  handleEvents(events: GameEvent[]): void {
    const explored = this.engine.humanPlayer.explored;
    for (const ev of events) {
      if (ev.type === 'move' && ev.unitId && ev.fromKey && ev.toKey) {
        const fromPos = this.getUnitWorldPos(ev.fromKey);
        const toPos = this.getUnitWorldPos(ev.toKey);
        const yaw = Math.atan2(toPos.x - fromPos.x, toPos.z - fromPos.z);
        this.unitFacings.set(ev.unitId, yaw);
        const movedMesh = this.unitMeshes.get(ev.unitId);
        if (movedMesh) movedMesh.rotation.y = yaw;

        if (explored.has(ev.toKey)) {
          this.moveAnims.push({
            unitId: ev.unitId,
            from: fromPos,
            to: toPos,
            t: 0,
            duration: 0.26,
          });
        }
      } else if (ev.type === 'projectile' && ev.fromKey && ev.toKey) {
        if (ev.unitId) {
          const fp = this.getUnitWorldPos(ev.fromKey);
          const tp = this.getUnitWorldPos(ev.toKey);
          const yaw = Math.atan2(tp.x - fp.x, tp.z - fp.z);
          this.unitFacings.set(ev.unitId, yaw);
          const m = this.unitMeshes.get(ev.unitId);
          if (m) m.rotation.y = yaw;
        }
        if (explored.has(ev.fromKey) || explored.has(ev.toKey)) {
          this.spawnProjectile(ev.fromKey, ev.toKey, ev.unitType);
        }
      } else if (ev.type === 'attack' && ev.toKey && ev.damage) {
        if (explored.has(ev.toKey)) {
          const toPos = this.getUnitWorldPos(ev.toKey);
          this.spawnFloatingText(`-${ev.damage}`, toPos.clone().add(new THREE.Vector3(0, 1.38, 0)), '#ff5555');
          this.spawnBurst(toPos.clone().add(new THREE.Vector3(0, 0.55, 0)), '#ff7043', 10);
          if (ev.unitId && ev.fromKey && this.unitMeshes.has(ev.unitId)) {
            const fromPos = this.getUnitWorldPos(ev.fromKey);
            const yaw = Math.atan2(toPos.x - fromPos.x, toPos.z - fromPos.z);
            this.unitFacings.set(ev.unitId, yaw);
            this.unitMeshes.get(ev.unitId)!.rotation.y = yaw;
            if (fromPos.distanceTo(toPos) < HEX_SIZE * 2.3) {
              this.lungeAnims.push({
                unitId: ev.unitId,
                origin: fromPos,
                toward: toPos,
                t: 0,
                duration: 0.22,
              });
            }
          }
        }
      } else if (ev.type === 'hellfire' && ev.fromKey && ev.toKey) {
        const ft = this.engine.getTile(ev.fromKey);
        const tt = this.engine.getTile(ev.toKey);
        if (ft && tt && explored.has(ev.toKey)) {
          const fan = [tt, ...getHellfireTiles(ft, tt).map((c) => this.engine.getTile(hexKey(c.q, c.r))).filter(Boolean)];
          for (const tile of fan) {
            if (!tile) continue;
            const p = hexToWorld(tile.q, tile.r);
            this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tile) + 0.4, p.z), '#f97316', 14);
            this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tile) + 0.12, p.z), '#ef4444', 1.25);
          }
        }
      } else if (ev.type === 'shockwave' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && explored.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.12, p.z), '#38bdf8', 1.8);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.35, p.z), '#94a3b8', 16);
        }
      } else if (ev.type === 'heal_aura' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && explored.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.15, p.z), '#4ade80', 2.4);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.5, p.z), '#86efac', 18);
        }
      } else if (ev.type === 'heal' && ev.tileKey && ev.damage) {
        if (explored.has(ev.tileKey)) {
          const p = this.getUnitWorldPos(ev.tileKey);
          this.spawnFloatingText(`+${ev.damage} HP`, p.add(new THREE.Vector3(0, 1.15, 0)), '#4ade80');
        }
      } else if (ev.type === 'kill' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && explored.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.5, p.z), '#fbbf24', 18);
        }
      } else if (ev.type === 'guardian' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && explored.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnFloatingText(`GUARDIAN!`, new THREE.Vector3(p.x, this.tileTopY(tt) + 1.6, p.z), '#ffd166');
          this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.15, p.z), '#facc15', 2.6);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.8, p.z), '#ffd166', 28);
        }
      } else if ((ev.type === 'harvest' || ev.type === 'build' || ev.type === 'road' || ev.type === 'ruins') && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && explored.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.4, p.z), '#fde047', 12);
        }
      }
    }
  }

  private spawnProjectile(fromKey: string, toKey: string, unitType?: string): void {
    const from = this.getUnitWorldPos(fromKey).add(new THREE.Vector3(0, 0.65, 0));
    const to = this.getUnitWorldPos(toKey).add(new THREE.Vector3(0, 0.5, 0));
    const isArcane = unitType === 'oracle' || unitType === 'priest' || unitType === 'genie' || unitType === 'priestess';
    const isBomb = unitType === 'cannon' || unitType === 'bomber' || unitType === 'admiral' || unitType === 'turtle_ship' || unitType === 'griffin';

    const geo = isBomb
      ? new THREE.SphereGeometry(0.14, 7, 7)
      : isArcane
        ? new THREE.OctahedronGeometry(0.13, 0)
        : new THREE.CylinderGeometry(0.03, 0.03, 0.45, 5);
    const mat = new THREE.MeshBasicMaterial({
      color: isArcane ? '#38bdf8' : isBomb ? '#f97316' : '#fef08a',
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.copy(from);
    this.fxGroup.add(mesh);

    this.projectiles.push({
      mesh,
      from,
      to,
      arcHeight: isBomb ? 1.85 : 1.05,
      t: 0,
      duration: 0.34,
    });
  }

  private spawnRingWave(origin: THREE.Vector3, color: string, maxScale: number): void {
    const geo = new THREE.RingGeometry(0.35, 0.52, 20);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthTest: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 12;
    mesh.position.copy(origin);
    this.fxGroup.add(mesh);
    this.ringWaves.push({ mesh, age: 0, maxAge: 0.48, maxScale });
  }

  private tileTopY(tile: Tile): number {
    if (tile.terrain === 'ocean') return -0.18;
    if (tile.terrain === 'water') return -0.06;
    if (tile.terrain === 'mountain') return 0.42;
    return 0.25 + tile.elevation * 0.4;
  }

  /** Builds static 2-layer diorama hex tiles & initial fog clouds ONCE per match (zero per-turn stutter!) */
  private buildStaticTerrain(): void {
    this.clearGroup(this.tileGroup);
    this.clearGroup(this.skirtGroup);
    this.clearGroup(this.propGroup);
    this.clearGroup(this.fogGroup);
    this.tileMeshes.clear();
    this.fogMeshes.clear();
    this.tilePropSignature.clear();
    this.tilePropObjects.clear();
    this.spinningBlades = [];
    this.swayingTrees = [];
    this.foamRings = [];
    this.hoveringObjects = [];

    const matCache = new Map<string, THREE.MeshStandardMaterial>();
    const getTileMat = (color: string, isWater: boolean, flat: boolean) => {
      const k = `${color}|${isWater}|${flat}`;
      let m = matCache.get(k);
      if (!m) {
        m = new THREE.MeshStandardMaterial({
          color,
          roughness: isWater ? 0.22 : flat ? 0.9 : 0.72,
          metalness: isWater ? 0.14 : 0.02,
          flatShading: flat,
        });
        matCache.set(k, m);
      }
      return m;
    };

    const foamGeo = new THREE.RingGeometry(HEX_SIZE * 0.96, HEX_SIZE * 1.12, 6);
    foamGeo.rotateX(-Math.PI / 2);
    foamGeo.rotateY(Math.PI / 6);

    for (const tile of this.engine.tiles.values()) {
      const { x, z } = hexToWorld(tile.q, tile.r);
      const topY = this.tileTopY(tile);
      const isWater = tile.terrain === 'water' || tile.terrain === 'ocean';
      const tileHeight = Math.max(0.18, topY + 0.45);

      if (isWater) {
        const mesh = new THREE.Mesh(this.hexGeo, getTileMat(this.getTileColor(tile), true, false));
        mesh.scale.set(1, tileHeight / 0.5, 1);
        mesh.position.set(x, topY - tileHeight / 2, z);
        mesh.receiveShadow = true;
        mesh.userData = { tileKey: tile.key };
        this.tileGroup.add(mesh);
        this.tileMeshes.set(tile.key, mesh);
      } else {
        const skirtColor = tile.biome === 'arabis' ? '#c29258' : '#8f6b47';
        const skirtH = Math.max(0.16, tileHeight - 0.12);
        const skirt = new THREE.Mesh(this.hexGeo, getTileMat(skirtColor, false, true));
        skirt.scale.set(0.97, skirtH / 0.5, 0.97);
        skirt.position.set(x, topY - 0.12 - skirtH / 2, z);
        skirt.castShadow = true;
        skirt.receiveShadow = true;
        this.skirtGroup.add(skirt);

        const cap = new THREE.Mesh(this.hexGeo, getTileMat(this.getTileColor(tile), false, false));
        cap.scale.set(1.01, 0.14 / 0.5, 1.01);
        cap.position.set(x, topY - 0.07, z);
        cap.receiveShadow = true;
        cap.castShadow = true;
        cap.userData = { tileKey: tile.key };
        this.tileGroup.add(cap);
        this.tileMeshes.set(tile.key, cap);

        const touchesWater = hexNeighbors(tile).some((nc) => {
          const nt = this.engine.getTile(hexKey(nc.q, nc.r));
          return !nt || nt.terrain === 'water' || nt.terrain === 'ocean';
        });
        if (touchesWater) {
          const foam = new THREE.Mesh(
            foamGeo,
            new THREE.MeshBasicMaterial({ color: '#e0f7ff', transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false })
          );
          foam.position.set(x, -0.05, z);
          this.skirtGroup.add(foam);
          this.foamRings.push({ mesh: foam, phase: tile.q * 0.9 + tile.r * 1.4 });
        }
      }

      // Create cloud for unexplored tiles (removed incrementally as explored!)
      if (!this.engine.humanPlayer.explored.has(tile.key)) {
        const cloud = this.createFogCloud(tile.q, tile.r);
        cloud.position.set(x, topY + 0.95, z);
        this.fogGroup.add(cloud);
        this.fogMeshes.set(tile.key, cloud);
      }
    }

    this.terrainBuiltForEngine = this.engine;
  }

  rebuildAll(): void {
    if (this.terrainBuiltForEngine !== this.engine) {
      this.buildStaticTerrain();
    }

    const explored = this.engine.humanPlayer.explored;

    // 1. Incrementally clear newly-explored fog clouds & update ONLY changed tile props!
    for (const tile of this.engine.tiles.values()) {
      const isExp = explored.has(tile.key);
      if (isExp) {
        const cloud = this.fogMeshes.get(tile.key);
        if (cloud) {
          this.fogGroup.remove(cloud);
          this.fogMeshes.delete(tile.key);
        }
        const hasCity = Boolean(this.engine.getCityAt(tile.key));
        const sig = hasCity
          ? 'city'
          : `${tile.terrain}|${tile.resource ?? ''}|${tile.building ?? ''}|${tile.hasRuins ? 1 : 0}|${tile.hasRoad ? 1 : 0}`;
        if (this.tilePropSignature.get(tile.key) !== sig) {
          const oldObj = this.tilePropObjects.get(tile.key);
          if (oldObj) {
            this.propGroup.remove(oldObj);
            this.tilePropObjects.delete(tile.key);
          }
          this.tilePropSignature.set(tile.key, sig);
          if (!hasCity) {
            const { x, z } = hexToWorld(tile.q, tile.r);
            const topY = this.tileTopY(tile);
            const holder = new THREE.Group();
            this.buildTilePropsInto(holder, tile, x, topY, z);
            if (holder.children.length > 0) {
              this.propGroup.add(holder);
              this.tilePropObjects.set(tile.key, holder);
            }
          }
        }
      }
    }

    // 2. Refresh lightweight dynamic layers (roads, borders, cities, units)
    this.clearGroup(this.roadGroup);
    this.clearGroup(this.borderGroup);
    this.clearGroup(this.cityGroup);
    this.clearGroup(this.unitGroup);
    this.unitMeshes.clear();
    this.unitAnims = [];

    for (const el of this.cityLabels.values()) el.remove();
    for (const el of this.unitLabels.values()) el.remove();
    this.cityLabels.clear();
    this.unitLabels.clear();

    this.rebuildRoads();
    this.rebuildTerritoryBorders();

    for (const city of this.engine.cities.values()) {
      if (!explored.has(city.tileKey)) continue;
      const tile = this.engine.getTile(city.tileKey)!;
      const { x, z } = hexToWorld(city.q, city.r);
      const topY = this.tileTopY(tile);
      const cityMesh = this.createCityMesh(city);
      cityMesh.position.set(x, topY, z);
      this.cityGroup.add(cityMesh);
      this.createCityLabel(city);
    }

    for (const unit of this.engine.units.values()) {
      if (!explored.has(unit.tileKey)) continue;
      const pos = this.getUnitWorldPos(unit.tileKey);
      const built = createDetailedUnitMesh(unit);
      built.group.position.copy(pos);
      built.group.rotation.y = this.unitFacings.get(unit.id) ?? Math.PI * 0.16;
      this.unitGroup.add(built.group);
      this.unitMeshes.set(unit.id, built.group);
      this.unitAnims.push(built.anim);
      this.createUnitLabel(unit);
    }

    this.rebuildHighlights();
  }

  private rebuildRoads(): void {
    const explored = this.engine.humanPlayer.explored;
    const roadMat = new THREE.MeshStandardMaterial({ color: '#d6c3a5', roughness: 0.95, flatShading: true });

    for (const tile of this.engine.tiles.values()) {
      if (!tile.hasRoad || !explored.has(tile.key)) continue;
      const { x, z } = hexToWorld(tile.q, tile.r);
      const y = this.tileTopY(tile) + 0.025;

      // Central cobble node
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.04, 6), roadMat);
      hub.position.set(x, y, z);
      this.roadGroup.add(hub);

      // Connect to neighboring road tiles
      for (const nc of hexNeighbors(tile)) {
        const nk = hexKey(nc.q, nc.r);
        const nt = this.engine.getTile(nk);
        if (!nt || !nt.hasRoad) continue;
        const np = hexToWorld(nt.q, nt.r);
        const dx = np.x - x;
        const dz = np.z - z;
        const len = Math.hypot(dx, dz) * 0.52;
        const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.035, 0.22), roadMat);
        seg.position.set(x + dx * 0.26, y, z + dz * 0.26);
        seg.rotation.y = -Math.atan2(dz, dx);
        this.roadGroup.add(seg);
      }
    }
  }

  private getTileColor(tile: Tile): string {
    if (tile.terrain === 'ocean') return '#1982c4';
    if (tile.terrain === 'water') return '#38c8ea';
    const colors = TRIBES[tile.biome].colors;
    if (tile.terrain === 'mountain') return colors.mountain;
    if (tile.terrain === 'forest') return colors.forest;
    return colors.plain;
  }

  private initAmbientLife(): void {
    // 6 graceful white seabirds circling high over the diorama island
    const birdMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.5 });
    for (let i = 0; i < 6; i++) {
      const root = new THREE.Group();
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.12), birdMat);
      wingL.position.x = -0.16;
      const wingR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.12), birdMat);
      wingR.position.x = 0.16;
      root.add(wingL, wingR);
      this.scene.add(root);
      this.ambientBirds.push({
        root,
        wingL,
        wingR,
        angle: (i * Math.PI * 2) / 6,
        radius: 6 + Math.random() * 7,
        height: 4.8 + Math.random() * 2.4,
        speed: 0.22 + Math.random() * 0.16,
      });
    }

    // 40 warm sunlit floating pollen/dust motes drifting gently
    const moteGeo = new THREE.SphereGeometry(0.04, 5, 5);
    const moteMat = new THREE.MeshBasicMaterial({ color: '#fef3c7', transparent: true, opacity: 0.65 });
    for (let i = 0; i < 40; i++) {
      const mesh = new THREE.Mesh(moteGeo, moteMat);
      const bx = (Math.random() - 0.5) * 26;
      const by = 0.9 + Math.random() * 2.4;
      const bz = (Math.random() - 0.5) * 26;
      mesh.position.set(bx, by, bz);
      this.scene.add(mesh);
      this.ambientMotes.push({ mesh, baseX: bx, baseY: by, baseZ: bz, phase: Math.random() * Math.PI * 2 });
    }
  }

  private buildTilePropsInto(target: THREE.Group, tile: Tile, x: number, topY: number, z: number): void {
    if (tile.terrain === 'mountain') {
      const mGroup = new THREE.Group();
      const bodyColor = tile.biome === 'arabis' ? '#c28f5e' : tile.biome === 'hann' ? '#6c7a76' : '#7b8794';
      const capColor = tile.biome === 'arabis' ? '#e7c99b' : '#f1f5f9';
      for (const pk of [
        { ox: 0, oz: 0, r: 0.52, h: 0.95 },
        { ox: -0.32, oz: 0.22, r: 0.34, h: 0.62 },
        { ox: 0.32, oz: -0.18, r: 0.3, h: 0.55 },
      ]) {
        const cone = new THREE.Mesh(
          new THREE.ConeGeometry(pk.r, pk.h, 5),
          new THREE.MeshStandardMaterial({ color: bodyColor, flatShading: true, roughness: 0.9 })
        );
        cone.position.set(pk.ox, pk.h / 2 - 0.04, pk.oz);
        cone.castShadow = true;
        cone.receiveShadow = true;
        mGroup.add(cone);

        const cap = new THREE.Mesh(
          new THREE.ConeGeometry(pk.r * 0.38, pk.h * 0.36, 5),
          new THREE.MeshStandardMaterial({ color: capColor, flatShading: true, roughness: 0.6 })
        );
        cap.position.set(pk.ox, pk.h * 0.82 - 0.04, pk.oz);
        mGroup.add(cap);
      }
      mGroup.position.set(x, topY, z);
      target.add(mGroup);
    }

    if (tile.terrain === 'forest') {
      const treePositions =
        tile.building || tile.hasRoad
          ? [
              { ox: -0.46, oz: -0.35, s: 0.72 },
              { ox: 0.45, oz: -0.32, s: 0.68 },
            ]
          : [
              { ox: -0.35, oz: -0.25, s: 0.95 },
              { ox: 0.35, oz: -0.18, s: 0.85 },
              { ox: -0.05, oz: 0.34, s: 1.05 },
              { ox: 0.28, oz: 0.32, s: 0.72 },
            ];
      for (const tp of treePositions) {
        const tree = this.createBiomeTree(tile.biome, tp.s);
        tree.position.set(x + tp.ox, topY, z + tp.oz);
        target.add(tree);
      }
    }

    if (tile.hasRuins) {
      const rGroup = new THREE.Group();
      const stoneMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', flatShading: true, roughness: 0.7 });
      const goldMat = new THREE.MeshStandardMaterial({
        color: '#fbbf24',
        emissive: '#d97706',
        emissiveIntensity: 0.45,
        flatShading: true,
        metalness: 0.4,
      });
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 6), stoneMat);
      base.position.y = 0.07;
      const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.14), stoneMat);
      p1.position.set(-0.2, 0.35, 0);
      const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.14), stoneMat);
      p2.position.set(0.2, 0.31, 0);
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), goldMat);
      gem.position.set(0, 0.65, 0);
      rGroup.add(base, p1, p2, gem);
      this.hoveringObjects.push({ obj: gem, baseY: 0.65, phase: tile.q * 1.3 + tile.r, amp: 0.08 });
      rGroup.position.set(x, topY, z);
      target.add(rGroup);
    }

    if (tile.resource) {
      const resMesh = this.createResourceMesh(tile.resource, tile.terrain === 'mountain');
      resMesh.position.set(x, topY, z);
      target.add(resMesh);
    }

    if (tile.building) {
      const bMesh = this.createBuildingMesh(tile.building);
      bMesh.position.set(x, topY, z);
      target.add(bMesh);
    }
  }

  private createBiomeTree(biome: TribeId, scale: number): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.05, 0.08, 0.28, 8),
      new THREE.MeshStandardMaterial({ color: '#7c4d2b', roughness: 0.85 })
    );
    trunk.position.y = 0.14;
    trunk.castShadow = true;
    g.add(trunk);

    if (biome === 'arabis') {
      trunk.scale.set(0.9, 1.55, 0.9);
      trunk.position.y = 0.22;
      const frondMat = new THREE.MeshStandardMaterial({ color: '#56ab42', roughness: 0.55 });
      for (let i = 0; i < 5; i++) {
        const leaf = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.24, 5, 8), frondMat);
        const a = (i * Math.PI * 2) / 5;
        leaf.position.set(Math.cos(a) * 0.18, 0.44, Math.sin(a) * 0.18);
        leaf.rotation.z = -Math.cos(a) * 1.15;
        leaf.rotation.x = Math.sin(a) * 1.15;
        leaf.castShadow = true;
        g.add(leaf);
      }
    } else if (biome === 'hann') {
      // Soft rounded sakura cherry blossom puff cluster!
      const pink1 = new THREE.MeshStandardMaterial({ color: '#f9a8d4', roughness: 0.55 });
      const pink2 = new THREE.MeshStandardMaterial({ color: '#f472b6', roughness: 0.55 });
      for (const [cx, cy, cz, r, m] of [
        [0, 0.44, 0, 0.24, pink1],
        [-0.14, 0.36, 0.09, 0.16, pink2],
        [0.14, 0.38, -0.07, 0.15, pink1],
      ] as Array<[number, number, number, number, THREE.Material]>) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), m);
        puff.position.set(cx, cy, cz);
        puff.castShadow = true;
        g.add(puff);
      }
    } else if (biome === 'arthunion') {
      const cMat = new THREE.MeshStandardMaterial({ color: '#27916f', roughness: 0.55 });
      const crown = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.36, 6, 10), cMat);
      crown.position.y = 0.48;
      crown.castShadow = true;
      g.add(crown);
    } else {
      // Lush rounded cartoon Hexonia pine/oak cluster!
      const g1 = new THREE.MeshStandardMaterial({ color: '#389844', roughness: 0.58 });
      const g2 = new THREE.MeshStandardMaterial({ color: '#53b856', roughness: 0.55 });
      const low = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), g1);
      low.scale.set(1.1, 0.85, 1.1);
      low.position.y = 0.36;
      low.castShadow = true;
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), g2);
      top.position.set(0.03, 0.54, 0.02);
      top.castShadow = true;
      g.add(low, top);
    }

    g.scale.setScalar(scale);
    this.swayingTrees.push({ obj: g, phase: Math.random() * Math.PI * 2 });
    return g;
  }

  private createResourceMesh(res: ResourceType, onMountain: boolean): THREE.Group {
    const g = new THREE.Group();
    if (res === 'fruit') {
      const bush = new THREE.Mesh(
        new THREE.DodecahedronGeometry(0.24, 0),
        new THREE.MeshStandardMaterial({ color: '#2f855a', flatShading: true })
      );
      bush.position.set(0, 0.18, 0);
      g.add(bush);
      const berryMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#991b1b', emissiveIntensity: 0.3 });
      for (const [bx, by, bz] of [
        [0.14, 0.25, 0.12],
        [-0.14, 0.22, 0.11],
        [0.02, 0.34, -0.1],
      ]) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(0.065, 6, 6), berryMat);
        b.position.set(bx, by, bz);
        g.add(b);
      }
    } else if (res === 'clam') {
      const lower = new THREE.Mesh(
        new THREE.CylinderGeometry(0.26, 0.18, 0.08, 6),
        new THREE.MeshStandardMaterial({ color: '#fbcfe8', flatShading: true })
      );
      lower.position.y = 0.06;
      const pearl = new THREE.Mesh(
        new THREE.SphereGeometry(0.11, 8, 8),
        new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#bae6fd', emissiveIntensity: 0.5 })
      );
      pearl.position.y = 0.16;
      g.add(lower, pearl);
      this.hoveringObjects.push({ obj: g, baseY: 0, phase: Math.random() * 6, amp: 0.04 });
    } else if (res === 'cheese') {
      const wedge = new THREE.Mesh(
        new THREE.CylinderGeometry(0.25, 0.25, 0.16, 3),
        new THREE.MeshStandardMaterial({ color: '#fbbf24', flatShading: true })
      );
      wedge.position.set(0, 0.12, 0);
      const wedge2 = wedge.clone();
      wedge2.scale.setScalar(0.7);
      wedge2.position.set(0.22, 0.09, 0.14);
      wedge2.rotation.y = 1.2;
      g.add(wedge, wedge2);
    } else if (res === 'gem') {
      const gemMat = new THREE.MeshStandardMaterial({
        color: '#a855f7',
        emissive: '#7e22ce',
        emissiveIntensity: 0.55,
        flatShading: true,
        metalness: 0.3,
      });
      const yOff = onMountain ? 0.36 : 0.1;
      for (const [gx, gz, h, rot] of [
        [0, 0.26, 0.38, 0.2],
        [0.2, 0.14, 0.28, -0.3],
        [-0.2, 0.16, 0.32, 0.35],
      ]) {
        const c = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), gemMat);
        c.scale.set(0.8, h / 0.2, 0.8);
        c.position.set(gx, yOff + h * 0.4, gz);
        c.rotation.z = rot;
        g.add(c);
      }
    } else if (res === 'meat') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.18, 0.18),
        new THREE.MeshStandardMaterial({ color: '#9c5221', flatShading: true })
      );
      body.position.set(0.05, 0.16, 0.06);
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.14, 0.14),
        new THREE.MeshStandardMaterial({ color: '#7c3f16', flatShading: true })
      );
      head.position.set(0.22, 0.21, 0.06);
      g.add(body, head);
    }
    return g;
  }

  private createBuildingMesh(type: BuildingType): THREE.Group {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#8b5a2b', flatShading: true });
    const stone = new THREE.MeshStandardMaterial({ color: '#cbd5e1', flatShading: true });
    const gold = new THREE.MeshStandardMaterial({ color: '#eab308', flatShading: true });

    if (type === 'farm') {
      for (let i = -1; i <= 1; i++) {
        const row = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.08, 0.14), gold);
        row.position.set(0, 0.05, i * 0.22);
        g.add(row);
      }
    } else if (type === 'windmill') {
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.24, 0.62, 6), stone);
      tower.position.y = 0.31;
      tower.castShadow = true;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.22, 6), wood);
      roof.position.y = 0.72;
      g.add(tower, roof);
      const hub = new THREE.Group();
      hub.position.set(0, 0.56, 0.18);
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.02), new THREE.MeshStandardMaterial({ color: '#f8fafc' }));
        blade.position.y = 0.18;
        const arm = new THREE.Group();
        arm.rotation.z = (i * Math.PI) / 2;
        arm.add(blade);
        hub.add(arm);
      }
      g.add(hub);
      this.spinningBlades.push(hub);
    } else if (type === 'coral_farm') {
      const pink = new THREE.MeshStandardMaterial({ color: '#fb7185', flatShading: true });
      const orange = new THREE.MeshStandardMaterial({ color: '#fb923c', flatShading: true });
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), i % 2 ? pink : orange);
        c.position.set(Math.cos(i * 1.6) * 0.25, 0.12, Math.sin(i * 1.6) * 0.25);
        g.add(c);
      }
    } else if (type === 'fish_farm') {
      const dock = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), wood);
      dock.position.y = 0.1;
      const hut = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 4), new THREE.MeshStandardMaterial({ color: '#38bdf8', flatShading: true }));
      hut.position.y = 0.29;
      g.add(dock, hut);
    } else if (type === 'camp') {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.38, 4), new THREE.MeshStandardMaterial({ color: '#f97316', flatShading: true }));
      tent.position.y = 0.19;
      tent.castShadow = true;
      g.add(tent);
    } else if (type === 'pasture') {
      const fence = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.04, 4, 6), wood);
      fence.rotation.x = Math.PI / 2;
      fence.position.y = 0.1;
      const barn = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.24), new THREE.MeshStandardMaterial({ color: '#dc2626', flatShading: true }));
      barn.position.y = 0.14;
      g.add(fence, barn);
    } else if (type === 'mine' || type === 'quarry') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.36), type === 'mine' ? wood : stone);
      frame.position.set(0, 0.42, 0.22);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        new THREE.MeshStandardMaterial({ color: '#c084fc', emissive: '#6b21a8', emissiveIntensity: 0.4 })
      );
      crystal.position.set(0, 0.68, 0.22);
      g.add(frame, crystal);
    } else {
      const mill = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.32), wood);
      mill.position.y = 0.15;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.22, 4), type === 'paper_mill' ? stone : gold);
      roof.position.y = 0.38;
      roof.rotation.y = Math.PI / 4;
      g.add(mill, roof);
    }
    return g;
  }

  private createCityMesh(city: City): THREE.Group {
    const g = new THREE.Group();
    const isNeutral = city.ownerId === null;
    const tribeColors = city.ownerId ? TRIBES[city.ownerId].colors : null;
    const wallMat = new THREE.MeshStandardMaterial({ color: '#e2e8f0', flatShading: true, roughness: 0.75 });
    const roofMat = new THREE.MeshStandardMaterial({ color: tribeColors ? tribeColors.roof : '#94a3b8', flatShading: true, roughness: 0.55 });
    const accentMat = new THREE.MeshStandardMaterial({
      color: tribeColors ? tribeColors.accent : '#cbd5e1',
      flatShading: true,
      metalness: 0.3,
    });

    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.68, 0.74, 0.08, 6),
      new THREE.MeshStandardMaterial({ color: '#cbd5e1', flatShading: true })
    );
    base.position.y = 0.04;
    base.receiveShadow = true;
    g.add(base);

    if (isNeutral) {
      for (const [hx, hz] of [
        [-0.22, -0.15],
        [0.24, -0.12],
        [0, 0.24],
      ]) {
        const hut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 5), wallMat);
        hut.position.set(hx, 0.15, hz);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 5), new THREE.MeshStandardMaterial({ color: '#b45309', flatShading: true }));
        roof.position.set(hx, 0.32, hz);
        g.add(hut, roof);
      }
      return g;
    }

    const hScale = 1 + Math.min(city.level - 1, 5) * 0.22;
    const keepH = 0.42 * hScale;
    const keep = new THREE.Mesh(new THREE.BoxGeometry(0.42, keepH, 0.42), wallMat);
    keep.position.set(-0.08, keepH / 2 + 0.06, -0.06);
    keep.castShadow = true;
    keep.receiveShadow = true;
    g.add(keep);

    if (city.ownerId === 'arabis') {
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.24, 8, 6), accentMat);
      dome.position.set(-0.08, keepH + 0.12, -0.06);
      dome.castShadow = true;
      g.add(dome);
    } else if (city.ownerId === 'hann') {
      const r1 = new THREE.Mesh(new THREE.ConeGeometry(0.39, 0.2, 4), roofMat);
      r1.rotation.y = Math.PI / 4;
      r1.position.set(-0.08, keepH + 0.15, -0.06);
      const r2 = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.2, 4), roofMat);
      r2.rotation.y = Math.PI / 4;
      r2.position.set(-0.08, keepH + 0.32, -0.06);
      g.add(r1, r2);
    } else {
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.38, 4), roofMat);
      spire.rotation.y = Math.PI / 4;
      spire.position.set(-0.08, keepH + 0.24, -0.06);
      spire.castShadow = true;
      g.add(spire);
    }

    const towerCount = Math.min(4, Math.max(0, city.level - 1));
    const towerCoords = [
      [-0.4, -0.28],
      [0.24, -0.34],
      [-0.4, 0.22],
      [0.2, -0.02],
    ];
    for (let i = 0; i < towerCount; i++) {
      const [tx, tz] = towerCoords[i];
      const th = 0.34 + city.level * 0.05;
      const tower = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, th, 6), wallMat);
      tower.position.set(tx, th / 2 + 0.06, tz);
      tower.castShadow = true;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.18, 6), roofMat);
      cap.position.set(tx, th + 0.14, tz);
      g.add(tower, cap);
    }

    if (city.isCapital) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.45, 5), accentMat);
      pole.position.set(-0.08, keepH + 0.52, -0.06);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.03), accentMat);
      flag.position.set(0.04, keepH + 0.68, -0.06);
      g.add(pole, flag);
    }

    if (city.hasWall) {
      const wallRing = new THREE.Mesh(
        new THREE.CylinderGeometry(0.76, 0.78, 0.24, 6, 1, true),
        new THREE.MeshStandardMaterial({ color: '#94a3b8', side: THREE.DoubleSide, flatShading: true })
      );
      wallRing.position.y = 0.14;
      g.add(wallRing);
    }

    return g;
  }

  private createUnitMesh(unit: Unit): THREE.Group {
    const g = new THREE.Group();
    const tribe = TRIBES[unit.ownerId];
    const primaryMat = new THREE.MeshStandardMaterial({ color: tribe.colors.primary, flatShading: true });
    const accentMat = new THREE.MeshStandardMaterial({ color: tribe.colors.accent, flatShading: true, metalness: 0.35 });
    const skinMat = new THREE.MeshStandardMaterial({ color: '#f3d2b3', flatShading: true });
    const steelMat = new THREE.MeshStandardMaterial({ color: '#cbd5e1', flatShading: true, metalness: 0.5, roughness: 0.3 });
    const woodMat = new THREE.MeshStandardMaterial({ color: '#78350f', flatShading: true });

    // === NAVAL SHIP MODE ===
    if (unit.isNaval) {
      // Hann Iconic Ironclad Dragon Turtle Ship!
      if (unit.type === 'turtle_ship') {
        const hull = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.24, 0.94), woodMat);
        hull.position.y = 0.18;
        hull.castShadow = true;
        const shell = new THREE.Mesh(new THREE.SphereGeometry(0.38, 7, 5, 0, Math.PI * 2, 0, Math.PI / 2), steelMat);
        shell.scale.set(0.85, 0.65, 1.3);
        shell.position.y = 0.28;
        const dragonHead = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.36, 5), accentMat);
        dragonHead.rotation.x = Math.PI / 2.2;
        dragonHead.position.set(0, 0.34, 0.58);
        const banner = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.4, 0.25), primaryMat);
        banner.position.set(0, 0.66, -0.2);
        g.add(hull, shell, dragonHead, banner);
        this.hoveringObjects.push({ obj: g, baseY: 0, phase: unit.q + unit.r, amp: 0.04 });
        return g;
      }

      const hullLen = unit.type === 'admiral' ? 0.92 : unit.type === 'bomber' ? 0.78 : 0.65;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.22, hullLen), woodMat);
      hull.position.y = 0.16;
      hull.castShadow = true;
      const prow = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.28, 4), woodMat);
      prow.rotation.x = Math.PI / 2;
      prow.position.set(0, 0.18, hullLen / 2 + 0.1);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.72, 5), woodMat);
      mast.position.y = 0.52;
      const sail = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.05), primaryMat);
      sail.position.set(0, 0.58, 0.05);
      sail.castShadow = true;
      g.add(hull, prow, mast, sail);

      if (unit.type === 'admiral' || unit.type === 'bomber') {
        const cannon = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.32, 6), steelMat);
        cannon.rotation.x = Math.PI / 2;
        cannon.position.set(0, 0.32, hullLen * 0.38);
        g.add(cannon);
      }
      this.hoveringObjects.push({ obj: g, baseY: 0, phase: unit.q + unit.r, amp: 0.04 });
      return g;
    }

    // === PRIMARY GUARDIANS ===
    if (unit.type === 'stone_golem') {
      const rockMat = new THREE.MeshStandardMaterial({ color: '#64748b', flatShading: true, roughness: 0.9 });
      const runeMat = new THREE.MeshStandardMaterial({ color: '#38bdf8', emissive: '#0284c7', emissiveIntensity: 0.9 });
      const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.36, 0), rockMat);
      torso.position.y = 0.55;
      torso.castShadow = true;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.22, 0.24), rockMat);
      head.position.y = 0.92;
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), runeMat);
      core.position.set(0, 0.56, 0.32);
      const armL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.48, 0.18), rockMat);
      armL.position.set(-0.42, 0.48, 0);
      const armR = armL.clone();
      armR.position.x = 0.42;
      g.add(torso, head, core, armL, armR);
      return g;
    }

    if (unit.type === 'griffin') {
      const featherMat = new THREE.MeshStandardMaterial({ color: '#f8fafc', flatShading: true });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.52), accentMat);
      body.position.y = 0.68;
      body.castShadow = true;
      const head = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 5), featherMat);
      head.rotation.x = Math.PI / 2;
      head.position.set(0, 0.82, 0.32);
      const wingL = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.06, 0.28), featherMat);
      wingL.position.set(-0.38, 0.78, 0);
      wingL.rotation.z = 0.35;
      const wingR = wingL.clone();
      wingR.position.x = 0.38;
      wingR.rotation.z = -0.35;
      g.add(body, head, wingL, wingR);
      this.hoveringObjects.push({ obj: g, baseY: 0, phase: unit.q * 2, amp: 0.1 });
      return g;
    }

    if (unit.type === 'ifrit') {
      const fireMat = new THREE.MeshStandardMaterial({
        color: '#f97316',
        emissive: '#ea580c',
        emissiveIntensity: 0.75,
        flatShading: true,
      });
      const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 6), fireMat);
      tail.rotation.x = Math.PI;
      tail.position.y = 0.42;
      const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), fireMat);
      chest.position.y = 0.78;
      const crown = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.04, 5, 6), accentMat);
      crown.rotation.x = Math.PI / 2;
      crown.position.y = 1.08;
      g.add(tail, chest, crown);
      this.hoveringObjects.push({ obj: g, baseY: 0, phase: unit.r * 2, amp: 0.1 });
      return g;
    }

    if (unit.type === 'tiger') {
      const furMat = new THREE.MeshStandardMaterial({ color: '#f59e0b', flatShading: true });
      const stripeMat = new THREE.MeshStandardMaterial({ color: '#1e293b', flatShading: true });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.58), furMat);
      body.position.y = 0.32;
      body.castShadow = true;
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.28, 0.1), stripeMat);
      stripe.position.y = 0.32;
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.24), furMat);
      head.position.set(0, 0.44, 0.34);
      const armor = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.22), primaryMat);
      armor.position.set(0, 0.44, 0.1);
      g.add(body, stripe, head, armor);
      return g;
    }

    // === SECONDARY GUARDIANS (Oracle, Priest, Genie, Priestess) ===
    if (unit.type === 'genie') {
      const genieMat = new THREE.MeshStandardMaterial({
        color: '#22d3ee',
        emissive: '#0891b2',
        emissiveIntensity: 0.65,
        flatShading: true,
      });
      const swirl = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 6), genieMat);
      swirl.rotation.x = Math.PI;
      swirl.position.y = 0.45;
      const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), genieMat);
      chest.position.y = 0.8;
      const turban = new THREE.Mesh(new THREE.SphereGeometry(0.16, 7, 6), accentMat);
      turban.position.y = 1.1;
      g.add(swirl, chest, turban);
      this.hoveringObjects.push({ obj: g, baseY: 0, phase: unit.q + 1.5, amp: 0.1 });
      return g;
    }

    if (unit.type === 'oracle' || unit.type === 'priest' || unit.type === 'priestess') {
      const robeColor = unit.type === 'oracle' ? '#38bdf8' : unit.type === 'priest' ? '#f8fafc' : '#e11d48';
      const glowColor = unit.type === 'priestess' ? '#34d399' : '#fde047';
      const robe = new THREE.Mesh(
        new THREE.ConeGeometry(0.25, 0.68, 7),
        new THREE.MeshStandardMaterial({ color: robeColor, flatShading: true })
      );
      robe.position.y = 0.36;
      robe.castShadow = true;
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 7, 7), skinMat);
      head.position.y = 0.74;
      const halo = new THREE.Mesh(
        new THREE.TorusGeometry(0.2, 0.035, 5, 10),
        new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 0.75 })
      );
      halo.position.set(0, 0.86, -0.08);
      const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.88, 5), accentMat);
      staff.position.set(0.22, 0.48, 0.1);
      const orb = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.1, 0),
        new THREE.MeshStandardMaterial({ color: glowColor, emissive: glowColor, emissiveIntensity: 0.9 })
      );
      orb.position.set(0.22, 0.96, 0.1);
      g.add(robe, head, halo, staff, orb);
      return g;
    }

    // === CANNON ===
    if (unit.type === 'cannon') {
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 0.56, 7), steelMat);
      barrel.rotation.x = Math.PI / 2.4;
      barrel.position.set(0, 0.34, 0.06);
      barrel.castShadow = true;
      const wheelL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 8), woodMat);
      wheelL.rotation.z = Math.PI / 2;
      wheelL.position.set(-0.22, 0.18, 0);
      const wheelR = wheelL.clone();
      wheelR.position.x = 0.22;
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 0.26), primaryMat);
      badge.position.set(0, 0.22, -0.04);
      g.add(barrel, wheelL, wheelR, badge);
      return g;
    }

    // === CAVALRY (Horseman / Knight / Paladin) ===
    if (unit.type === 'horseman' || unit.type === 'knight' || unit.type === 'paladin') {
      const isPaladin = unit.type === 'paladin';
      const horseMat = new THREE.MeshStandardMaterial({
        color: isPaladin ? '#fef3c7' : unit.type === 'knight' ? '#f1f5f9' : '#92400e',
        flatShading: true,
      });
      const hBody = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.48), horseMat);
      hBody.position.y = 0.28;
      hBody.castShadow = true;
      const hNeck = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.24, 0.14), horseMat);
      hNeck.position.set(0, 0.44, 0.2);
      const rider = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.3, 6), isPaladin ? accentMat : primaryMat);
      rider.position.set(0, 0.54, 0);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 6, 6), isPaladin || unit.type === 'knight' ? steelMat : skinMat);
      head.position.set(0, 0.74, 0);
      const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.035, 0.82, 5), isPaladin || unit.type === 'knight' ? accentMat : woodMat);
      lance.rotation.x = Math.PI / 2.6;
      lance.position.set(0.17, 0.56, 0.24);
      g.add(hBody, hNeck, rider, head, lance);
      if (isPaladin) {
        const shield = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.05), primaryMat);
        shield.position.set(-0.18, 0.5, 0.1);
        g.add(shield);
      }
      return g;
    }

    // === INFANTRY & UNIQUE LAND UNITS ===
    const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.26, 0.07, 6), primaryMat);
    pedestal.position.y = 0.035;
    g.add(pedestal);

    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.13, 0.17, 0.34, 6),
      unit.type === 'assassin' ? new THREE.MeshStandardMaterial({ color: '#1e293b', flatShading: true }) : primaryMat
    );
    torso.position.y = 0.25;
    torso.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 7, 7), skinMat);
    head.position.y = 0.5;
    head.castShadow = true;
    const helm = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.16, 6),
      unit.type === 'swordsman' || unit.type === 'guard' || unit.type === 'arbalist' ? steelMat : primaryMat
    );
    helm.position.y = 0.61;
    g.add(torso, head, helm);

    if (unit.type === 'guard') {
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.42, 0.06), steelMat);
      shield.position.set(0, 0.32, 0.2);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.24, 0.07), accentMat);
      trim.position.set(0, 0.32, 0.21);
      g.add(shield, trim);
    } else if (unit.type === 'spearman') {
      const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 5), woodMat);
      spear.position.set(0.18, 0.45, 0.08);
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.16, 4), steelMat);
      tip.position.set(0.18, 0.9, 0.08);
      g.add(spear, tip);
    } else if (unit.type === 'archer') {
      const bow = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.025, 4, 8, Math.PI), woodMat);
      bow.rotation.z = -Math.PI / 2;
      bow.position.set(0.18, 0.38, 0.14);
      g.add(bow);
    } else if (unit.type === 'arbalist') {
      const stock = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.42), woodMat);
      stock.position.set(0.16, 0.36, 0.18);
      const prod = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.05, 0.06), steelMat);
      prod.position.set(0.16, 0.36, 0.32);
      g.add(stock, prod);
    } else if (unit.type === 'assassin') {
      const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.06), steelMat);
      d1.position.set(0.2, 0.32, 0.14);
      d1.rotation.x = 0.65;
      const d2 = d1.clone();
      d2.position.x = -0.2;
      const scarf = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.08, 0.14), accentMat);
      scarf.position.set(0, 0.44, 0.04);
      g.add(d1, d2, scarf);
    } else if (unit.type === 'swordsman') {
      const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.46, 0.04), steelMat);
      blade.position.set(0.2, 0.46, 0.12);
      blade.rotation.x = 0.3;
      const crest = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.2), accentMat);
      crest.position.set(0, 0.68, 0);
      g.add(blade, crest);
    } else if (unit.type === 'bomber' || unit.type === 'admiral' || unit.type === 'turtle_ship') {
      const hat = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.08, 0.18), new THREE.MeshStandardMaterial({ color: '#1e293b', flatShading: true }));
      hat.position.y = 0.63;
      const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 6, 6), new THREE.MeshStandardMaterial({ color: '#1e293b' }));
      bomb.position.set(0.2, 0.32, 0.12);
      g.add(hat, bomb);
    } else {
      const sword = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.04), steelMat);
      sword.position.set(0.18, 0.38, 0.1);
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.04, 6), woodMat);
      shield.rotation.x = Math.PI / 2;
      shield.position.set(-0.18, 0.3, 0.12);
      g.add(sword, shield);
    }

    return g;
  }

  private createFogCloud(q: number, r: number): THREE.Group {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: '#fbfdff', roughness: 0.85, flatShading: false });
    for (const [px, py, pz, pr] of [
      [0, 0.12, 0, 0.56],
      [-0.38, 0.02, 0.14, 0.42],
      [0.38, 0.04, -0.14, 0.44],
      [0.08, 0.02, 0.32, 0.38],
      [-0.12, -0.02, -0.32, 0.38],
    ]) {
      const m = new THREE.Mesh(new THREE.SphereGeometry(pr, 10, 8), mat);
      m.scale.set(1, 0.78, 1);
      m.position.set(px, py, pz);
      g.add(m);
    }
    this.hoveringObjects.push({ obj: g, baseY: 0, phase: q * 0.7 + r * 1.1, amp: 0.075 });
    return g;
  }

  private rebuildTerritoryBorders(): void {
    this.clearGroup(this.borderGroup);
    const explored = this.engine.humanPlayer.explored;
    const dirToEdge: Array<[number, number]> = [
      [0, 1],
      [5, 0],
      [4, 5],
      [3, 4],
      [2, 3],
      [1, 2],
    ];

    for (const tile of this.engine.tiles.values()) {
      if (!tile.ownerCityId || !explored.has(tile.key)) continue;
      const city = this.engine.cities.get(tile.ownerCityId);
      if (!city || !city.ownerId) continue;

      const owner = city.ownerId;
      const color = TRIBES[owner].colors.primary;
      const { x, z } = hexToWorld(tile.q, tile.r);
      const topY = this.tileTopY(tile) + 0.03;
      const corners = hexCorners(x, z, HEX_SIZE * 0.94);
      const neighbors = hexNeighbors(tile);

      for (let d = 0; d < 6; d++) {
        const nk = hexKey(neighbors[d].q, neighbors[d].r);
        const nt = this.engine.getTile(nk);
        const nOwner = nt?.ownerCityId ? this.engine.cities.get(nt.ownerCityId)?.ownerId : null;
        if (nOwner === owner) continue;

        const [c1, c2] = dirToEdge[d];
        const p1 = corners[c1];
        const p2 = corners[c2];
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(Math.hypot(dx, dz), 0.06, 0.09),
          new THREE.MeshBasicMaterial({ color })
        );
        bar.position.set((p1.x + p2.x) / 2, topY, (p1.z + p2.z) / 2);
        bar.rotation.y = -Math.atan2(dz, dx);
        this.borderGroup.add(bar);
      }
    }
  }

  private rebuildHighlights(): void {
    this.clearGroup(this.highlightGroup);

    const addRing = (tileKey: string, color: string, opacity = 0.9, scale = 1) => {
      const tile = this.engine.getTile(tileKey);
      if (!tile) return;
      const { x, z } = hexToWorld(tile.q, tile.r);
      const ring = new THREE.Mesh(
        this.ringGeo,
        new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity,
          side: THREE.DoubleSide,
          depthTest: false,
        })
      );
      ring.renderOrder = 10;
      ring.rotation.z = Math.PI / 6;
      ring.position.set(x, this.tileTopY(tile) + 0.06, z);
      ring.scale.setScalar(scale);
      this.highlightGroup.add(ring);
    };

    for (const rk of this.reachableKeys) addRing(rk, '#22d3ee', 0.88, 0.95);
    for (const ak of this.attackableKeys) addRing(ak, '#ef4444', 0.95, 1.0);
    if (this.selectedTileKey) addRing(this.selectedTileKey, '#fde047', 1.0, 1.02);
    if (this.hoveredTileKey && this.hoveredTileKey !== this.selectedTileKey) {
      addRing(this.hoveredTileKey, '#ffffff', 0.45, 0.98);
    }
  }

  private createCityLabel(city: City): void {
    const el = document.createElement('div');
    el.className = 'map-city-label';
    const ownerColor = city.ownerId ? TRIBES[city.ownerId].colors.primary : '#64748b';
    const popCount = city.ownerId ? this.engine.getCityPopCount(city.id) : 0;
    const popCap = this.engine.getCityPopCap(city);
    const devPct = Math.min(100, Math.round((city.devPoints / city.devNeeded) * 100));
    const sieged = city.capturingBy ? `<span class="city-siege-tag">⚔ SIEGE</span>` : '';
    const linked = city.ownerId && !city.isCapital && city.connectedToCapital ? ' 🔗' : '';

    el.innerHTML = `
      <div class="city-pill" style="border-color:${ownerColor}">
        <span class="city-lv" style="background:${ownerColor}">${city.ownerId ? city.level : '?'}</span>
        <span class="city-name">${city.isCapital ? '★ ' : ''}${city.name}${linked}</span>
        ${city.ownerId ? `<span class="city-pop">${popCount}/${popCap}</span>` : ''}
      </div>
      ${
        city.ownerId
          ? `<div class="city-dev-bar"><div class="city-dev-fill" style="width:${devPct}%;background:${ownerColor}"></div></div>`
          : ''
      }
      ${sieged}
    `;
    this.labelLayer.appendChild(el);
    this.cityLabels.set(city.id, el);
  }

  private createUnitLabel(unit: Unit): void {
    const el = document.createElement('div');
    el.className = 'map-unit-label';
    const color = TRIBES[unit.ownerId].colors.primary;
    const hpPct = Math.max(0, Math.min(100, (unit.hp / unit.maxHp) * 100));
    const isHuman = unit.ownerId === this.engine.humanTribe;
    const ready = isHuman && this.engine.canUnitAct(unit);
    const isGuardian = Boolean(UNITS[unit.type].isGuardian);
    const isUnique = Boolean(UNITS[unit.type].tribeOnly);

    el.innerHTML = `
      <div class="unit-badge ${ready ? 'unit-ready' : ''} ${isGuardian ? 'unit-guardian' : ''} ${isUnique ? 'unit-unique' : ''}" style="border-color:${color}">
        ${unit.veteran ? '<span class="vet-star">★</span>' : ''}
        <span class="unit-hp-num">${unit.hp}</span>
        <div class="unit-hp-bar"><div class="unit-hp-fill" style="width:${hpPct}%;background:${hpPct > 40 ? '#4ade80' : '#f87171'}"></div></div>
      </div>
    `;
    this.labelLayer.appendChild(el);
    this.unitLabels.set(unit.id, el);
  }

  private spawnFloatingText(text: string, worldPos: THREE.Vector3, color: string): void {
    const el = document.createElement('div');
    el.className = 'floating-dmg';
    el.textContent = text;
    el.style.color = color;
    this.labelLayer.appendChild(el);
    this.floatingTexts.push({ el, worldPos: worldPos.clone(), age: 0, maxAge: 1.05 });
  }

  private spawnBurst(origin: THREE.Vector3, color: string, count: number): void {
    const geo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const mat = new THREE.MeshBasicMaterial({ color });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      this.fxGroup.add(m);
      const angle = Math.random() * Math.PI * 2;
      const spd = 1.2 + Math.random() * 2.5;
      this.particles.push({
        mesh: m,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 2.2 + Math.random() * 2.5, Math.sin(angle) * spd),
        age: 0,
        maxAge: 0.45 + Math.random() * 0.3,
      });
    }
  }

  private projectToScreen(pos: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = pos.clone().project(this.camera);
    const w = this.renderer.domElement.clientWidth;
    const h = this.renderer.domElement.clientHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1 && v.x >= -1.15 && v.x <= 1.15 && v.y >= -1.15 && v.y <= 1.15,
    };
  }

  private updateLabels(): void {
    for (const [cityId, el] of this.cityLabels) {
      const city = this.engine.cities.get(cityId);
      if (!city) continue;
      const tile = this.engine.getTile(city.tileKey);
      if (!tile) continue;
      const { x, z } = hexToWorld(city.q, city.r);
      const screen = this.projectToScreen(new THREE.Vector3(x - 0.1, this.tileTopY(tile) + 0.15, z + 0.65));
      if (screen.visible) {
        el.style.display = 'block';
        el.style.transform = `translate(-50%, -50%) translate(${screen.x}px, ${screen.y}px)`;
      } else {
        el.style.display = 'none';
      }
    }

    for (const [unitId, el] of this.unitLabels) {
      const uMesh = this.unitMeshes.get(unitId);
      if (!uMesh) continue;
      const screen = this.projectToScreen(new THREE.Vector3(uMesh.position.x, uMesh.position.y + 1.38, uMesh.position.z));
      if (screen.visible) {
        el.style.display = 'block';
        el.style.transform = `translate(-50%, -50%) translate(${screen.x}px, ${screen.y}px)`;
      } else {
        el.style.display = 'none';
      }
    }
  }

  private updateCamera(): void {
    const maxPan = this.engine.radius * HEX_SIZE * 1.45;
    this.target.x = Math.max(-maxPan, Math.min(maxPan, this.target.x));
    this.target.z = Math.max(-maxPan, Math.min(maxPan, this.target.z));

    const horiz = Math.cos(this.camPitch) * this.camDist;
    const vert = Math.sin(this.camPitch) * this.camDist;
    this.camera.position.set(
      this.target.x + Math.sin(this.camYaw) * horiz,
      this.target.y + vert,
      this.target.z + Math.cos(this.camYaw) * horiz
    );
    this.camera.lookAt(this.target);
    this.onCameraMoveCb?.(this.target.x, this.target.z);
  }

  rotateCamera(deltaYaw: number): void {
    this.camYaw += deltaYaw;
    this.updateCamera();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
        // Enter 2-finger pinch zoom & rotate mode (mobile!)
        const pts = Array.from(this.activePointers.values());
        this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        this.lastPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        this.isDragging = false;
        this.isRotating = false;
        this.dragMoved = true;
        return;
      }

      if (e.button === 2 || e.button === 1) this.isRotating = true;
      else this.isDragging = true;
      this.dragMoved = false;
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    window.addEventListener('pointermove', (e) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        if (this.lastPinchDist > 0) {
          const deltaDist = dist - this.lastPinchDist;
          this.camDist = Math.max(7.5, Math.min(34, this.camDist - deltaDist * 0.045));
          let deltaAngle = angle - this.lastPinchAngle;
          if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
          if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
          this.camYaw -= deltaAngle * 0.9;
          this.updateCamera();
        }
        this.lastPinchDist = dist;
        this.lastPinchAngle = angle;
        return;
      }

      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) this.dragMoved = true;

      if (this.isRotating) {
        this.camYaw -= dx * 0.008;
        this.camPitch = Math.max(0.45, Math.min(1.28, this.camPitch + dy * 0.005));
        this.updateCamera();
      } else if (this.isDragging) {
        const panSpeed = this.camDist * 0.0014;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.target.x -= (dx * cos + dy * sin) * panSpeed;
        this.target.z -= (-dx * sin + dy * cos) * panSpeed;
        this.updateCamera();
      } else if (e.pointerType === 'mouse') {
        this.updateHover(e.clientX, e.clientY);
      }
      this.lastPointer = { x: e.clientX, y: e.clientY };
    });

    const onPointerEnd = (e: PointerEvent) => {
      const wasSingle = this.activePointers.size <= 1;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = 0;
      }
      if (wasSingle && this.isDragging && !this.dragMoved && e.target === dom) {
        const key = this.pickTile(e.clientX, e.clientY);
        if (key) this.onTileClickCb(key);
      }
      if (this.activePointers.size === 0) {
        this.isDragging = false;
        this.isRotating = false;
      }
    };

    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camDist = Math.max(7.5, Math.min(34, this.camDist + e.deltaY * 0.015));
        this.updateCamera();
      },
      { passive: false }
    );

    window.addEventListener('resize', () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    });
  }

  private pickTile(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.tileGroup.children, false);
    if (hits.length > 0) return (hits[0].object.userData as { tileKey: string }).tileKey ?? null;
    return null;
  }

  private updateHover(clientX: number, clientY: number): void {
    const key = this.pickTile(clientX, clientY);
    if (key !== this.hoveredTileKey) {
      this.hoveredTileKey = key;
      this.rebuildHighlights();
    }
    this.onTileHoverCb(key, clientX, clientY);
  }

  private animate = (): void => {
    this.animFrameId = requestAnimationFrame(this.animate);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;

    for (const blade of this.spinningBlades) blade.rotation.z -= dt * 1.8;

    // Live 3D Chibi & Guardian animations (breathing, weapon sway, flapping wings, orbiting auras!)
    for (const ua of this.unitAnims) {
      if (ua.wingL && ua.wingR) {
        const flap = Math.sin(t * 5.2 + ua.phase) * 0.42;
        ua.wingL.rotation.z = 0.2 + flap;
        ua.wingR.rotation.z = -0.2 - flap;
      }
      if (ua.orbitGroup) {
        ua.orbitGroup.rotation.y += dt * 1.9;
      }
      if (ua.swayArm) {
        ua.swayArm.rotation.x = Math.sin(t * 2.4 + ua.phase) * 0.1;
      }
      if (ua.bobTarget && ua.bobAmp) {
        const baseY = ua.bobTarget.userData.baseY ?? ua.bobTarget.position.y;
        ua.bobTarget.userData.baseY = baseY;
        ua.bobTarget.position.y = baseY + Math.sin(t * 2.8 + ua.phase) * ua.bobAmp;
      }
    }

    // Gentle tree breeze sway
    for (const tr of this.swayingTrees) {
      tr.obj.rotation.z = Math.sin(t * 1.6 + tr.phase) * 0.045;
    }

    // Animated white coastal shoreline foam lapping
    for (const f of this.foamRings) {
      const pulse = 0.98 + Math.sin(t * 2.1 + f.phase) * 0.055;
      f.mesh.scale.setScalar(pulse);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(t * 2.1 + f.phase) * 0.2;
    }

    // Circling overhead seabirds
    for (const b of this.ambientBirds) {
      b.angle += dt * b.speed;
      b.root.position.set(
        Math.cos(b.angle) * b.radius,
        b.height + Math.sin(t * 1.5 + b.angle) * 0.35,
        Math.sin(b.angle) * b.radius
      );
      b.root.rotation.y = -b.angle;
      const flap = Math.sin(t * 7.5 + b.radius) * 0.45;
      b.wingL.rotation.z = flap;
      b.wingR.rotation.z = -flap;
    }

    // Floating warm sunlit motes
    for (const m of this.ambientMotes) {
      m.mesh.position.x = m.baseX + Math.sin(t * 0.6 + m.phase) * 0.6;
      m.mesh.position.y = m.baseY + Math.sin(t * 1.1 + m.phase * 1.3) * 0.35;
      m.mesh.position.z = m.baseZ + Math.cos(t * 0.5 + m.phase) * 0.6;
    }

    for (const item of this.hoveringObjects) {
      if (item.obj.parent === this.fogGroup) {
        const baseY = item.obj.userData.baseY ?? item.obj.position.y;
        item.obj.userData.baseY = baseY;
        item.obj.position.y = baseY + Math.sin(t * 1.4 + item.phase) * item.amp;
      } else if (item.obj.parent === this.unitGroup) {
        const baseY = item.obj.userData.baseY ?? item.obj.position.y;
        item.obj.userData.baseY = baseY;
        item.obj.position.y = baseY + Math.sin(t * 2.5 + item.phase) * item.amp;
      } else {
        item.obj.position.y = item.baseY + Math.sin(t * 2.2 + item.phase) * item.amp;
        item.obj.rotation.y += dt * 1.1;
      }
    }

    this.waterPlane.position.y = -0.25 + Math.sin(t * 1.2) * 0.025;

    // Move animations
    for (let i = this.moveAnims.length - 1; i >= 0; i--) {
      const a = this.moveAnims[i];
      a.t += dt;
      const p = Math.min(1, a.t / a.duration);
      const uMesh = this.unitMeshes.get(a.unitId);
      if (uMesh) {
        uMesh.position.lerpVectors(a.from, a.to, p);
        uMesh.position.y += Math.sin(p * Math.PI) * 0.35;
      }
      if (p >= 1) this.moveAnims.splice(i, 1);
    }

    // Melee lunge animations
    for (let i = this.lungeAnims.length - 1; i >= 0; i--) {
      const l = this.lungeAnims[i];
      l.t += dt;
      const p = Math.min(1, l.t / l.duration);
      const uMesh = this.unitMeshes.get(l.unitId);
      if (uMesh) {
        const strike = Math.sin(p * Math.PI) * 0.45;
        uMesh.position.lerpVectors(l.origin, l.toward, strike);
        uMesh.position.y = l.origin.y + strike * 0.35;
      }
      if (p >= 1) this.lungeAnims.splice(i, 1);
    }

    // Arcing 3D projectiles
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt;
      const p = Math.min(1, pr.t / pr.duration);
      pr.mesh.position.lerpVectors(pr.from, pr.to, p);
      pr.mesh.position.y += Math.sin(p * Math.PI) * pr.arcHeight;
      pr.mesh.rotation.x += dt * 8;
      if (p >= 1) {
        this.fxGroup.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Expanding shockwave / aura rings
    for (let i = this.ringWaves.length - 1; i >= 0; i--) {
      const rw = this.ringWaves[i];
      rw.age += dt;
      const p = Math.min(1, rw.age / rw.maxAge);
      rw.mesh.scale.setScalar(0.5 + p * rw.maxScale);
      (rw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p);
      if (p >= 1) {
        this.fxGroup.remove(rw.mesh);
        this.ringWaves.splice(i, 1);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      pt.vel.y -= 9.5 * dt;
      pt.mesh.position.addScaledVector(pt.vel, dt);
      pt.mesh.scale.setScalar(Math.max(0.01, 1 - pt.age / pt.maxAge));
      if (pt.age >= pt.maxAge) {
        this.fxGroup.remove(pt.mesh);
        this.particles.splice(i, 1);
      }
    }

    // Floating damage/heal text
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.age += dt;
      ft.worldPos.y += dt * 1.05;
      const scr = this.projectToScreen(ft.worldPos);
      ft.el.style.transform = `translate(-50%, -50%) translate(${scr.x}px, ${scr.y}px)`;
      ft.el.style.opacity = String(Math.max(0, 1 - ft.age / ft.maxAge));
      if (ft.age >= ft.maxAge) {
        ft.el.remove();
        this.floatingTexts.splice(i, 1);
      }
    }

    this.renderer.render(this.scene, this.camera);
    this.updateLabels();
  };

  private clearGroup(group: THREE.Group): void {
    while (group.children.length > 0) group.remove(group.children[0]);
  }

  dispose(): void {
    cancelAnimationFrame(this.animFrameId);
    this.renderer.dispose();
  }
}
