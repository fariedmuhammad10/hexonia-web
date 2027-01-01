import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { TRIBES } from '../game/data';
import { TribeId, Unit } from '../game/types';
import type { BuiltUnitMesh, UnitAnimParts } from './unitModels';

const MODEL_NAMES = [
  // Tribe Headgear Attachments
  'helm_frelia',
  'helm_arthunion',
  'helm_arabis',
  'helm_hann',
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
  // 4 Tribe Unique Units
  'arbalist',
  'paladin',
  'assassin',
  'turtle_ship',
  // 8 Guardians
  'stone_golem',
  'griffin',
  'ifrit',
  'tiger',
  'oracle',
  'priest',
  'genie',
  'priestess',
  // 3 Sculpted Warships
  'ship_boat',
  'ship_bomber',
  'ship_admiral',
] as const;

type ModelKey = (typeof MODEL_NAMES)[number];

const templateCache = new Map<string, THREE.Group>();
const tintedMatCache = new Map<string, THREE.Material>();
let arabisFaceTex: THREE.Texture | null = null;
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

function getTribeMaterial(baseMat: THREE.Material, tribeId: TribeId): THREE.Material {
  const matName = baseMat.name || '';
  if (
    matName !== 'TribePrimary' &&
    matName !== 'TribeSecondary' &&
    matName !== 'TribeAccent' &&
    matName !== 'TribeSkin' &&
    !(matName === 'FaceHero' && tribeId === 'arabis' && arabisFaceTex)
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
    cloned.color.set(tribeId === 'arabis' ? '#dea876' : '#fbd7b7');
  } else if (matName === 'FaceHero' && tribeId === 'arabis' && arabisFaceTex) {
    cloned.map = arabisFaceTex;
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
  texLoader.load(
    './models/face_arabis.png',
    (tex) => {
      tex.flipY = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      arabisFaceTex = tex;
      tintedMatCache.delete('FaceHero|arabis');
      for (const cb of readyCallbacks) cb();
    },
    undefined,
    () => {}
  );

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
        if (!notifiedMid && loadedCount >= 8) {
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

    // Mount chibi crew unit on CREW_MOUNT if available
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

  // Subtle grounded miniature contact shadow
  const shadow = new THREE.Mesh(sharedShadowGeo, sharedShadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.015;
  const isLarge =
    unit.type === 'stone_golem' ||
    unit.type === 'griffin' ||
    unit.type === 'ifrit' ||
    unit.type === 'tiger' ||
    unit.type === 'knight' ||
    unit.type === 'paladin' ||
    unit.type === 'horseman' ||
    unit.type === 'cannon';
  shadow.scale.setScalar(isLarge ? 1.32 : 0.95);
  g.add(shadow);

  // Heroic Hexonia tabletop miniature scale
  const scaleFactor =
    unit.type === 'stone_golem' || unit.type === 'ifrit'
      ? 1.05
      : unit.type === 'griffin' || unit.type === 'tiger'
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
    unit.type === 'genie' ||
    unit.type === 'oracle' ||
    unit.type === 'priest' ||
    unit.type === 'priestess';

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
