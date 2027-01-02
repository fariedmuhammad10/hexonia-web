import * as THREE from 'three';
import { TRIBES, UNITS } from '../game/data';
import { GameEngine } from '../game/engine';
import { getHellfireTiles, HEX_SIZE, hexCorners, hexKey, hexNeighbors, hexToWorld } from '../game/hex';
import { BuildingType, City, GameEvent, ResourceType, Tile, TribeId, Unit } from '../game/types';
import { disposeGroupChildren, disposeObject3D, getBasicMat, getStdMat } from './materials';
import { getGlbLoadProgress, instantiateGlbBuilding, instantiateGlbCity, instantiateGlbRuins } from './glbRegistry';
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

interface TilePropAnimEntry {
  blades: THREE.Object3D[];
  trees: Array<{ obj: THREE.Object3D; phase: number }>;
  hovers: Array<{ obj: THREE.Object3D; baseY: number; phase: number; amp: number }>;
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
  private shroudGroup = new THREE.Group();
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
  private tilePropAnims = new Map<string, TilePropAnimEntry>();

  private tileMeshes = new Map<string, THREE.Mesh>();
  private unitMeshes = new Map<string, THREE.Group>();
  private unitAnims: UnitAnimParts[] = [];
  private unitFacings = new Map<string, number>();
  private fogMeshes = new Map<string, THREE.Group>();
  private fogHovers = new Map<string, { obj: THREE.Object3D; baseY: number; phase: number; amp: number }>();
  private foamRings: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  private ambientBirds: Array<{
    root: THREE.Group;
    wingL: THREE.Mesh;
    wingR: THREE.Mesh;
    angle: number;
    radius: number;
    height: number;
    speed: number;
  }> = [];
  private ambientMotes: Array<{ mesh: THREE.Mesh; baseX: number; baseY: number; baseZ: number; phase: number }> = [];

  private cityLabels = new Map<string, HTMLDivElement>();
  private unitLabels = new Map<string, HTMLDivElement>();
  private floatingTexts: FloatingText[] = [];
  private particles: Particle[] = [];
  private moveAnims: MoveAnim[] = [];
  private lungeAnims: LungeAnim[] = [];
  private projectiles: ProjectileAnim[] = [];
  private ringWaves: RingWaveAnim[] = [];
  private summonBeams: Array<{ mesh: THREE.Mesh; age: number; maxAge: number }> = [];
  private smokeTimer = 0;
  private shakeIntensity = 0;

  // Smooth damped camera orbit/pan state
  private target = new THREE.Vector3(0, 0, 0);
  private desiredTarget = new THREE.Vector3(0, 0, 0);
  private camYaw = Math.PI * 0.15;
  private desiredYaw = Math.PI * 0.15;
  private camPitch = 0.82;
  private desiredPitch = 0.82;
  private camDist = 17;
  private desiredDist = 17;

  private isDragging = false;
  private isRotating = false;
  private dragMoved = false;
  private lastPointer = { x: 0, y: 0 };
  private activePointers = new Map<number, { x: number; y: number }>();
  private lastPinchDist = 0;
  private lastPinchAngle = 0;
  private pressedKeys = new Set<string>();
  private isModalOpenFn: () => boolean;

  // Interaction state
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private hoveredTileKey: string | null = null;
  private selectedTileKey: string | null = null;
  private confirmTargetKey: string | null = null;
  private reachableKeys: string[] = [];
  private attackableKeys: string[] = [];

  private onTileClickCb: (tileKey: string, pointerType: string) => void;
  private onTileHoverCb: (tileKey: string | null, clientX: number, clientY: number) => void;
  private onCameraMoveCb?: (x: number, z: number) => void;

  private animFrameId = 0;
  private clock = new THREE.Clock();
  private waterPlane: THREE.Mesh;
  private waterBaseY: Float32Array;

  // Shared reusable geometries (never disposed until Scene3D.dispose!)
  private hexGeo: THREE.CylinderGeometry;
  private ringGeo: THREE.RingGeometry;
  private hexFillGeo: THREE.CircleGeometry;
  private dotGeo: THREE.CircleGeometry;
  private selectedPulseMeshes: THREE.Mesh[] = [];
  private shroudHexGeo: THREE.CylinderGeometry;
  private foamGeo: THREE.RingGeometry;
  private particleGeo: THREE.BoxGeometry;
  private roadHubGeo: THREE.CylinderGeometry;

  // Bound event listeners for clean disposal
  private onWindowPointerMoveBound!: (e: PointerEvent) => void;
  private onWindowPointerEndBound!: (e: PointerEvent) => void;
  private onWindowResizeBound!: () => void;
  private onWindowKeyDownBound!: (e: KeyboardEvent) => void;
  private onWindowKeyUpBound!: (e: KeyboardEvent) => void;
  private onWindowBlurBound!: () => void;

  constructor(
    container: HTMLElement,
    engine: GameEngine,
    onTileClick: (tileKey: string, pointerType: string) => void,
    onTileHover: (tileKey: string | null, clientX: number, clientY: number) => void,
    onCameraMove?: (x: number, z: number) => void,
    isModalOpenFn: () => boolean = () => false
  ) {
    this.container = container;
    this.engine = engine;
    this.onTileClickCb = onTileClick;
    this.onTileHoverCb = onTileHover;
    this.onCameraMoveCb = onCameraMove;
    this.isModalOpenFn = isModalOpenFn;

    this.hexGeo = new THREE.CylinderGeometry(HEX_SIZE * 0.96, HEX_SIZE * 0.98, 0.5, 6);
    this.hexGeo.userData.shared = true;
    this.ringGeo = new THREE.RingGeometry(HEX_SIZE * 0.76, HEX_SIZE * 0.96, 6);
    this.ringGeo.rotateX(-Math.PI / 2);
    this.ringGeo.rotateY(Math.PI / 6);
    this.ringGeo.userData.shared = true;
    this.hexFillGeo = new THREE.CircleGeometry(HEX_SIZE * 0.93, 6);
    this.hexFillGeo.rotateX(-Math.PI / 2);
    this.hexFillGeo.rotateY(Math.PI / 6);
    this.hexFillGeo.userData.shared = true;
    this.dotGeo = new THREE.CircleGeometry(HEX_SIZE * 0.22, 16);
    this.dotGeo.rotateX(-Math.PI / 2);
    this.dotGeo.userData.shared = true;
    this.shroudHexGeo = new THREE.CylinderGeometry(HEX_SIZE * 0.99, HEX_SIZE * 0.99, 0.03, 6);
    this.shroudHexGeo.userData.shared = true;
    this.foamGeo = new THREE.RingGeometry(HEX_SIZE * 0.96, HEX_SIZE * 1.12, 6);
    this.foamGeo.rotateX(-Math.PI / 2);
    this.foamGeo.rotateY(Math.PI / 6);
    this.foamGeo.userData.shared = true;
    this.particleGeo = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    this.particleGeo.userData.shared = true;
    this.roadHubGeo = new THREE.CylinderGeometry(0.18, 0.2, 0.04, 6);
    this.roadHubGeo.userData.shared = true;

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

    // Animated rippling ocean plane (18x18 lightweight grid)
    const oceanGeo = new THREE.PlaneGeometry(170, 170, 18, 18);
    oceanGeo.rotateX(-Math.PI / 2);
    const posAttr = oceanGeo.attributes.position as THREE.BufferAttribute;
    this.waterBaseY = new Float32Array(posAttr.count);
    for (let i = 0; i < posAttr.count; i++) {
      this.waterBaseY[i] = posAttr.getY(i);
    }
    const oceanMat = new THREE.MeshStandardMaterial({
      color: '#1f9cd4',
      roughness: 0.24,
      metalness: 0.14,
      flatShading: false,
    });
    this.waterPlane = new THREE.Mesh(oceanGeo, oceanMat);
    this.waterPlane.position.y = -0.25;
    this.waterPlane.receiveShadow = true;
    this.scene.add(this.waterPlane);

    this.initAmbientLife();

    this.worldGroup.add(
      this.skirtGroup,
      this.tileGroup,
      this.shroudGroup,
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

    this.bindEvents();
    this.rebuildAll();
    this.focusOnHumanCapital(true);
    this.syncCameraNow();
    this.animate();
  }

  setEngine(engine: GameEngine): void {
    this.engine = engine;
    this.terrainBuiltForEngine = null;
    this.unitFacings.clear();
    this.selectedTileKey = null;
    this.confirmTargetKey = null;
    this.reachableKeys = [];
    this.attackableKeys = [];
    this.rebuildAll();
    this.focusOnHumanCapital(true);
    this.syncCameraNow();
  }

  getCameraTarget(): { x: number; z: number } {
    return { x: this.target.x, z: this.target.z };
  }

  focusOnWorld(x: number, z: number, immediate = false): void {
    this.desiredTarget.set(x, 0, z);
    this.clampDesiredTarget();
    if (immediate) {
      this.target.copy(this.desiredTarget);
      this.updateCameraTransform();
    }
  }

  focusOnTile(tileKey: string, immediate = false): void {
    const tile = this.engine.getTile(tileKey);
    if (!tile) return;
    const { x, z } = hexToWorld(tile.q, tile.r);
    this.focusOnWorld(x, z, immediate);
  }

  focusOnHumanCapital(immediate = false): void {
    const cap =
      this.engine.getPlayerCities(this.engine.humanTribe).find((c) => c.isCapital) ??
      this.engine.getPlayerCities(this.engine.humanTribe)[0];
    if (cap) this.focusOnTile(cap.tileKey, immediate);
  }

  setSelection(
    selectedKey: string | null,
    reachable: string[],
    attackable: string[],
    confirmTargetKey: string | null = null
  ): void {
    this.selectedTileKey = selectedKey;
    this.reachableKeys = reachable;
    this.attackableKeys = attackable;
    this.confirmTargetKey = confirmTargetKey;
    this.rebuildHighlights();
  }

  private getUnitWorldPos(tileKey: string): THREE.Vector3 {
    const tile = this.engine.getTile(tileKey)!;
    const { x, z } = hexToWorld(tile.q, tile.r);
    const hasCity = Boolean(this.engine.getCityAt(tileKey));
    const mountainLift = tile.terrain === 'mountain' ? 0.32 : 0;
    return new THREE.Vector3(x + (hasCity ? 0.36 : 0), this.tileTopY(tile) + mountainLift, z + (hasCity ? 0.3 : 0));
  }

  handleEvents(events: GameEvent[]): void {
    const explored = this.engine.humanPlayer.explored;
    const visible = this.engine.getVisibleTiles(this.engine.humanTribe);

    for (const ev of events) {
      if ((ev.type === 'move' || ev.type === 'undo') && ev.unitId && ev.fromKey && ev.toKey) {
        const fromPos = this.getUnitWorldPos(ev.fromKey);
        const toPos = this.getUnitWorldPos(ev.toKey);
        const yaw = Math.atan2(toPos.x - fromPos.x, toPos.z - fromPos.z);
        this.unitFacings.set(ev.unitId, yaw);
        const movedMesh = this.unitMeshes.get(ev.unitId);
        if (movedMesh) movedMesh.rotation.y = yaw;

        if (visible.has(ev.toKey) || visible.has(ev.fromKey)) {
          this.moveAnims.push({
            unitId: ev.unitId,
            from: fromPos,
            to: toPos,
            t: 0,
            duration: 0.24,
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
        if (visible.has(ev.fromKey) || visible.has(ev.toKey)) {
          this.spawnProjectile(ev.fromKey, ev.toKey, ev.unitType);
        }
      } else if (ev.type === 'attack' && ev.toKey && ev.damage) {
        if (visible.has(ev.toKey)) {
          this.shakeIntensity = Math.max(this.shakeIntensity, ev.damage >= 14 ? 0.24 : 0.12);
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
        if (ft && tt && visible.has(ev.toKey)) {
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
        if (tt && visible.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.12, p.z), '#38bdf8', 1.8);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.35, p.z), '#94a3b8', 16);
        }
      } else if (ev.type === 'heal_aura' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && visible.has(ev.tileKey)) {
          const p = hexToWorld(tt.q, tt.r);
          this.spawnRingWave(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.15, p.z), '#4ade80', 2.4);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.5, p.z), '#86efac', 18);
        }
      } else if (ev.type === 'heal' && ev.tileKey && ev.damage) {
        if (visible.has(ev.tileKey)) {
          const p = this.getUnitWorldPos(ev.tileKey);
          this.spawnFloatingText(`+${ev.damage} HP`, p.add(new THREE.Vector3(0, 1.15, 0)), '#4ade80');
        }
      } else if (ev.type === 'kill' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && visible.has(ev.tileKey)) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.28);
          const p = hexToWorld(tt.q, tt.r);
          this.spawnBurst(new THREE.Vector3(p.x, this.tileTopY(tt) + 0.5, p.z), '#fbbf24', 18);
        }
      } else if (ev.type === 'guardian' && ev.tileKey) {
        const tt = this.engine.getTile(ev.tileKey);
        if (tt && visible.has(ev.tileKey)) {
          this.shakeIntensity = Math.max(this.shakeIntensity, 0.36);
          const p = hexToWorld(tt.q, tt.r);
          const topY = this.tileTopY(tt);
          this.spawnFloatingText(`GUARDIAN!`, new THREE.Vector3(p.x, topY + 1.6, p.z), '#ffd166');
          this.spawnRingWave(new THREE.Vector3(p.x, topY + 0.15, p.z), '#facc15', 2.6);
          this.spawnBurst(new THREE.Vector3(p.x, topY + 0.8, p.z), '#ffd166', 28);
          // Radiant golden sky-pillar summoning beam!
          const beam = new THREE.Mesh(
            new THREE.CylinderGeometry(0.18, 0.62, 11, 14, 1, true),
            new THREE.MeshBasicMaterial({
              color: '#fde047',
              transparent: true,
              opacity: 0.72,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          beam.position.set(p.x, topY + 5.5, p.z);
          this.fxGroup.add(beam);
          this.summonBeams.push({ mesh: beam, age: 0, maxAge: 1.05 });
        }
      } else if (
        (ev.type === 'harvest' || ev.type === 'build' || ev.type === 'demolish' || ev.type === 'road' || ev.type === 'ruins') &&
        ev.tileKey
      ) {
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
    const isArcane =
      unitType === 'oracle' ||
      unitType === 'priest' ||
      unitType === 'genie' ||
      unitType === 'priestess' ||
      unitType === 'shaman' ||
      unitType === 'quetzal';
    const isBomb =
      unitType === 'cannon' ||
      unitType === 'bomber' ||
      unitType === 'admiral' ||
      unitType === 'turtle_ship' ||
      unitType === 'griffin';

    const geo = isBomb
      ? new THREE.SphereGeometry(0.14, 7, 7)
      : isArcane
        ? new THREE.OctahedronGeometry(0.13, 0)
        : new THREE.CylinderGeometry(0.03, 0.03, 0.45, 5);
    const mat = getBasicMat(isArcane ? '#38bdf8' : isBomb ? '#f97316' : '#fef08a');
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

  /** Builds static 2-layer diorama hex tiles & initial fog clouds ONCE per match */
  private buildStaticTerrain(): void {
    disposeGroupChildren(this.tileGroup);
    disposeGroupChildren(this.skirtGroup);
    disposeGroupChildren(this.propGroup);
    disposeGroupChildren(this.fogGroup);
    this.tileMeshes.clear();
    this.fogMeshes.clear();
    this.fogHovers.clear();
    this.tilePropSignature.clear();
    this.tilePropObjects.clear();
    this.tilePropAnims.clear();
    this.foamRings = [];

    for (const tile of this.engine.tiles.values()) {
      const { x, z } = hexToWorld(tile.q, tile.r);
      const topY = this.tileTopY(tile);
      const isWater = tile.terrain === 'water' || tile.terrain === 'ocean';
      const tileHeight = Math.max(0.18, topY + 0.45);

      if (isWater) {
        const mesh = new THREE.Mesh(
          this.hexGeo,
          getStdMat(this.getTileColor(tile), { rough: 0.22, metal: 0.14, flat: false })
        );
        mesh.scale.set(1, tileHeight / 0.5, 1);
        mesh.position.set(x, topY - tileHeight / 2, z);
        mesh.receiveShadow = true;
        mesh.userData = { tileKey: tile.key };
        this.tileGroup.add(mesh);
        this.tileMeshes.set(tile.key, mesh);
      } else {
        const skirtColor = tile.biome === 'arabis' ? '#c29258' : tile.biome === 'ragnar' ? '#7d9ab0' : tile.biome === 'katumba' ? '#6c5838' : '#8f6b47';
        const skirtH = Math.max(0.16, tileHeight - 0.12);
        const skirt = new THREE.Mesh(this.hexGeo, getStdMat(skirtColor, { rough: 0.9, metal: 0.02, flat: true }));
        skirt.scale.set(0.97, skirtH / 0.5, 0.97);
        skirt.position.set(x, topY - 0.12 - skirtH / 2, z);
        skirt.castShadow = true;
        skirt.receiveShadow = true;
        this.skirtGroup.add(skirt);

        const cap = new THREE.Mesh(
          this.hexGeo,
          getStdMat(this.getTileColor(tile), { rough: 0.72, metal: 0.02, flat: false })
        );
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
          const foamMat = new THREE.MeshBasicMaterial({
            color: '#e0f7ff',
            transparent: true,
            opacity: 0.5,
            side: THREE.DoubleSide,
            depthWrite: false,
          });
          const foam = new THREE.Mesh(this.foamGeo, foamMat);
          foam.position.set(x, -0.05, z);
          this.skirtGroup.add(foam);
          this.foamRings.push({ mesh: foam, phase: tile.q * 0.9 + tile.r * 1.4 });
        }
      }

      if (!this.engine.humanPlayer.explored.has(tile.key)) {
        const cloud = this.createFogCloud();
        const baseY = topY + 0.95;
        cloud.position.set(x, baseY, z);
        this.fogGroup.add(cloud);
        this.fogMeshes.set(tile.key, cloud);
        this.fogHovers.set(tile.key, { obj: cloud, baseY, phase: tile.q * 0.7 + tile.r * 1.1, amp: 0.075 });
      }
    }

    this.terrainBuiltForEngine = this.engine;
  }

  rebuildAll(): void {
    if (this.terrainBuiltForEngine !== this.engine) {
      this.buildStaticTerrain();
    }

    const explored = this.engine.humanPlayer.explored;
    const visible = this.engine.getVisibleTiles(this.engine.humanTribe);

    // 1. Incrementally clear newly-explored fog clouds & update ONLY changed tile props (with zero orphan anim leaks!)
    for (const tile of this.engine.tiles.values()) {
      const isExp = explored.has(tile.key);
      if (isExp) {
        const cloud = this.fogMeshes.get(tile.key);
        if (cloud) {
          this.fogGroup.remove(cloud);
          disposeObject3D(cloud);
          this.fogMeshes.delete(tile.key);
          this.fogHovers.delete(tile.key);
        }

        const hasCity = Boolean(this.engine.getCityAt(tile.key));
        const glbSig = getGlbLoadProgress().loaded;
        const sig = hasCity
          ? 'city'
          : `${tile.terrain}|${tile.resource ?? ''}|${tile.building ?? ''}|${tile.hasRuins ? 1 : 0}|${tile.hasRoad ? 1 : 0}|g${glbSig}`;
        if (this.tilePropSignature.get(tile.key) !== sig) {
          const oldObj = this.tilePropObjects.get(tile.key);
          if (oldObj) {
            this.propGroup.remove(oldObj);
            disposeObject3D(oldObj);
            this.tilePropObjects.delete(tile.key);
          }
          this.tilePropAnims.delete(tile.key);
          this.tilePropSignature.set(tile.key, sig);

          if (!hasCity) {
            const { x, z } = hexToWorld(tile.q, tile.r);
            const topY = this.tileTopY(tile);
            const holder = new THREE.Group();
            const animEntry: TilePropAnimEntry = { blades: [], trees: [], hovers: [] };
            this.buildTilePropsInto(holder, animEntry, tile, x, topY, z);
            if (holder.children.length > 0) {
              this.propGroup.add(holder);
              this.tilePropObjects.set(tile.key, holder);
              if (animEntry.blades.length || animEntry.trees.length || animEntry.hovers.length) {
                this.tilePropAnims.set(tile.key, animEntry);
              }
            }
          }
        }
      }
    }

    // 2. Refresh 2-Layer Fog-of-War shroud overlay for explored-but-unseen tiles
    disposeGroupChildren(this.shroudGroup);
    const shroudMat = getBasicMat('#0c2138', { transparent: true, opacity: 0.32, depthWrite: false });
    for (const tile of this.engine.tiles.values()) {
      if (explored.has(tile.key) && !visible.has(tile.key)) {
        const { x, z } = hexToWorld(tile.q, tile.r);
        const cap = new THREE.Mesh(this.shroudHexGeo, shroudMat);
        cap.position.set(x, this.tileTopY(tile) + 0.015, z);
        cap.renderOrder = 3;
        this.shroudGroup.add(cap);
      }
    }

    // 3. Refresh dynamic layers cleanly with proper disposal
    disposeGroupChildren(this.roadGroup);
    disposeGroupChildren(this.borderGroup);
    disposeGroupChildren(this.cityGroup);
    disposeGroupChildren(this.unitGroup);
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
      cityMesh.userData.tileKey = city.tileKey;
      this.cityGroup.add(cityMesh);
      this.createCityLabel(city);
    }

    for (const unit of this.engine.units.values()) {
      if (!this.engine.isUnitVisibleTo(unit, this.engine.humanTribe, visible)) continue;
      const pos = this.getUnitWorldPos(unit.tileKey);
      const built = createDetailedUnitMesh(unit);
      built.group.position.copy(pos);
      built.group.rotation.y = this.unitFacings.get(unit.id) ?? Math.PI * 0.16;
      built.group.userData.tileKey = unit.tileKey;
      built.group.userData.unitId = unit.id;
      this.unitGroup.add(built.group);
      this.unitMeshes.set(unit.id, built.group);
      this.unitAnims.push(built.anim);
      this.createUnitLabel(unit);
    }

    this.rebuildHighlights();
  }

  private rebuildRoads(): void {
    const explored = this.engine.humanPlayer.explored;
    const roadMat = getStdMat('#d6c3a5', { rough: 0.95, flat: true });

    for (const tile of this.engine.tiles.values()) {
      if (!tile.hasRoad || !explored.has(tile.key)) continue;
      const { x, z } = hexToWorld(tile.q, tile.r);
      const y = this.tileTopY(tile) + 0.025;

      const hub = new THREE.Mesh(this.roadHubGeo, roadMat);
      hub.position.set(x, y, z);
      this.roadGroup.add(hub);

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
    const birdMat = getStdMat('#ffffff', { rough: 0.5 });
    const wingGeo = new THREE.BoxGeometry(0.32, 0.03, 0.12);
    wingGeo.userData.shared = true;
    for (let i = 0; i < 6; i++) {
      const root = new THREE.Group();
      const wingL = new THREE.Mesh(wingGeo, birdMat);
      wingL.position.x = -0.16;
      const wingR = new THREE.Mesh(wingGeo, birdMat);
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

    const moteGeo = new THREE.SphereGeometry(0.04, 5, 5);
    moteGeo.userData.shared = true;
    const moteMat = getBasicMat('#fef3c7', { transparent: true, opacity: 0.65 });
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

  private buildTilePropsInto(
    target: THREE.Group,
    anim: TilePropAnimEntry,
    tile: Tile,
    x: number,
    topY: number,
    z: number
  ): void {
    if (tile.terrain === 'mountain' && tile.building !== 'mine' && tile.building !== 'quarry') {
      const mGroup = new THREE.Group();
      const bodyColor =
        tile.biome === 'arabis'
          ? '#c28f5e'
          : tile.biome === 'hann'
            ? '#6c7a76'
            : tile.biome === 'katumba'
              ? '#5d7260'
              : tile.biome === 'ragnar'
                ? '#7892a8'
                : '#7b8794';
      const capColor = tile.biome === 'arabis' ? '#e7c99b' : tile.biome === 'ragnar' ? '#e0f2fe' : '#f1f5f9';
      const bodyMat = getStdMat(bodyColor, { flat: true, rough: 0.9 });
      const capMat = getStdMat(capColor, { flat: true, rough: 0.6 });
      for (const pk of [
        { ox: 0, oz: 0, r: 0.52, h: 0.95 },
        { ox: -0.32, oz: 0.22, r: 0.34, h: 0.62 },
        { ox: 0.32, oz: -0.18, r: 0.3, h: 0.55 },
      ]) {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(pk.r, pk.h, 5), bodyMat);
        cone.position.set(pk.ox, pk.h / 2 - 0.04, pk.oz);
        cone.castShadow = true;
        cone.receiveShadow = true;
        mGroup.add(cone);

        const cap = new THREE.Mesh(new THREE.ConeGeometry(pk.r * 0.38, pk.h * 0.36, 5), capMat);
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
        const tree = this.createBiomeTree(tile.biome, tp.s, anim);
        tree.position.set(x + tp.ox, topY, z + tp.oz);
        target.add(tree);
      }
    }

    if (tile.hasRuins) {
      const glbRuins = instantiateGlbRuins();
      if (glbRuins) {
        glbRuins.group.position.set(x, topY, z);
        target.add(glbRuins.group);
        if (glbRuins.hoverGem) {
          anim.hovers.push({
            obj: glbRuins.hoverGem,
            baseY: glbRuins.hoverGem.position.y,
            phase: tile.q * 1.3 + tile.r,
            amp: 0.08,
          });
        }
      } else {
        const rGroup = new THREE.Group();
        const stoneMat = getStdMat('#e2e8f0', { flat: true, rough: 0.7 });
        const goldMat = getStdMat('#fbbf24', { emissive: '#d97706', emissiveInt: 0.45, flat: true, metal: 0.4 });
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.48, 0.14, 6), stoneMat);
        base.position.y = 0.07;
        const p1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.55, 0.14), stoneMat);
        p1.position.set(-0.2, 0.35, 0);
        const p2 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.48, 0.14), stoneMat);
        p2.position.set(0.2, 0.31, 0);
        const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.18, 0), goldMat);
        gem.position.set(0, 0.65, 0);
        rGroup.add(base, p1, p2, gem);
        anim.hovers.push({ obj: gem, baseY: 0.65, phase: tile.q * 1.3 + tile.r, amp: 0.08 });
        rGroup.position.set(x, topY, z);
        target.add(rGroup);
      }
    }

    if (tile.resource) {
      const resMesh = this.createResourceMesh(tile.resource, tile.terrain === 'mountain', anim, topY);
      resMesh.position.set(x, topY, z);
      target.add(resMesh);
    }

    if (tile.building) {
      const bMesh = this.createBuildingMesh(tile.building, anim);
      bMesh.position.set(x, topY, z);
      target.add(bMesh);
    }
  }

  private createBiomeTree(biome: TribeId, scale: number, anim: TilePropAnimEntry): THREE.Group {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.28, 8), getStdMat('#7c4d2b', { rough: 0.85 }));
    trunk.position.y = 0.14;
    trunk.castShadow = true;
    g.add(trunk);

    if (biome === 'arabis') {
      trunk.scale.set(0.9, 1.55, 0.9);
      trunk.position.y = 0.22;
      const frondMat = getStdMat('#56ab42', { rough: 0.55 });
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
      const pink1 = getStdMat('#f9a8d4', { rough: 0.55 });
      const pink2 = getStdMat('#f472b6', { rough: 0.55 });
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
      const crown = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.36, 6, 10), getStdMat('#27916f', { rough: 0.55 }));
      crown.position.y = 0.48;
      crown.castShadow = true;
      g.add(crown);
    } else if (biome === 'katumba') {
      trunk.scale.set(1.1, 1.4, 1.1);
      trunk.position.y = 0.2;
      const canopy1 = new THREE.Mesh(new THREE.SphereGeometry(0.28, 10, 8), getStdMat('#15803d', { rough: 0.52 }));
      canopy1.scale.set(1.25, 0.62, 1.25);
      canopy1.position.y = 0.44;
      canopy1.castShadow = true;
      const canopy2 = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), getStdMat('#10b981', { rough: 0.5 }));
      canopy2.scale.set(1.15, 0.6, 1.15);
      canopy2.position.set(0.06, 0.58, -0.04);
      canopy2.castShadow = true;
      g.add(canopy1, canopy2);
    } else if (biome === 'ragnar') {
      const pine1 = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.36, 7), getStdMat('#2b5f6d', { rough: 0.65, flat: true }));
      pine1.position.y = 0.36;
      pine1.castShadow = true;
      const pine2 = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.3, 7), getStdMat('#387485', { rough: 0.62, flat: true }));
      pine2.position.y = 0.54;
      pine2.castShadow = true;
      const snowCap = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.18, 7), getStdMat('#f1f5f9', { rough: 0.55, flat: true }));
      snowCap.position.y = 0.68;
      g.add(pine1, pine2, snowCap);
    } else {
      const low = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 8), getStdMat('#389844', { rough: 0.58 }));
      low.scale.set(1.1, 0.85, 1.1);
      low.position.y = 0.36;
      low.castShadow = true;
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), getStdMat('#53b856', { rough: 0.55 }));
      top.position.set(0.03, 0.54, 0.02);
      top.castShadow = true;
      g.add(low, top);
    }

    g.scale.setScalar(scale);
    anim.trees.push({ obj: g, phase: Math.random() * Math.PI * 2 });
    return g;
  }

  private createResourceMesh(res: ResourceType, onMountain: boolean, anim: TilePropAnimEntry, baseY: number): THREE.Group {
    const g = new THREE.Group();
    if (res === 'fruit') {
      const bush = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), getStdMat('#2f855a', { flat: true }));
      bush.position.set(0, 0.18, 0);
      g.add(bush);
      const berryMat = getStdMat('#ef4444', { emissive: '#991b1b', emissiveInt: 0.3 });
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
      const lower = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.18, 0.08, 6), getStdMat('#fbcfe8', { flat: true }));
      lower.position.y = 0.06;
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 8), getStdMat('#ffffff', { emissive: '#bae6fd', emissiveInt: 0.5 }));
      pearl.position.y = 0.16;
      g.add(lower, pearl);
      anim.hovers.push({ obj: g, baseY, phase: Math.random() * 6, amp: 0.04 });
    } else if (res === 'cheese') {
      const wedge = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 3), getStdMat('#fbbf24', { flat: true }));
      wedge.position.set(0, 0.12, 0);
      const wedge2 = wedge.clone();
      wedge2.scale.setScalar(0.7);
      wedge2.position.set(0.22, 0.09, 0.14);
      wedge2.rotation.y = 1.2;
      g.add(wedge, wedge2);
    } else if (res === 'gem') {
      const gemMat = getStdMat('#a855f7', { emissive: '#7e22ce', emissiveInt: 0.55, flat: true, metal: 0.3 });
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
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.18, 0.18), getStdMat('#9c5221', { flat: true }));
      body.position.set(0.05, 0.16, 0.06);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 0.14), getStdMat('#7c3f16', { flat: true }));
      head.position.set(0.22, 0.21, 0.06);
      g.add(body, head);
    }
    return g;
  }

  private createBuildingMesh(type: BuildingType, anim: TilePropAnimEntry): THREE.Group {
    const glbBldg = instantiateGlbBuilding(type);
    if (glbBldg) {
      if (glbBldg.blades) anim.blades.push(glbBldg.blades);
      return glbBldg.group;
    }

    const g = new THREE.Group();
    const wood = getStdMat('#8b5a2b', { flat: true });
    const stone = getStdMat('#cbd5e1', { flat: true });
    const gold = getStdMat('#eab308', { flat: true });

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
      const sailMat = getStdMat('#f8fafc');
      for (let i = 0; i < 4; i++) {
        const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.02), sailMat);
        blade.position.y = 0.18;
        const arm = new THREE.Group();
        arm.rotation.z = (i * Math.PI) / 2;
        arm.add(blade);
        hub.add(arm);
      }
      g.add(hub);
      anim.blades.push(hub);
    } else if (type === 'coral_farm') {
      const pink = getStdMat('#fb7185', { flat: true });
      const orange = getStdMat('#fb923c', { flat: true });
      for (let i = 0; i < 4; i++) {
        const c = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), i % 2 ? pink : orange);
        c.position.set(Math.cos(i * 1.6) * 0.25, 0.12, Math.sin(i * 1.6) * 0.25);
        g.add(c);
      }
    } else if (type === 'fish_farm') {
      const dock = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.08, 0.55), wood);
      dock.position.y = 0.1;
      const hut = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.3, 4), getStdMat('#38bdf8', { flat: true }));
      hut.position.y = 0.29;
      g.add(dock, hut);
    } else if (type === 'camp') {
      const tent = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.38, 4), getStdMat('#f97316', { flat: true }));
      tent.position.y = 0.19;
      tent.castShadow = true;
      g.add(tent);
    } else if (type === 'pasture') {
      const fence = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.04, 4, 6), wood);
      fence.rotation.x = Math.PI / 2;
      fence.position.y = 0.1;
      const barn = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.24), getStdMat('#dc2626', { flat: true }));
      barn.position.y = 0.14;
      g.add(fence, barn);
    } else if (type === 'mine' || type === 'quarry') {
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.36), type === 'mine' ? wood : stone);
      frame.position.set(0, 0.42, 0.22);
      const crystal = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.14, 0),
        getStdMat('#c084fc', { emissive: '#6b21a8', emissiveInt: 0.4 })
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
    const glbCity = instantiateGlbCity(city.ownerId, city.level, city.hasWall, city.isCapital);
    if (glbCity) return glbCity;

    const g = new THREE.Group();
    const isNeutral = city.ownerId === null;
    const tribeColors = city.ownerId ? TRIBES[city.ownerId].colors : null;
    const wallMat = getStdMat('#e2e8f0', { flat: true, rough: 0.75 });
    const roofMat = getStdMat(tribeColors ? tribeColors.roof : '#94a3b8', { flat: true, rough: 0.55 });
    const accentMat = getStdMat(tribeColors ? tribeColors.accent : '#cbd5e1', { flat: true, metal: 0.3 });

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.68, 0.74, 0.08, 6), getStdMat('#cbd5e1', { flat: true }));
    base.position.y = 0.04;
    base.receiveShadow = true;
    g.add(base);

    if (isNeutral) {
      const hutRoofMat = getStdMat('#b45309', { flat: true });
      for (const [hx, hz] of [
        [-0.22, -0.15],
        [0.24, -0.12],
        [0, 0.24],
      ]) {
        const hut = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 5), wallMat);
        hut.position.set(hx, 0.15, hz);
        const roof = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.18, 5), hutRoofMat);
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
        getStdMat('#94a3b8', { side: THREE.DoubleSide, flat: true })
      );
      wallRing.position.y = 0.14;
      g.add(wallRing);
    }

    return g;
  }

  private createFogCloud(): THREE.Group {
    const g = new THREE.Group();
    const mat = getStdMat('#fbfdff', { rough: 0.85, flat: false });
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
    return g;
  }

  private rebuildTerritoryBorders(): void {
    disposeGroupChildren(this.borderGroup);
    const explored = this.engine.humanPlayer.explored;
    const dirToEdge: Array<[number, number]> = [
      [0, 1],
      [5, 0],
      [4, 5],
      [3, 4],
      [2, 3],
      [1, 2],
    ];

    const internalDashMat = getBasicMat('#fef9c3', { transparent: true, opacity: 0.9 });

    for (const tile of this.engine.tiles.values()) {
      if (!tile.ownerCityId || !explored.has(tile.key)) continue;
      const city = this.engine.cities.get(tile.ownerCityId);
      if (!city || !city.ownerId) continue;

      const owner = city.ownerId;
      const mat = getBasicMat(TRIBES[owner].colors.primary);
      const { x, z } = hexToWorld(tile.q, tile.r);
      const topY = this.tileTopY(tile) + 0.03;
      const corners = hexCorners(x, z, HEX_SIZE * 0.94);
      const neighbors = hexNeighbors(tile);

      for (let d = 0; d < 6; d++) {
        const nk = hexKey(neighbors[d].q, neighbors[d].r);
        const nt = this.engine.getTile(nk);
        const nCity = nt?.ownerCityId ? this.engine.cities.get(nt.ownerCityId) : null;
        const nOwner = nCity?.ownerId ?? null;

        const [c1, c2] = dirToEdge[d];
        const p1 = corners[c1];
        const p2 = corners[c2];
        const dx = p2.x - p1.x;
        const dz = p2.z - p1.z;
        const edgeLen = Math.hypot(dx, dz);
        const yaw = -Math.atan2(dz, dx);

        if (nOwner === owner) {
          // Internal border between two DIFFERENT cities belonging to the SAME tribe (Kota A vs Kota B)!
          if (nt && nt.ownerCityId && nt.ownerCityId !== tile.ownerCityId && tile.key < nk) {
            const borderY = Math.max(topY, this.tileTopY(nt) + 0.03) + 0.015;
            // Draw 3 crisp dashed cream-gold segments along the shared hex edge
            const dashLen = edgeLen * 0.22;
            for (const frac of [0.2, 0.5, 0.8]) {
              const dash = new THREE.Mesh(new THREE.BoxGeometry(dashLen, 0.055, 0.065), internalDashMat);
              dash.position.set(p1.x + dx * frac, borderY, p1.z + dz * frac);
              dash.rotation.y = yaw;
              this.borderGroup.add(dash);
            }
          }
          continue;
        }

        // Outer empire border (between this tribe and wilderness / rival tribe)
        const bar = new THREE.Mesh(new THREE.BoxGeometry(edgeLen, 0.065, 0.095), mat);
        bar.position.set((p1.x + p2.x) / 2, topY, (p1.z + p2.z) / 2);
        bar.rotation.y = yaw;
        this.borderGroup.add(bar);
      }
    }
  }

  /** Uses cached shared materials & pre-aligned flat hex geometries -> ZERO GPU allocations on mouse hover! */
  private rebuildHighlights(): void {
    disposeGroupChildren(this.highlightGroup);
    this.selectedPulseMeshes = [];

    const addHexLayer = (
      tileKey: string,
      opts: {
        ringColor: string;
        ringOpacity: number;
        fillColor?: string;
        fillOpacity?: number;
        dotColor?: string;
        scale?: number;
        order?: number;
        pulse?: boolean;
      }
    ) => {
      const tile = this.engine.getTile(tileKey);
      if (!tile) return;
      const { x, z } = hexToWorld(tile.q, tile.r);
      const baseY = this.tileTopY(tile) + 0.035;
      const order = opts.order ?? 10;
      const scale = opts.scale ?? 1.0;

      if (opts.fillColor && opts.fillOpacity) {
        const fillMat = getBasicMat(opts.fillColor, {
          transparent: true,
          opacity: opts.fillOpacity,
          side: THREE.DoubleSide,
          depthTest: true,
          depthWrite: false,
        });
        const fill = new THREE.Mesh(this.hexFillGeo, fillMat);
        fill.renderOrder = order;
        fill.position.set(x, baseY, z);
        fill.scale.setScalar(scale);
        this.highlightGroup.add(fill);
      }

      const ringMat = getBasicMat(opts.ringColor, {
        transparent: true,
        opacity: opts.ringOpacity,
        side: THREE.DoubleSide,
        depthTest: true,
        depthWrite: false,
      });
      const ring = new THREE.Mesh(this.ringGeo, ringMat);
      ring.renderOrder = order + 1;
      ring.position.set(x, baseY + 0.015, z);
      ring.scale.setScalar(scale);
      this.highlightGroup.add(ring);
      if (opts.pulse) this.selectedPulseMeshes.push(ring);

      // Soft x-ray outer rim on selected/attackable hexes so border stays readable behind tall trees/mountains
      if (opts.pulse) {
        const xrayMat = getBasicMat(opts.ringColor, {
          transparent: true,
          opacity: 0.36,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
        });
        const xray = new THREE.Mesh(this.ringGeo, xrayMat);
        xray.renderOrder = order + 2;
        xray.position.set(x, baseY + 0.02, z);
        xray.scale.setScalar(scale);
        this.highlightGroup.add(xray);
        this.selectedPulseMeshes.push(xray);
      }

      if (opts.dotColor) {
        const dotMat = getBasicMat(opts.dotColor, {
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
          depthTest: true,
          depthWrite: false,
        });
        const dot = new THREE.Mesh(this.dotGeo, dotMat);
        dot.renderOrder = order + 2;
        dot.position.set(x, baseY + 0.02, z);
        this.highlightGroup.add(dot);
      }
    };

    // Subtle glowing ready-unit ground ring under every friendly unit that can still act this turn!
    const visible = this.engine.getVisibleTiles(this.engine.humanTribe);
    for (const u of this.engine.getPlayerUnits(this.engine.humanTribe)) {
      if (u.tileKey === this.selectedTileKey) continue;
      if (!this.engine.canUnitAct(u)) continue;
      if (!visible.has(u.tileKey)) continue;
      addHexLayer(u.tileKey, {
        ringColor: '#38bdf8',
        ringOpacity: 0.55,
        fillColor: '#38bdf8',
        fillOpacity: 0.1,
        scale: 0.94,
        order: 8,
      });
    }

    for (const rk of this.reachableKeys) {
      addHexLayer(rk, {
        ringColor: '#22d3ee',
        ringOpacity: 0.95,
        fillColor: '#06b6d4',
        fillOpacity: 0.28,
        dotColor: '#a5f3fc',
        scale: 0.96,
        order: 10,
      });
    }
    for (const ak of this.attackableKeys) {
      addHexLayer(ak, {
        ringColor: '#ef4444',
        ringOpacity: 0.98,
        fillColor: '#dc2626',
        fillOpacity: 0.36,
        scale: 1.0,
        order: 11,
        pulse: true,
      });
    }
    if (this.confirmTargetKey) {
      addHexLayer(this.confirmTargetKey, {
        ringColor: '#facc15',
        ringOpacity: 1.0,
        fillColor: '#ef4444',
        fillOpacity: 0.44,
        scale: 1.06,
        order: 14,
        pulse: true,
      });
    }
    if (this.selectedTileKey) {
      // Highlight the FULL territory of the owning city whenever you click a city or owned resource tile!
      const selTile = this.engine.getTile(this.selectedTileKey);
      const selCityId = selTile?.ownerCityId ?? null;
      const selCity = selCityId ? this.engine.cities.get(selCityId) : null;
      const isShowingMoveRange = this.reachableKeys.length > 0 || this.attackableKeys.length > 0;

      if (selCity && selCity.ownerId && !isShowingMoveRange) {
        const explored = this.engine.humanPlayer.explored;
        const dirToEdge: Array<[number, number]> = [
          [0, 1],
          [5, 0],
          [4, 5],
          [3, 4],
          [2, 3],
          [1, 2],
        ];
        const cityGlowColor = '#fde047';
        const perimeterMat = getBasicMat('#fef08a', {
          transparent: true,
          opacity: 0.96,
          depthTest: false,
          depthWrite: false,
        });

        for (const t of this.engine.tiles.values()) {
          if (t.ownerCityId !== selCity.id || !explored.has(t.key)) continue;
          // Soft warm floor tint across every hex owned by this specific city
          if (t.key !== this.selectedTileKey) {
            addHexLayer(t.key, {
              ringColor: cityGlowColor,
              ringOpacity: t.key === selCity.tileKey ? 0.9 : 0.22,
              fillColor: cityGlowColor,
              fillOpacity: t.key === selCity.tileKey ? 0.22 : 0.13,
              scale: 0.97,
              order: 7,
            });
          }
          // Bright continuous outer glowing perimeter ONLY around this city's exact boundary!
          const { x, z } = hexToWorld(t.q, t.r);
          const topY = this.tileTopY(t) + 0.065;
          const corners = hexCorners(x, z, HEX_SIZE * 0.95);
          const neighbors = hexNeighbors(t);
          for (let d = 0; d < 6; d++) {
            const nk = hexKey(neighbors[d].q, neighbors[d].r);
            const nt = this.engine.getTile(nk);
            if (nt && nt.ownerCityId === selCity.id) continue;
            const [c1, c2] = dirToEdge[d];
            const p1 = corners[c1];
            const p2 = corners[c2];
            const dx = p2.x - p1.x;
            const dz = p2.z - p1.z;
            const edgeBar = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(dx, dz) * 1.03, 0.075, 0.105), perimeterMat);
            edgeBar.renderOrder = 14;
            edgeBar.position.set((p1.x + p2.x) / 2, topY, (p1.z + p2.z) / 2);
            edgeBar.rotation.y = -Math.atan2(dz, dx);
            this.highlightGroup.add(edgeBar);
          }
        }
      }

      addHexLayer(this.selectedTileKey, {
        ringColor: '#fde047',
        ringOpacity: 1.0,
        fillColor: '#facc15',
        fillOpacity: 0.32,
        scale: 1.02,
        order: 13,
        pulse: true,
      });
    }
    if (this.hoveredTileKey && this.hoveredTileKey !== this.selectedTileKey) {
      addHexLayer(this.hoveredTileKey, {
        ringColor: '#ffffff',
        ringOpacity: 0.65,
        fillColor: '#ffffff',
        fillOpacity: 0.12,
        scale: 0.98,
        order: 9,
      });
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
    const tile = this.engine.getTile(unit.tileKey);
    const isStealthed =
      UNITS[unit.type].abilities.includes('stealth') &&
      tile !== undefined &&
      (tile.terrain === 'forest' || tile.terrain === 'mountain');

    el.innerHTML = `
      <div class="unit-badge ${ready ? 'unit-ready' : ''} ${isGuardian ? 'unit-guardian' : ''} ${isUnique ? 'unit-unique' : ''}" style="border-color:${color}">
        ${unit.veteran ? '<span class="vet-star">★</span>' : ''}
        ${isStealthed ? '<span title="Stealthed">👁️‍🗨️</span>' : ''}
        <span class="unit-hp-num">${unit.hp}</span>
        <div class="unit-hp-bar"><div class="unit-hp-fill" style="width:${hpPct}%;background:${hpPct > 40 ? '#4ade80' : '#f87171'}"></div></div>
      </div>
    `;
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onTileClickCb(unit.tileKey, 'mouse');
    });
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
    const mat = getBasicMat(color);
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.particleGeo, mat);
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

  private clampDesiredTarget(): void {
    const maxPan = this.engine.radius * HEX_SIZE * 2.1;
    this.desiredTarget.x = Math.max(-maxPan, Math.min(maxPan, this.desiredTarget.x));
    this.desiredTarget.z = Math.max(-maxPan, Math.min(maxPan, this.desiredTarget.z));
  }

  private syncCameraNow(): void {
    this.clampDesiredTarget();
    this.target.copy(this.desiredTarget);
    this.camYaw = this.desiredYaw;
    this.camPitch = this.desiredPitch;
    this.camDist = this.desiredDist;
    this.updateCameraTransform();
  }

  private updateCameraTransform(): void {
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
    this.desiredYaw += deltaYaw;
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.style.touchAction = 'none';
    dom.addEventListener('contextmenu', (e) => e.preventDefault());

    dom.addEventListener('pointerdown', (e) => {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size === 2) {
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

    this.onWindowPointerMoveBound = (e: PointerEvent) => {
      if (this.activePointers.has(e.pointerId)) {
        this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (this.activePointers.size === 2) {
        const pts = Array.from(this.activePointers.values());
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        const angle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
        if (this.lastPinchDist > 0) {
          const deltaDist = dist - this.lastPinchDist;
          this.desiredDist = Math.max(7.5, Math.min(34, this.desiredDist - deltaDist * 0.045));
          let deltaAngle = angle - this.lastPinchAngle;
          if (deltaAngle > Math.PI) deltaAngle -= Math.PI * 2;
          if (deltaAngle < -Math.PI) deltaAngle += Math.PI * 2;
          this.desiredYaw -= deltaAngle * 0.9;
        }
        this.lastPinchDist = dist;
        this.lastPinchAngle = angle;
        return;
      }

      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      if (Math.abs(dx) > 5 || Math.abs(dy) > 5) this.dragMoved = true;

      if (this.isRotating) {
        this.desiredYaw -= dx * 0.008;
        this.desiredPitch = Math.max(0.45, Math.min(1.28, this.desiredPitch + dy * 0.005));
      } else if (this.isDragging) {
        const panSpeed = this.camDist * 0.0014;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.desiredTarget.x -= (dx * cos + dy * sin) * panSpeed;
        this.desiredTarget.z -= (-dx * sin + dy * cos) * panSpeed;
        this.clampDesiredTarget();
      } else if (e.pointerType === 'mouse') {
        this.updateHover(e.clientX, e.clientY);
      }
      this.lastPointer = { x: e.clientX, y: e.clientY };
    };

    this.onWindowPointerEndBound = (e: PointerEvent) => {
      const wasSingle = this.activePointers.size <= 1;
      this.activePointers.delete(e.pointerId);
      if (this.activePointers.size < 2) {
        this.lastPinchDist = 0;
      }
      if (wasSingle && this.isDragging && !this.dragMoved && e.target === dom) {
        const key = this.pickTile(e.clientX, e.clientY);
        if (key) this.onTileClickCb(key, e.pointerType || 'mouse');
      }
      if (this.activePointers.size === 0) {
        this.isDragging = false;
        this.isRotating = false;
      }
    };

    this.onWindowResizeBound = () => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    };

    this.onWindowKeyDownBound = (e: KeyboardEvent) => {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        this.pressedKeys.add(e.code);
      }
    };
    this.onWindowKeyUpBound = (e: KeyboardEvent) => {
      this.pressedKeys.delete(e.code);
    };
    this.onWindowBlurBound = () => {
      this.pressedKeys.clear();
      this.isDragging = false;
      this.isRotating = false;
      this.activePointers.clear();
    };

    window.addEventListener('pointermove', this.onWindowPointerMoveBound);
    window.addEventListener('pointerup', this.onWindowPointerEndBound);
    window.addEventListener('pointercancel', this.onWindowPointerEndBound);
    window.addEventListener('resize', this.onWindowResizeBound);
    window.addEventListener('keydown', this.onWindowKeyDownBound);
    window.addEventListener('keyup', this.onWindowKeyUpBound);
    window.addEventListener('blur', this.onWindowBlurBound);

    dom.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.desiredDist = Math.max(7.5, Math.min(34, this.desiredDist + e.deltaY * 0.015));
      },
      { passive: false }
    );
  }

  private findTileKeyOnAncestor(obj: THREE.Object3D | null): string | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      const tk = (cur.userData as { tileKey?: string } | undefined)?.tileKey;
      if (tk) return tk;
      cur = cur.parent;
    }
    return null;
  }

  private pickTile(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);

    const tileHits = this.raycaster.intersectObjects(this.tileGroup.children, false);
    const hitTileKey = tileHits.length > 0 ? ((tileHits[0].object.userData as { tileKey?: string }).tileKey ?? null) : null;

    // Direct 3D character mesh hit-testing! Fixes clicking characters at the edge of the screen or on tall terrain
    const unitHits = this.raycaster.intersectObjects(this.unitGroup.children, true);
    const hitUnitTileKey = unitHits.length > 0 ? this.findTileKeyOnAncestor(unitHits[0].object) : null;

    if (hitUnitTileKey) {
      // If clicking directly on an attackable enemy mesh, always prioritize targeting them!
      if (this.attackableKeys.includes(hitUnitTileKey)) return hitUnitTileKey;
      // If user is trying to move a selected unit onto a reachable hex that's behind a foreground unit, let tile win only if it's reachable
      if (hitTileKey && hitTileKey !== hitUnitTileKey && this.reachableKeys.includes(hitTileKey)) {
        return hitTileKey;
      }
      return hitUnitTileKey;
    }

    if (hitTileKey) return hitTileKey;

    // Fallback: clicking tall city spires at the top edge of the viewport still selects that city!
    const cityHits = this.raycaster.intersectObjects(this.cityGroup.children, true);
    if (cityHits.length > 0) {
      return this.findTileKeyOnAncestor(cityHits[0].object);
    }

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

    // WASD / Arrow smooth camera panning
    if (!this.isModalOpenFn() && this.pressedKeys.size > 0) {
      let forward = 0;
      let right = 0;
      if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) forward += 1;
      if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) forward -= 1;
      if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) right += 1;
      if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) right -= 1;
      if (forward !== 0 || right !== 0) {
        const speed = this.camDist * 0.72 * dt;
        const cos = Math.cos(this.camYaw);
        const sin = Math.sin(this.camYaw);
        this.desiredTarget.x += (right * cos - forward * sin) * speed;
        this.desiredTarget.z += (-right * sin - forward * cos) * speed;
        this.clampDesiredTarget();
      }
    }

    // Smooth camera exponential damping
    const damp = 1 - Math.exp(-11 * dt);
    const camMoved =
      this.target.distanceToSquared(this.desiredTarget) > 0.00001 ||
      Math.abs(this.camYaw - this.desiredYaw) > 0.0001 ||
      Math.abs(this.camPitch - this.desiredPitch) > 0.0001 ||
      Math.abs(this.camDist - this.desiredDist) > 0.0005;

    if (camMoved) {
      this.target.lerp(this.desiredTarget, damp);
      this.camYaw += (this.desiredYaw - this.camYaw) * damp;
      this.camPitch += (this.desiredPitch - this.camPitch) * damp;
      this.camDist += (this.desiredDist - this.camDist) * damp;
      this.updateCameraTransform();
    }

    // Combat & Guardian micro camera shake
    if (this.shakeIntensity > 0.004) {
      this.updateCameraTransform();
      this.camera.position.x += (Math.random() - 0.5) * this.shakeIntensity;
      this.camera.position.y += (Math.random() - 0.5) * this.shakeIntensity * 0.7;
      this.shakeIntensity *= Math.exp(-9.5 * dt);
      if (this.shakeIntensity <= 0.004) {
        this.shakeIntensity = 0;
        this.updateCameraTransform();
      }
    }

    // Ambient gentle chimney smoke rising from upgraded explored cities (Level >= 2)
    this.smokeTimer += dt;
    if (this.smokeTimer >= 0.95) {
      this.smokeTimer = 0;
      const explored = this.engine.humanPlayer.explored;
      for (const city of this.engine.cities.values()) {
        if (city.level < 2 || !explored.has(city.tileKey)) continue;
        if (Math.random() > 0.45) continue;
        const tile = this.engine.getTile(city.tileKey);
        if (!tile) continue;
        const p = hexToWorld(city.q, city.r);
        const puff = new THREE.Mesh(this.particleGeo, getStdMat('#e2e8f0', { rough: 0.95 }));
        puff.position.set(p.x + (Math.random() - 0.5) * 0.3, this.tileTopY(tile) + 0.95, p.z + (Math.random() - 0.5) * 0.3);
        puff.scale.setScalar(0.75);
        this.fxGroup.add(puff);
        this.particles.push({
          mesh: puff,
          vel: new THREE.Vector3((Math.random() - 0.5) * 0.25, 0.85, (Math.random() - 0.5) * 0.25),
          age: 0,
          maxAge: 1.1,
        });
      }
    }

    // Per-tile prop animations (windmill blades, swaying trees, bobbing clams/ruins — zero orphans!)
    for (const entry of this.tilePropAnims.values()) {
      for (const blade of entry.blades) blade.rotation.z -= dt * 1.8;
      for (const tr of entry.trees) tr.obj.rotation.z = Math.sin(t * 1.6 + tr.phase) * 0.045;
      for (const hv of entry.hovers) {
        hv.obj.position.y = hv.baseY + Math.sin(t * 2.2 + hv.phase) * hv.amp;
        hv.obj.rotation.y += dt * 1.1;
      }
    }

    // Live 3D Chibi & Guardian animations
    for (const ua of this.unitAnims) {
      if (ua.wingL && ua.wingR) {
        const flap = Math.sin(t * 5.2 + ua.phase) * 0.42;
        ua.wingL.rotation.z = 0.2 + flap;
        ua.wingR.rotation.z = -0.2 - flap;
      }
      if (ua.orbitGroup) ua.orbitGroup.rotation.y += dt * 1.9;
      if (ua.swayArm) ua.swayArm.rotation.x = Math.sin(t * 2.4 + ua.phase) * 0.1;
      if (ua.bobTarget && ua.bobAmp) {
        const baseY = ua.bobTarget.userData.baseY ?? ua.bobTarget.position.y;
        ua.bobTarget.userData.baseY = baseY;
        ua.bobTarget.position.y = baseY + Math.sin(t * 2.8 + ua.phase) * ua.bobAmp;
      }
    }

    // Gentle breathing pulse on selected & attackable hex highlights
    if (this.selectedPulseMeshes.length > 0) {
      const pulse = 1.0 + Math.sin(t * 5.2) * 0.045;
      for (const m of this.selectedPulseMeshes) {
        m.scale.setScalar(pulse);
      }
    }

    // Animated white coastal shoreline foam
    for (const f of this.foamRings) {
      const pulse = 0.98 + Math.sin(t * 2.1 + f.phase) * 0.055;
      f.mesh.scale.setScalar(pulse);
      (f.mesh.material as THREE.MeshBasicMaterial).opacity = 0.35 + Math.sin(t * 2.1 + f.phase) * 0.2;
    }

    // Fog clouds gentle drift
    for (const fh of this.fogHovers.values()) {
      fh.obj.position.y = fh.baseY + Math.sin(t * 1.4 + fh.phase) * fh.amp;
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

    // Floating sunlit motes
    for (const m of this.ambientMotes) {
      m.mesh.position.x = m.baseX + Math.sin(t * 0.6 + m.phase) * 0.6;
      m.mesh.position.y = m.baseY + Math.sin(t * 1.1 + m.phase * 1.3) * 0.35;
      m.mesh.position.z = m.baseZ + Math.cos(t * 0.5 + m.phase) * 0.6;
    }

    // Subtle rippling ocean waves on vertices
    const wPos = this.waterPlane.geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < wPos.count; i++) {
      const vx = wPos.getX(i);
      const vz = wPos.getZ(i);
      wPos.setY(i, this.waterBaseY[i] + Math.sin(vx * 0.18 + t * 1.4) * 0.06 + Math.cos(vz * 0.22 + t * 1.1) * 0.05);
    }
    wPos.needsUpdate = true;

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

    // Arcing 3D projectiles (cleanly disposed when done!)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt;
      const p = Math.min(1, pr.t / pr.duration);
      pr.mesh.position.lerpVectors(pr.from, pr.to, p);
      pr.mesh.position.y += Math.sin(p * Math.PI) * pr.arcHeight;
      pr.mesh.rotation.x += dt * 8;
      if (p >= 1) {
        this.fxGroup.remove(pr.mesh);
        disposeObject3D(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }

    // Expanding shockwave / aura rings (cleanly disposed when done!)
    for (let i = this.ringWaves.length - 1; i >= 0; i--) {
      const rw = this.ringWaves[i];
      rw.age += dt;
      const p = Math.min(1, rw.age / rw.maxAge);
      rw.mesh.scale.setScalar(0.5 + p * rw.maxScale);
      (rw.mesh.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - p);
      if (p >= 1) {
        this.fxGroup.remove(rw.mesh);
        disposeObject3D(rw.mesh);
        this.ringWaves.splice(i, 1);
      }
    }

    // Guardian summon golden sky-pillar beams
    for (let i = this.summonBeams.length - 1; i >= 0; i--) {
      const sb = this.summonBeams[i];
      sb.age += dt;
      const p = Math.min(1, sb.age / sb.maxAge);
      sb.mesh.scale.set(1 + p * 0.8, 1, 1 + p * 0.8);
      sb.mesh.rotation.y += dt * 3.5;
      (sb.mesh.material as THREE.MeshBasicMaterial).opacity = 0.72 * (1 - p);
      if (p >= 1) {
        this.fxGroup.remove(sb.mesh);
        disposeObject3D(sb.mesh);
        this.summonBeams.splice(i, 1);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.age += dt;
      if (pt.maxAge <= 0.9) pt.vel.y -= 9.5 * dt;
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

  dispose(): void {
    cancelAnimationFrame(this.animFrameId);
    window.removeEventListener('pointermove', this.onWindowPointerMoveBound);
    window.removeEventListener('pointerup', this.onWindowPointerEndBound);
    window.removeEventListener('pointercancel', this.onWindowPointerEndBound);
    window.removeEventListener('resize', this.onWindowResizeBound);
    window.removeEventListener('keydown', this.onWindowKeyDownBound);
    window.removeEventListener('keyup', this.onWindowKeyUpBound);
    window.removeEventListener('blur', this.onWindowBlurBound);
    disposeGroupChildren(this.worldGroup);
    this.hexGeo.dispose();
    this.ringGeo.dispose();
    this.hexFillGeo.dispose();
    this.dotGeo.dispose();
    this.shroudHexGeo.dispose();
    this.foamGeo.dispose();
    this.particleGeo.dispose();
    this.roadHubGeo.dispose();
    this.waterPlane.geometry.dispose();
    (this.waterPlane.material as THREE.Material).dispose();
    this.renderer.dispose();
  }
}
