import * as THREE from 'three';

const stdCache = new Map<string, THREE.MeshStandardMaterial>();
const basicCache = new Map<string, THREE.MeshBasicMaterial>();

export interface StdMatOpts {
  rough?: number;
  metal?: number;
  flat?: boolean;
  emissive?: string;
  emissiveInt?: number;
  side?: THREE.Side;
  transparent?: boolean;
  opacity?: number;
}

export function getStdMat(color: string, opts: StdMatOpts = {}): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.7}|${opts.metal ?? 0.05}|${opts.flat ?? false}|${opts.emissive ?? ''}|${opts.emissiveInt ?? 0}|${opts.side ?? THREE.FrontSide}|${opts.transparent ?? false}|${opts.opacity ?? 1}`;
  let m = stdCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.rough ?? 0.7,
      metalness: opts.metal ?? 0.05,
      flatShading: opts.flat ?? false,
      emissive: opts.emissive ? new THREE.Color(opts.emissive) : undefined,
      emissiveIntensity: opts.emissiveInt ?? 0,
      side: opts.side ?? THREE.FrontSide,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
    });
    m.userData.shared = true;
    stdCache.set(key, m);
  }
  return m;
}

export interface BasicMatOpts {
  transparent?: boolean;
  opacity?: number;
  side?: THREE.Side;
  depthTest?: boolean;
  depthWrite?: boolean;
}

export function getBasicMat(color: string, opts: BasicMatOpts = {}): THREE.MeshBasicMaterial {
  const key = `${color}|${opts.transparent ?? false}|${opts.opacity ?? 1}|${opts.side ?? THREE.FrontSide}|${opts.depthTest ?? true}|${opts.depthWrite ?? true}`;
  let m = basicCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({
      color,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      depthTest: opts.depthTest ?? true,
      depthWrite: opts.depthWrite ?? true,
    });
    m.userData.shared = true;
    basicCache.set(key, m);
  }
  return m;
}

/** Disposes non-shared geometries and materials recursively to prevent WebGL VRAM leaks */
export function disposeObject3D(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.geometry && !mesh.geometry.userData?.shared) {
      mesh.geometry.dispose();
    }
    if (mesh.material) {
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of mats) {
        if (mat && !mat.userData?.shared) {
          mat.dispose();
        }
      }
    }
  });
}

export function disposeGroupChildren(group: THREE.Group): void {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3D(child);
  }
}
