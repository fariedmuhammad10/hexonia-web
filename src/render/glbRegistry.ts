import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TRIBES } from '../game/data';
import { BuildingType, TribeId, Unit } from '../game/types';
import type { BuiltUnitMesh, UnitAnimParts } from './unitModels';

const MODEL_NAMES = [
  // 6 Tribe Headgear Attachments
  'helm_frelia',
  'helm_arthunion',
  'helm_arabis',
  'helm_hann',
  'helm_katumba',
  'helm_ragnar',
  // Core 10 Classes
  'warrior',
  'guard',
  'spearman',
  'archer',
  'horseman',
  'knight',
  'swordsman',
  'cannon',
  'bomber',
  'admiral',
  // 6 Tribe Unique Units
  'arbalist',
  'paladin',
  'assassin',
  'turtle_ship',
  'jaguar_warrior',
  'berserker',
  // 12 Guardians (6 Primary + 6 Secondary)
  'stone_golem',
  'griffin',
  'ifrit',
  'tiger',
  'quetzal',
  'frost_yeti',
  'oracle',
  'priest',
  'genie',
  'priestess',
  'shaman',
  'valkyrie',
  // 3 Sculpted Warships
  'ship_boat',
  'ship_bomber',
  'ship_admiral',
  // 6 Tribe City Architectures + Neutral Village + City Wall (8)
  'city_frelia',
  'city_arthunion',
  'city_arabis',
  'city_hann',
  'city_katumba',
  'city_ragnar',
  'city_neutral',
  'city_wall',
  // 10 Resource Buildings + Ancient Ruins (11)
  'bldg_farm',
  'bldg_windmill',
  'bldg_mine',
  'bldg_quarry',
  'bldg_lumber_mill',
  'bldg_paper_mill',
  'bldg_camp',
  'bldg_pasture',
  'bldg_coral_farm',
  'bldg_fish_farm',
  'prop_ruins',
] as const;

type ModelKey = (typeof MODEL_NAMES)[number];

const templateCache = new Map<string, THREE.Group>();
const tintedMatCache = new Map<string, THREE.Material>();
const tribeFaceTex = new Map<TribeId, THREE.Texture>();
let preloadStarted = false;
let loadedCount = 0;
let readyCallbacks: Array<() => void> = [];

const sharedShadowMat = new THREE.MeshBasicMaterial({
  color: '#0f172a',
  transparent: true,
  opacity: 0.25,
  depthWrite: false,
});
sharedShadowMat.userData.shared = true;

const sharedShadowGeo = new THREE.CircleGeometry(0.36, 18);
sharedShadowGeo.userData.shared = true;

function markSharedTree(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const m = child as THREE.Mesh;
    if (m.isMesh) {
      m.castShadow = true;
      m.receiveShadow = true;
      if (m.geometry) m.geometry.userData.shared = true;
      if (m.material) {
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (mat) mat.userData.shared = true;
        }
      }
    }
  });
}

function getTribeSkinHex(tribeId: TribeId): string {
  if (tribeId === 'arabis') return '#dea876';
  if (tribeId === 'katumba') return '#cc8e5c';
  if (tribeId === 'ragnar') return '#fce0ca';
  return '#fbd7b7';
}

function getTribeMaterial(baseMat: THREE.Material, tribeId: TribeId): THREE.Material {
  const matName = baseMat.name || '';
  const customFace = tribeFaceTex.get(tribeId);
  if (
    matName !== 'TribePrimary' &&
    matName !== 'TribeSecondary' &&
    matName !== 'TribeAccent' &&
    matName !== 'TribeSkin' &&
    !(matName === 'FaceHero' && customFace)
  ) {
    baseMat.userData.shared = true;
    return baseMat;
  }

  const key = `${matName}|${tribeId}`;
  const existing = tintedMatCache.get(key);
  if (existing) return existing;

  const cloned = baseMat.clone() as THREE.MeshStandardMaterial;
  const tribe = TRIBES[tribeId];
  if (matName === 'TribePrimary') {
    cloned.color.set(tribe.colors.primary);
  } else if (matName === 'TribeSecondary') {
    cloned.color.set(tribe.colors.roof);
  } else if (matName === 'TribeAccent') {
    cloned.color.set(tribe.colors.accent);
  } else if (matName === 'TribeSkin') {
    cloned.color.set(getTribeSkinHex(tribeId));
  } else if (matName === 'FaceHero' && customFace) {
    cloned.map = customFace;
    cloned.needsUpdate = true;
  }
  cloned.userData.shared = true;
  tintedMatCache.set(key, cloned);
  return cloned;
}

function cloneForTribe(key: string, tribeId: TribeId): THREE.Group | null {
  const tpl = templateCache.get(key);
  if (!tpl) return null;
  const clone = tpl.clone(true);
  clone.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (mesh.geometry) mesh.geometry.userData.shared = true;
    if (Array.isArray(mesh.material)) {
      mesh.material = mesh.material.map((m) => getTribeMaterial(m, tribeId));
    } else if (mesh.material) {
      mesh.material = getTribeMaterial(mesh.material, tribeId);
    }
  });
  return clone;
}

function cloneSharedStatic(key: string): THREE.Group | null {
  const tpl = templateCache.get(key);
  if (!tpl) return null;
  const clone = tpl.clone(true);
  markSharedTree(clone);
  return clone;
}

function attachTribeHelm(root: THREE.Object3D, tribeId: TribeId): void {
  const helmKey = `helm_${tribeId}`;
  const sockets: THREE.Object3D[] = [];
  root.traverse((obj) => {
    if (obj.name.startsWith('HEADGEAR_MOUNT')) sockets.push(obj);
  });
  for (const sock of sockets) {
    const helm = cloneForTribe(helmKey, tribeId);
    if (helm) sock.add(helm);
  }
}

export function getGlbLoadProgress(): { loaded: number; total: number; ready: boolean } {
  return {
    loaded: loadedCount,
    total: MODEL_NAMES.length,
    ready: loadedCount >= MODEL_NAMES.length,
  };
}

export function preloadHexoniaGlbs(onProgressOrDone?: () => void): void {
  if (onProgressOrDone) readyCallbacks.push(onProgressOrDone);
  if (preloadStarted) {
    if (loadedCount >= MODEL_NAMES.length) onProgressOrDone?.();
    return;
  }
  if (typeof window === 'undefined' || typeof fetch === 'undefined') return;
  preloadStarted = true;

  const texLoader = new THREE.TextureLoader();
  const faceMaps: Array<[TribeId, string]> = [
    ['arabis', './models/face_arabis.png'],
    ['katumba', './models/face_katumba.png'],
    ['ragnar', './models/face_ragnar.png'],
  ];
  for (const [tid, url] of faceMaps) {
    texLoader.load(
      url,
      (tex) => {
        tex.flipY = false;
        tex.colorSpace = THREE.SRGBColorSpace;
        tribeFaceTex.set(tid, tex);
        tintedMatCache.delete(`FaceHero|${tid}`);
        for (const cb of readyCallbacks) cb();
      },
      undefined,
      () => {}
    );
  }

  const loader = new GLTFLoader();
  let pending = MODEL_NAMES.length;
  let notifiedMid = false;

  const notifyAll = () => {
    for (const cb of readyCallbacks) cb();
  };

  for (const name of MODEL_NAMES) {
    loader.load(
      `./models/${name}.glb`,
      (gltf) => {
        markSharedTree(gltf.scene);
        templateCache.set(name, gltf.scene);
        loadedCount++;
        pending--;
        if (!notifiedMid && loadedCount >= 14) {
          notifiedMid = true;
          notifyAll();
        }
        if (pending === 0) {
          notifyAll();
        }
      },
      undefined,
      () => {
        pending--;
        if (pending === 0) notifyAll();
      }
    );
  }
}

export function instantiateGlbUnit(unit: Unit): BuiltUnitMesh | null {
  const phase = (unit.q * 1.3 + unit.r * 2.1 + unit.id.length) % (Math.PI * 2);
  const g = new THREE.Group();

  // Naval rendering: sculpted Blender warship hull + chibi crew on deck (or Hann Turtle Ship!)
  if (unit.isNaval) {
    if (unit.type === 'turtle_ship') {
      const ship = cloneForTribe('turtle_ship', unit.ownerId);
      if (!ship) return null;
      ship.scale.setScalar(0.92);
      g.add(ship);
      const body = ship.getObjectByName('BodyPivot') ?? ship;
      return { group: g, anim: { bobTarget: body, bobAmp: 0.04, phase } };
    }

    const shipKey: ModelKey =
      unit.type === 'admiral' ? 'ship_admiral' : unit.type === 'bomber' ? 'ship_bomber' : 'ship_boat';
    const ship = cloneForTribe(shipKey, unit.ownerId);
    if (!ship) return null;
    ship.scale.setScalar(0.88);
    g.add(ship);

    const crewSocket = ship.getObjectByName('CREW_MOUNT');
    const crewKey = templateCache.has(unit.type) ? unit.type : 'warrior';
    if (crewSocket && templateCache.has(crewKey)) {
      const crew = cloneForTribe(crewKey, unit.ownerId);
      if (crew) {
        attachTribeHelm(crew, unit.ownerId);
        crew.scale.setScalar(0.46);
        crewSocket.add(crew);
      }
    }
    const body = ship.getObjectByName('BodyPivot') ?? ship;
    return { group: g, anim: { bobTarget: body, bobAmp: 0.045, phase } };
  }

  // Land units & Guardians
  const modelKey = unit.type;
  const model = cloneForTribe(modelKey, unit.ownerId);
  if (!model) return null;

  attachTribeHelm(model, unit.ownerId);

  const shadow = new THREE.Mesh(sharedShadowGeo, sharedShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  const isLarge =
    unit.type === 'stone_golem' ||
    unit.type === 'griffin' ||
    unit.type === 'ifrit' ||
    unit.type === 'tiger' ||
    unit.type === 'quetzal' ||
    unit.type === 'frost_yeti' ||
    unit.type === 'knight' ||
    unit.type === 'paladin' ||
    unit.type === 'horseman' ||
    unit.type === 'cannon';
  shadow.scale.setScalar(isLarge ? 1.32 : 0.95);
  g.add(shadow);

  const scaleFactor =
    unit.type === 'stone_golem' || unit.type === 'ifrit' || unit.type === 'frost_yeti'
      ? 1.05
      : unit.type === 'griffin' || unit.type === 'tiger' || unit.type === 'quetzal'
      ? 1.02
      : isLarge
      ? 1.04
      : 1.12;
  model.scale.setScalar(scaleFactor);
  g.add(model);

  const bobTarget = model.getObjectByName('BodyPivot') ?? model;
  const swayArm = model.getObjectByName('RightArmPivot') ?? model.getObjectByName('LeftArmPivot') ?? undefined;
  const wingL = model.getObjectByName('WingL') ?? undefined;
  const wingR = model.getObjectByName('WingR') ?? undefined;
  const orbitGroup = model.getObjectByName('OrbitGroup') ?? undefined;

  const isHovering =
    unit.type === 'griffin' ||
    unit.type === 'ifrit' ||
    unit.type === 'quetzal' ||
    unit.type === 'genie' ||
    unit.type === 'oracle' ||
    unit.type === 'priest' ||
    unit.type === 'priestess' ||
    unit.type === 'shaman' ||
    unit.type === 'valkyrie';

  const anim: UnitAnimParts = {
    bobTarget,
    bobAmp: isHovering ? 0.07 : 0.022,
    swayArm,
    wingL,
    wingR,
    orbitGroup,
    phase,
  };

  return { group: g, anim };
}

/** Instantiates a sculpted Blender 3D Tribe City (or Neutral Village) + optional City Wall & Capital Flag */
export function instantiateGlbCity(
  ownerId: TribeId | null,
  level: number,
  hasWall: boolean,
  isCapital: boolean
): THREE.Group | null {
  const key = ownerId ? `city_${ownerId}` : 'city_neutral';
  const cityModel = ownerId ? cloneForTribe(key, ownerId) : cloneSharedStatic(key);
  if (!cityModel) return null;

  const g = new THREE.Group();
  // Level scaling makes cities grow visibly grander from Level 1 -> Level 6!
  const xzScale = ownerId ? 0.96 + Math.min(level - 1, 5) * 0.05 : 0.98;
  const yScale = ownerId ? 0.95 + Math.min(level - 1, 5) * 0.14 : 0.98;
  cityModel.scale.set(xzScale, yScale, xzScale);
  g.add(cityModel);

  if (ownerId && hasWall) {
    const wall = cloneSharedStatic('city_wall');
    if (wall) {
      wall.scale.setScalar(1.02);
      g.add(wall);
    }
  }

  if (ownerId && isCapital) {
    const accentColor = TRIBES[ownerId].colors.accent;
    const poleMat = new THREE.MeshStandardMaterial({ color: accentColor, metalness: 0.45, roughness: 0.3 });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.46, 6), poleMat);
    const topY = 0.88 * yScale;
    pole.position.set(-0.06, topY + 0.22, 0.06);
    const flag = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.13, 0.03), poleMat);
    flag.position.set(0.06, topY + 0.38, 0.06);
    g.add(pole, flag);
  }

  return g;
}

/** Instantiates a sculpted Blender 3D Resource Building and returns optional spinning blade pivot */
export function instantiateGlbBuilding(
  bType: BuildingType
): { group: THREE.Group; blades?: THREE.Object3D } | null {
  const key = `bldg_${bType}`;
  const model = cloneSharedStatic(key);
  if (!model) return null;
  model.scale.setScalar(1.06);
  const blades = model.getObjectByName('WindmillBlades') ?? undefined;
  return { group: model, blades };
}

/** Instantiates sculpted Blender 3D Ancient Ruins and returns levitating HoverGem pivot */
export function instantiateGlbRuins(): { group: THREE.Group; hoverGem?: THREE.Object3D } | null {
  const model = cloneSharedStatic('prop_ruins');
  if (!model) return null;
  model.scale.setScalar(1.02);
  const hoverGem = model.getObjectByName('HoverGem') ?? undefined;
  return { group: model, hoverGem };
}
