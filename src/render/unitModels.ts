import * as THREE from 'three';
import { TRIBES } from '../game/data';
import { TribeId, Unit } from '../game/types';
import { instantiateGlbUnit } from './glbRegistry';

export interface UnitAnimParts {
  bobTarget?: THREE.Object3D;
  bobAmp?: number;
  swayArm?: THREE.Object3D;
  wingL?: THREE.Object3D;
  wingR?: THREE.Object3D;
  orbitGroup?: THREE.Object3D;
  phase: number;
}

export interface BuiltUnitMesh {
  group: THREE.Group;
  anim: UnitAnimParts;
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>();
const sharedShadowDiscMat = new THREE.MeshBasicMaterial({
  color: '#0f172a',
  transparent: true,
  opacity: 0.24,
  depthWrite: false,
});
sharedShadowDiscMat.userData.shared = true;
const sharedGlintMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
sharedGlintMat.userData.shared = true;

/** Smooth toy-like Hexonia diorama material (cached so WebGL never stalls recompiling!) */
function clayMat(
  color: string,
  opts: { rough?: number; metal?: number; emissive?: string; emissiveInt?: number; flat?: boolean; doubleSide?: boolean } = {}
): THREE.MeshStandardMaterial {
  const key = `${color}|${opts.rough ?? 0.46}|${opts.metal ?? 0.08}|${opts.emissive ?? ''}|${opts.emissiveInt ?? 0}|${opts.flat ?? false}|${opts.doubleSide ?? false}`;
  const cached = materialCache.get(key);
  if (cached) return cached;
  const m = new THREE.MeshStandardMaterial({
    color,
    flatShading: opts.flat ?? false,
    roughness: opts.rough ?? 0.46,
    metalness: opts.metal ?? 0.08,
    side: opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : undefined,
    emissiveIntensity: opts.emissiveInt ?? 0,
  });
  m.userData.shared = true;
  materialCache.set(key, m);
  return m;
}

/** Soft dark contact shadow disc so every character feels grounded like a tabletop miniature */
function addShadowDisc(parent: THREE.Group, radius = 0.32): void {
  const disc = new THREE.Mesh(new THREE.CircleGeometry(radius, 18), sharedShadowDiscMat);
  disc.rotation.x = -Math.PI / 2;
  disc.position.y = 0.015;
  parent.add(disc);
}

/**
 * Sculpted Hexonia-style rounded cartoon chibi character base:
 * - Rounded capsule boots & cylindrical limbs
 * - Soft rounded tunic + sculpted pauldrons & flowing cape
 * - Iconic large smooth spherical head with glossy cartoon eyes + white catchlights + rosy cheeks
 * - Authentic sculpted tribe-specific headgear (Frelia crest helm, Arthunion royal crown helm,
 *   Arabis coiled cloth turban + jewel, Hann sloped lacquer kasa hat!)
 */
function createHexoniaFigurine(
  tribeId: TribeId,
  opts: {
    armorColor?: string;
    skinColor?: string;
    hasCape?: boolean;
    helmetOverride?: 'hood' | 'tricorn' | 'crown' | 'none';
    scale?: number;
  } = {}
): { root: THREE.Group; body: THREE.Group; head: THREE.Group; rightArm: THREE.Group; leftArm: THREE.Group } {
  const tribe = TRIBES[tribeId];
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const primaryMat = clayMat(opts.armorColor ?? tribe.colors.primary, { rough: 0.42 });
  const secondaryMat = clayMat(tribe.colors.roof, { rough: 0.48 });
  const accentMat = clayMat(tribe.colors.accent, { metal: 0.45, rough: 0.3 });
  const leatherMat = clayMat('#5c3d2e', { rough: 0.72 });
  const skinMat = clayMat(opts.skinColor ?? (tribeId === 'arabis' ? '#dfa774' : '#fbd7b7'), { rough: 0.58 });
  const cheekMat = clayMat('#f48fb1', { rough: 0.65 });
  const eyeMat = clayMat('#111827', { rough: 0.12, metal: 0.2 });
  const glintMat = sharedGlintMat;
  const steelMat = clayMat('#dce4ee', { metal: 0.58, rough: 0.26 });

  addShadowDisc(root, 0.31);

  // Cute rounded boots/feet (Capsules!)
  const bootGeo = new THREE.CapsuleGeometry(0.068, 0.08, 6, 10);
  const legL = new THREE.Mesh(bootGeo, leatherMat);
  legL.position.set(-0.095, 0.11, 0);
  legL.castShadow = true;
  const legR = legL.clone();
  legR.position.x = 0.095;
  body.add(legL, legR);

  // Rounded chubby armored tunic
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.22, 0.3, 14), primaryMat);
  torso.position.y = 0.33;
  torso.castShadow = true;
  body.add(torso);

  // Rounded breastplate trim + belt
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.036, 8, 16), accentMat);
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 0.46;
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.065, 14), leatherMat);
  belt.position.y = 0.24;
  const buckle = new THREE.Mesh(new THREE.SphereGeometry(0.048, 8, 8), accentMat);
  buckle.scale.set(1.2, 0.9, 0.5);
  buckle.position.set(0, 0.24, 0.205);
  body.add(collar, belt, buckle);

  // Flowing curved cape
  if (opts.hasCape) {
    const cape = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.34, 10, 1, true, Math.PI * 0.65, Math.PI * 0.7), secondaryMat);
    cape.material.side = THREE.DoubleSide;
    cape.position.set(0, 0.31, -0.05);
    cape.rotation.x = 0.16;
    cape.castShadow = true;
    body.add(cape);
  }

  // Smooth rounded arms + shoulder pauldrons + cute round hands
  const makeArm = (side: 1 | -1) => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.21, 0.42, 0.02);
    const pauldron = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), accentMat);
    pauldron.castShadow = true;
    const sleeve = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.12, 6, 10), primaryMat);
    sleeve.position.set(0, -0.1, 0.04);
    sleeve.rotation.x = -0.35;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), skinMat);
    hand.position.set(0, -0.18, 0.09);
    arm.add(pauldron, sleeve, hand);
    return arm;
  };
  const rightArm = makeArm(1);
  const leftArm = makeArm(-1);
  body.add(rightArm, leftArm);

  // === ICONIC SMOOTH ROUND HEXONIA CHIBI HEAD ===
  const head = new THREE.Group();
  head.position.set(0, 0.66, 0.01);

  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.21, 16, 14), skinMat);
  skull.scale.set(1.02, 0.96, 0.98);
  skull.castShadow = true;
  head.add(skull);

  // Glossy cartoon eyes with white catchlights!
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), eyeMat);
    eye.position.set(sx * 0.072, -0.005, 0.182);
    const glint = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), glintMat);
    glint.position.set(sx * 0.064, 0.008, 0.212);
    const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), cheekMat);
    cheek.scale.set(1.2, 0.7, 0.4);
    cheek.position.set(sx * 0.115, -0.052, 0.165);
    head.add(eye, glint, cheek);
  }

  // Cute round nose
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 6), skinMat);
  nose.position.set(0, -0.03, 0.205);
  head.add(nose);

  // === TRIBE-AUTHENTIC SCULPTED HEADGEAR ===
  if (opts.helmetOverride === 'hood') {
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.65), primaryMat);
    hood.rotation.x = -0.35;
    hood.position.y = 0.02;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.26, 10), primaryMat);
    tail.rotation.x = -1.1;
    tail.position.set(0, 0.1, -0.2);
    head.add(hood, tail);
  } else if (opts.helmetOverride === 'tricorn') {
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.055, 8, 3), clayMat('#1e293b'));
    brim.rotation.x = Math.PI / 2;
    brim.position.y = 0.14;
    const crown = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), clayMat('#1e293b'));
    crown.position.y = 0.11;
    const emblem = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), accentMat);
    emblem.position.set(0, 0.18, 0.18);
    head.add(brim, crown, emblem);
  } else if (opts.helmetOverride !== 'none') {
    if (tribeId === 'frelia') {
      // Classic Hexonia Frelia sleek Roman/Knight dome helm + golden brow + curved blue crest!
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.23, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), steelMat);
      dome.position.y = 0.02;
      dome.castShadow = true;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.225, 0.028, 8, 18), accentMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.05;
      const crest = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.048, 8, 14, Math.PI * 0.85), primaryMat);
      crest.rotation.y = Math.PI / 2;
      crest.rotation.z = 0.15;
      crest.position.set(0, 0.15, -0.02);
      head.add(dome, rim, crest);
    } else if (tribeId === 'arthunion') {
      // Arthunion royal polished helmet + golden crown points + flowing white plume!
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.228, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), steelMat);
      helm.position.y = 0.02;
      const crownRing = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.032, 8, 16), accentMat);
      crownRing.rotation.x = Math.PI / 2;
      crownRing.position.y = 0.07;
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 2 + Math.PI / 4;
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.1, 6), accentMat);
        tip.position.set(Math.cos(a) * 0.19, 0.14, Math.sin(a) * 0.19);
        head.add(tip);
      }
      const plume = new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.18, 6, 10), clayMat('#ffffff'));
      plume.rotation.x = -0.65;
      plume.position.set(0, 0.28, -0.1);
      head.add(helm, crownRing, plume);
    } else if (tribeId === 'arabis') {
      // Iconic Hexonia Arabis plush coiled cream turban + golden dome + glowing crimson gem!
      const coil1 = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.075, 10, 18), clayMat('#fff8e7', { rough: 0.6 }));
      coil1.rotation.x = Math.PI / 2;
      coil1.position.y = 0.11;
      const coil2 = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.065, 10, 16), clayMat('#fde68a', { rough: 0.55 }));
      coil2.rotation.x = Math.PI / 2;
      coil2.position.y = 0.18;
      const dome = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 8), primaryMat);
      dome.position.y = 0.2;
      const brooch = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), clayMat('#ef4444', { emissive: '#b91c1c', emissiveInt: 0.45 }));
      brooch.position.set(0, 0.15, 0.23);
      const feather = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.14, 6, 8), clayMat('#fef08a'));
      feather.rotation.x = -0.35;
      feather.position.set(0, 0.26, 0.2);
      head.add(coil1, coil2, dome, brooch, feather);
    } else {
      // Iconic Hexonia Hann sloped glossy crimson-gold conical dynasty hat (Kasa)!
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.2, 20), clayMat('#c53030', { rough: 0.35 }));
      hat.position.y = 0.19;
      hat.castShadow = true;
      const goldTrim = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.026, 8, 22), accentMat);
      goldTrim.rotation.x = Math.PI / 2;
      goldTrim.position.y = 0.1;
      const topKnob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), accentMat);
      topKnob.position.y = 0.3;
      head.add(hat, goldTrim, topKnob);
    }
  }

  body.add(head);

  // Heroic Hexonia diorama scale (~1.22x so characters pop like collectible tabletop figurines!)
  root.scale.setScalar((opts.scale ?? 1) * 1.18);
  return { root, body, head, rightArm, leftArm };
}

/** Smooth sculpted cartoon warhorse */
function createCartoonHorse(color: string, bardingColor?: string, accentColor?: string): THREE.Group {
  const g = new THREE.Group();
  const hMat = clayMat(color, { rough: 0.55 });
  const maneMat = clayMat(color === '#f8fafc' ? '#cbd5e1' : '#3b2416', { rough: 0.7 });

  addShadowDisc(g, 0.42);

  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.34, 8, 14), hMat);
  body.rotation.x = Math.PI / 2;
  body.position.y = 0.34;
  body.castShadow = true;
  g.add(body);

  for (const [lx, lz] of [
    [-0.1, 0.2],
    [0.1, 0.2],
    [-0.1, -0.2],
    [0.1, -0.2],
  ]) {
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.2, 6, 8), hMat);
    leg.position.set(lx, 0.15, lz);
    leg.castShadow = true;
    g.add(leg);
  }

  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.095, 0.22, 8, 10), hMat);
  neck.position.set(0, 0.5, 0.24);
  neck.rotation.x = 0.35;
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.14, 8, 10), hMat);
  head.rotation.x = Math.PI / 2.2;
  head.position.set(0, 0.62, 0.36);
  const mane = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.24, 6, 8), maneMat);
  mane.position.set(0, 0.54, 0.17);
  mane.rotation.x = 0.35;
  const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.22, 6, 8), maneMat);
  tail.position.set(0, 0.3, -0.35);
  tail.rotation.x = -0.45;
  g.add(neck, head, mane, tail);

  if (bardingColor) {
    const caparison = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.44, 12), clayMat(bardingColor));
    caparison.rotation.x = Math.PI / 2;
    caparison.position.y = 0.33;
    g.add(caparison);
    if (accentColor) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.185, 0.025, 6, 14), clayMat(accentColor, { metal: 0.45 }));
      band.position.set(0, 0.34, 0.18);
      const helm = new THREE.Mesh(new THREE.SphereGeometry(0.095, 10, 8), clayMat('#dce4ee', { metal: 0.55 }));
      helm.position.set(0, 0.65, 0.38);
      g.add(band, helm);
    }
  }

  g.scale.setScalar(1.1);
  return g;
}

/** Curved Crescent Scimitar / Katana or Straight Broadsword */
function createSword(tribeId: TribeId, scale = 1): THREE.Group {
  const g = new THREE.Group();
  const steel = clayMat('#e2e8f0', { metal: 0.65, rough: 0.22 });
  const gold = clayMat('#facc15', { metal: 0.5, rough: 0.3 });

  const hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8), clayMat('#5c3d2e'));
  const guard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.032, 0.04), gold);
  guard.position.y = 0.06;
  g.add(hilt, guard);

  if (tribeId === 'arabis') {
    // Genuinely curved Arabian Scimitar!
    const arc = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 6, 14, Math.PI * 0.68), steel);
    arc.scale.set(0.75, 1.15, 0.45);
    arc.position.set(0, 0.26, 0.12);
    arc.rotation.y = Math.PI / 2;
    arc.rotation.z = -0.35;
    g.add(arc);
  } else {
    const blade = new THREE.Mesh(new THREE.ConeGeometry(0.042, 0.44, 4), steel);
    blade.scale.set(0.45, 1, 1);
    blade.position.y = 0.28;
    g.add(blade);
  }
  g.scale.setScalar(scale);
  return g;
}

export function createDetailedUnitMesh(unit: Unit): BuiltUnitMesh {
  const glbBuilt = instantiateGlbUnit(unit);
  if (glbBuilt) return glbBuilt;

  const g = new THREE.Group();
  const tribe = TRIBES[unit.ownerId];
  const primaryMat = clayMat(tribe.colors.primary, { rough: 0.42 });
  const accentMat = clayMat(tribe.colors.accent, { metal: 0.45, rough: 0.3 });
  const steelMat = clayMat('#dce4ee', { metal: 0.6, rough: 0.25 });
  const woodMat = clayMat('#8b5a2b', { rough: 0.72 });
  const phase = unit.q * 1.7 + unit.r * 2.3;

  // =========================================================================
  // 1. NAVAL VESSELS (Smooth Toy Galleon, Bombship, Battleship & Turtle Ship)
  // =========================================================================
  if (unit.isNaval) {
    if (unit.type === 'turtle_ship') {
      const hull = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.56, 8, 14), woodMat);
      hull.rotation.x = Math.PI / 2;
      hull.scale.set(1.15, 0.7, 1);
      hull.position.y = 0.18;
      hull.castShadow = true;
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        clayMat('#475569', { metal: 0.55, rough: 0.35 })
      );
      dome.scale.set(0.86, 0.62, 1.32);
      dome.position.y = 0.26;
      dome.castShadow = true;
      for (let i = -2; i <= 2; i++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.14, 6), steelMat);
        sp.position.set(0, 0.51 - Math.abs(i) * 0.03, i * 0.16);
        g.add(sp);
      }
      const dNeck = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.16, 6, 10), accentMat);
      dNeck.position.set(0, 0.38, 0.52);
      dNeck.rotation.x = 0.35;
      const dHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), accentMat);
      dHead.scale.set(0.95, 0.85, 1.35);
      dHead.position.set(0, 0.5, 0.66);
      const fire = new THREE.Mesh(new THREE.SphereGeometry(0.075, 8, 8), clayMat('#f97316', { emissive: '#ea580c', emissiveInt: 0.9 }));
      fire.position.set(0, 0.48, 0.84);
      for (const side of [-1, 1]) {
        for (let k = -1; k <= 1; k++) {
          const oar = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.32, 4, 6), woodMat);
          oar.position.set(side * 0.38, 0.14, k * 0.24);
          oar.rotation.z = side * 1.15;
          g.add(oar);
        }
      }
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.68, 8), woodMat);
      mast.position.set(0, 0.68, -0.15);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.34, 0.36), primaryMat);
      flag.position.set(0, 0.86, -0.32);
      g.add(hull, dome, dNeck, dHead, fire, mast, flag);
      return { group: g, anim: { bobTarget: g, bobAmp: 0.045, phase } };
    }

    const isBig = unit.type === 'admiral' || unit.type === 'bomber';
    const hullLen = unit.type === 'admiral' ? 0.64 : unit.type === 'bomber' ? 0.52 : 0.42;
    const hullR = isBig ? 0.26 : 0.22;

    const hull = new THREE.Mesh(new THREE.CapsuleGeometry(hullR, hullLen, 8, 14), woodMat);
    hull.rotation.x = Math.PI / 2;
    hull.scale.set(1.05, 0.72, 1);
    hull.position.y = 0.17;
    hull.castShadow = true;

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, isBig ? 0.92 : 0.74, 8), woodMat);
    mast.position.set(0, isBig ? 0.62 : 0.52, 0.02);

    // Curved billowing cartoon sail!
    const sail = new THREE.Mesh(
      new THREE.CylinderGeometry(isBig ? 0.34 : 0.26, isBig ? 0.36 : 0.28, isBig ? 0.52 : 0.42, 12, 1, true, -0.8, 1.6),
      clayMat('#ffffff', { rough: 0.6 })
    );
    sail.material.side = THREE.DoubleSide;
    sail.position.set(0, isBig ? 0.68 : 0.58, -0.14);
    sail.castShadow = true;

    const sailBand = new THREE.Mesh(
      new THREE.CylinderGeometry(isBig ? 0.348 : 0.268, isBig ? 0.368 : 0.288, 0.14, 12, 1, true, -0.8, 1.6),
      primaryMat
    );
    sailBand.material.side = THREE.DoubleSide;
    sailBand.position.copy(sail.position);

    const pennant = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.24, 6), accentMat);
    pennant.rotation.x = -Math.PI / 2;
    pennant.position.set(0, isBig ? 1.08 : 0.88, -0.1);
    g.add(hull, mast, sail, sailBand, pennant);

    if (isBig) {
      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.075, 0.34, 10), clayMat('#334155', { metal: 0.65 }));
      gun.rotation.x = Math.PI / 2;
      gun.position.set(0, 0.34, hullLen * 0.68);
      g.add(gun);
    }
    return { group: g, anim: { bobTarget: g, bobAmp: 0.045, phase } };
  }

  // =========================================================================
  // 2. PRIMARY GUARDIANS (Sculpted Hexonia Boss Figurines!)
  // =========================================================================
  if (unit.type === 'stone_golem') {
    const rockMat = clayMat('#788799', { rough: 0.78 });
    const darkRock = clayMat('#526071', { rough: 0.82 });
    const mossMat = clayMat('#4caf50', { rough: 0.7 });
    const runeMat = clayMat('#38bdf8', { emissive: '#0284c7', emissiveInt: 1.0 });

    addShadowDisc(g, 0.5);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.18, 6, 10), darkRock);
      leg.position.set(sx * 0.2, 0.18, 0);
      leg.castShadow = true;
      g.add(leg);
    }
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.42, 12, 10), rockMat);
    torso.scale.set(1.15, 0.96, 0.88);
    torso.position.y = 0.66;
    torso.castShadow = true;
    const moss = new THREE.Mesh(new THREE.SphereGeometry(0.32, 10, 8), mossMat);
    moss.scale.set(1.3, 0.45, 0.9);
    moss.position.set(0, 0.98, -0.04);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), runeMat);
    core.position.set(0, 0.66, 0.36);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), darkRock);
    head.scale.set(1.08, 0.92, 0.95);
    head.position.set(0, 1.12, 0.08);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), runeMat);
      eye.position.set(sx * 0.09, 1.14, 0.29);
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.36, 6, 10), rockMat);
      arm.position.set(sx * 0.52, 0.56, 0.1);
      arm.rotation.x = -0.25;
      arm.castShadow = true;
      g.add(eye, arm);
    }

    const orbit = new THREE.Group();
    orbit.position.y = 0.8;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), runeMat);
      shard.position.set(Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68);
      orbit.add(shard);
    }
    g.add(torso, moss, core, head, orbit);
    return { group: g, anim: { orbitGroup: orbit, bobTarget: g, bobAmp: 0.025, phase } };
  }

  if (unit.type === 'griffin') {
    const lionMat = clayMat('#f5b935', { rough: 0.5 });
    const featherMat = clayMat('#ffffff', { rough: 0.5 });
    const beakMat = clayMat('#f59e0b', { rough: 0.35 });
    addShadowDisc(g, 0.45);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.18, 0.36, 8, 12), lionMat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.76;
    body.castShadow = true;
    const chest = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 10), featherMat);
    chest.position.set(0, 0.84, 0.22);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 12, 10), featherMat);
    head.position.set(0, 1.04, 0.36);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 8), beakMat);
    beak.rotation.x = Math.PI / 1.85;
    beak.position.set(0, 1.0, 0.54);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), clayMat('#0f172a', { rough: 0.1 }));
      eye.position.set(sx * 0.12, 1.08, 0.46);
      g.add(eye);
    }
    const wingL = new THREE.Group();
    wingL.position.set(-0.18, 0.88, 0.06);
    const wL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.34), featherMat);
    wL.position.set(-0.34, 0, -0.02);
    const wLT = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.24), primaryMat);
    wLT.position.set(-0.6, 0, -0.06);
    wingL.add(wL, wLT);

    const wingR = new THREE.Group();
    wingR.position.set(0.18, 0.88, 0.06);
    const wR = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.06, 0.34), featherMat);
    wR.position.set(0.34, 0, -0.02);
    const wRT = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.05, 0.24), primaryMat);
    wRT.position.set(0.6, 0, -0.06);
    wingR.add(wR, wRT);

    g.add(body, chest, head, beak, wingL, wingR);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.12, wingL, wingR, phase } };
  }

  if (unit.type === 'ifrit') {
    const flameMat = clayMat('#ff6b1a', { emissive: '#ea580c', emissiveInt: 0.85 });
    const coreMat = clayMat('#fde047', { emissive: '#facc15', emissiveInt: 1.0 });
    const darkMat = clayMat('#5c1111', { rough: 0.55 });
    addShadowDisc(g, 0.42);

    const vortex = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.68, 12), flameMat);
    vortex.rotation.x = Math.PI;
    vortex.position.y = 0.46;
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 12), darkMat);
    torso.scale.set(1.15, 0.95, 0.85);
    torso.position.y = 0.88;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.21, 14, 12), flameMat);
    head.position.y = 1.22;
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), coreMat);
      eye.position.set(sx * 0.08, 1.24, 0.185);
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.24, 8), darkMat);
      horn.position.set(sx * 0.15, 1.38, 0);
      horn.rotation.z = sx * -0.45;
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.26, 6, 10), flameMat);
      arm.position.set(sx * 0.38, 0.88, 0.1);
      arm.rotation.z = sx * -0.35;
      g.add(eye, horn, arm);
    }
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.038, 8, 14), accentMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 1.36;

    const orbit = new THREE.Group();
    orbit.position.y = 0.88;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.085, 8, 8), coreMat);
      orb.position.set(Math.cos(a) * 0.6, 0.08 * Math.sin(i * 2), Math.sin(a) * 0.6);
      orbit.add(orb);
    }
    g.add(vortex, torso, head, crown, orbit);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.11, orbitGroup: orbit, phase } };
  }

  if (unit.type === 'tiger') {
    const furMat = clayMat('#f59e0b', { rough: 0.55 });
    const stripeMat = clayMat('#1e293b', { rough: 0.65 });
    const whiteMat = clayMat('#fff7ed');
    addShadowDisc(g, 0.48);

    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.42, 8, 14), furMat);
    body.rotation.x = Math.PI / 2;
    body.position.y = 0.38;
    body.castShadow = true;
    for (const sz of [-0.18, 0.0, 0.16]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.202, 0.028, 6, 14), stripeMat);
      ring.position.set(0, 0.38, sz);
      g.add(ring);
    }
    for (const [px, pz] of [
      [-0.14, 0.24],
      [0.14, 0.24],
      [-0.14, -0.24],
      [0.14, -0.24],
    ]) {
      const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.18, 6, 8), furMat);
      leg.position.set(px, 0.16, pz);
      leg.castShadow = true;
      const paw = new THREE.Mesh(new THREE.SphereGeometry(0.078, 8, 6), whiteMat);
      paw.scale.set(1, 0.65, 1.2);
      paw.position.set(px, 0.05, pz + 0.03);
      g.add(leg, paw);
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), furMat);
    head.position.set(0, 0.54, 0.4);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), whiteMat);
    muzzle.scale.set(1.2, 0.8, 0.9);
    muzzle.position.set(0, 0.48, 0.58);
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), clayMat('#fde047', { emissive: '#facc15', emissiveInt: 0.9 }));
      eye.position.set(sx * 0.09, 0.58, 0.58);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), furMat);
      ear.position.set(sx * 0.15, 0.72, 0.36);
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.09, 6), clayMat('#ffffff'));
      fang.rotation.x = Math.PI;
      fang.position.set(sx * 0.055, 0.4, 0.62);
      g.add(eye, ear, fang);
    }
    const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.04, 0.36, 6, 8), furMat);
    tail.position.set(0, 0.44, -0.46);
    tail.rotation.x = 0.55;
    const saddle = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.26, 12), primaryMat);
    saddle.rotation.x = Math.PI / 2;
    saddle.position.set(0, 0.4, 0.04);
    g.add(body, head, muzzle, tail, saddle);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.025, phase } };
  }

  // =========================================================================
  // 3. SECONDARY GUARDIANS (Oracle, Priest, Genie, Priestess)
  // =========================================================================
  if (unit.type === 'genie') {
    const genieMat = clayMat('#22d3ee', { emissive: '#0891b2', emissiveInt: 0.6 });
    addShadowDisc(g, 0.38);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), accentMat);
    lamp.scale.set(1.4, 0.75, 1);
    lamp.position.y = 0.09;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.58, 12), genieMat);
    tail.rotation.x = Math.PI;
    tail.position.y = 0.48;
    const torso = new THREE.Mesh(new THREE.SphereGeometry(0.28, 14, 12), genieMat);
    torso.position.y = 0.88;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 12), genieMat);
    head.position.y = 1.2;
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.036, 8, 6), clayMat('#ffffff', { emissive: '#ffffff', emissiveInt: 1 }));
      eye.position.set(sx * 0.07, 1.22, 0.175);
      g.add(eye);
    }
    const turban = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.068, 10, 16), clayMat('#fff8e7'));
    turban.rotation.x = Math.PI / 2;
    turban.position.y = 1.33;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), clayMat('#f43f5e', { emissive: '#e11d48', emissiveInt: 0.8 }));
    gem.position.set(0, 1.35, 0.19);
    const orbit = new THREE.Group();
    orbit.position.y = 0.88;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), accentMat);
      star.position.set(Math.cos(a) * 0.56, 0, Math.sin(a) * 0.56);
      orbit.add(star);
    }
    g.add(lamp, tail, torso, head, turban, gem, orbit);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.1, orbitGroup: orbit, phase } };
  }

  if (unit.type === 'oracle' || unit.type === 'priest' || unit.type === 'priestess') {
    const robeColor = unit.type === 'oracle' ? '#2563eb' : unit.type === 'priest' ? '#f8fafc' : '#be123c';
    const glowColor = unit.type === 'priestess' ? '#34d399' : unit.type === 'oracle' ? '#38bdf8' : '#fde047';
    const glowMat = clayMat(glowColor, { emissive: glowColor, emissiveInt: 0.9 });
    addShadowDisc(g, 0.36);

    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.72, 16), clayMat(robeColor, { rough: 0.5 }));
    robe.position.y = 0.38;
    robe.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 14), clayMat('#fbd7b7'));
    head.position.y = 0.84;
    for (const sx of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), clayMat('#0f172a', { rough: 0.1 }));
      eye.position.set(sx * 0.065, 0.85, 0.175);
      g.add(eye);
    }
    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.034, 8, 18), glowMat);
    halo.position.set(0, 0.92, -0.15);
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.98, 8), accentMat);
    staff.position.set(0.28, 0.54, 0.12);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.12, 0), glowMat);
    orb.position.set(0.28, 1.08, 0.12);
    const orbit = new THREE.Group();
    orbit.position.y = 0.62;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), glowMat);
      mote.position.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
      orbit.add(mote);
    }
    g.add(robe, head, halo, staff, orb, orbit);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.065, orbitGroup: orbit, phase } };
  }

  // =========================================================================
  // 4. CANNON + CHIBI CREW
  // =========================================================================
  if (unit.type === 'cannon') {
    addShadowDisc(g, 0.44);
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.36), woodMat);
    carriage.position.set(0.14, 0.2, 0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.14, 0.62, 14), clayMat('#334155', { metal: 0.68, rough: 0.28 }));
    barrel.rotation.x = Math.PI / 2.3;
    barrel.position.set(0.14, 0.36, 0.1);
    barrel.castShadow = true;
    const muzzle = new THREE.Mesh(new THREE.TorusGeometry(0.095, 0.026, 8, 14), accentMat);
    muzzle.position.set(0.14, 0.44, 0.4);
    const wheelL = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.06, 14), woodMat);
    wheelL.rotation.z = Math.PI / 2;
    wheelL.position.set(-0.06, 0.18, 0);
    const wheelR = wheelL.clone();
    wheelR.position.x = 0.34;
    g.add(carriage, barrel, muzzle, wheelL, wheelR);

    const crew = createHexoniaFigurine(unit.ownerId, { scale: 0.68 });
    crew.root.position.set(-0.28, 0, -0.06);
    g.add(crew.root);
    return { group: g, anim: { bobTarget: crew.body, bobAmp: 0.015, phase } };
  }

  // =========================================================================
  // 5. CAVALRY (Horseman, Knight, Paladin)
  // =========================================================================
  if (unit.type === 'horseman' || unit.type === 'knight' || unit.type === 'paladin') {
    const isPaladin = unit.type === 'paladin';
    const isKnight = unit.type === 'knight';
    const horse = createCartoonHorse(
      isPaladin ? '#f8fafc' : isKnight ? '#e2e8f0' : '#9c5a2b',
      isPaladin ? tribe.colors.primary : isKnight ? tribe.colors.roof : undefined,
      isPaladin || isKnight ? tribe.colors.accent : undefined
    );
    g.add(horse);

    const rider = createHexoniaFigurine(unit.ownerId, {
      armorColor: isPaladin ? tribe.colors.accent : undefined,
      hasCape: isKnight || isPaladin,
      scale: 0.72,
    });
    rider.root.position.set(0, 0.42, -0.02);

    if (isPaladin) {
      const sword = createSword('frelia', 1.25);
      sword.position.set(0.04, -0.1, 0.18);
      sword.rotation.x = 0.55;
      rider.rightArm.add(sword);
      const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.14, 0.06, 12), primaryMat);
      shield.rotation.x = Math.PI / 2;
      shield.position.set(-0.04, -0.1, 0.18);
      rider.leftArm.add(shield);
    } else {
      const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.04, 1.05, 8), isKnight ? accentMat : woodMat);
      lance.rotation.x = Math.PI / 2.5;
      lance.position.set(0.04, 0.02, 0.36);
      const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.13, 0.25), primaryMat);
      pennant.position.set(0.04, 0.18, 0.68);
      rider.rightArm.add(lance, pennant);
    }
    g.add(rider.root);
    return { group: g, anim: { bobTarget: g, bobAmp: 0.025, swayArm: rider.rightArm, phase } };
  }

  // =========================================================================
  // 6. HEXONIA CHIBI INFANTRY & UNIQUE LAND UNITS
  // =========================================================================
  const isAssassin = unit.type === 'assassin';
  const isArbalist = unit.type === 'arbalist';
  const isNavalOfficer = unit.type === 'bomber' || unit.type === 'admiral' || unit.type === 'turtle_ship';

  const fig = createHexoniaFigurine(unit.ownerId, {
    armorColor: isAssassin ? '#1e293b' : undefined,
    hasCape: unit.type === 'swordsman' || isArbalist || isAssassin || unit.type === 'admiral',
    helmetOverride: unit.type === 'archer' || isAssassin ? 'hood' : isNavalOfficer ? 'tricorn' : undefined,
    scale: unit.type === 'guard' || unit.type === 'swordsman' ? 1.06 : 1.0,
  });
  g.add(fig.root);

  if (unit.type === 'guard') {
    // Curved Roman/Medieval Tower Shield + Spear
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.24, 0.24, 0.44, 12, 1, true, -0.75, 1.5),
      steelMat
    );
    shield.material.side = THREE.DoubleSide;
    shield.position.set(0.04, -0.06, 0.02);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), accentMat);
    boss.position.set(0.04, -0.06, 0.25);
    fig.leftArm.add(shield, boss);

    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.88, 8), woodMat);
    spear.position.set(0.04, 0.14, 0.12);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 6), steelMat);
    tip.position.set(0.04, 0.62, 0.12);
    fig.rightArm.add(spear, tip);
  } else if (unit.type === 'spearman') {
    const pike = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 1.12, 8), woodMat);
    pike.position.set(0.04, 0.2, 0.12);
    pike.rotation.x = 0.22;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 6), steelMat);
    tip.position.set(0.04, 0.78, 0.24);
    tip.rotation.x = 0.22;
    const tassel = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), accentMat);
    tassel.position.set(0.04, 0.6, 0.2);
    fig.rightArm.add(pike, tip, tassel);
  } else if (unit.type === 'archer') {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.03, 8, 14, Math.PI), woodMat);
    bow.rotation.z = -Math.PI / 2;
    bow.position.set(-0.02, -0.06, 0.2);
    fig.leftArm.add(bow);
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.24, 8), woodMat);
    quiver.position.set(-0.08, 0.38, -0.2);
    quiver.rotation.z = 0.35;
    fig.body.add(quiver);
  } else if (unit.type === 'arbalist') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.48), woodMat);
    stock.position.set(0, -0.08, 0.26);
    const prod = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.028, 6, 12, Math.PI * 0.9), steelMat);
    prod.rotation.x = Math.PI / 2;
    prod.rotation.z = Math.PI;
    prod.position.set(0, -0.06, 0.44);
    fig.rightArm.add(stock, prod);
  } else if (unit.type === 'assassin') {
    const mask = new THREE.Mesh(new THREE.SphereGeometry(0.218, 14, 10, 0, Math.PI * 2, Math.PI * 0.52, Math.PI * 0.42), clayMat('#dc2626'));
    fig.head.add(mask);
    const d1 = createSword('arabis', 0.72);
    d1.position.set(0.02, -0.14, 0.14);
    d1.rotation.x = 0.95;
    const d2 = d1.clone();
    fig.rightArm.add(d1);
    fig.leftArm.add(d2);
  } else if (unit.type === 'swordsman') {
    const sword = createSword(unit.ownerId, 1.25);
    sword.position.set(0.02, -0.1, 0.16);
    sword.rotation.x = 0.5;
    fig.rightArm.add(sword);
    const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.055, 14), steelMat);
    buckler.rotation.x = Math.PI / 2;
    buckler.position.set(-0.04, -0.12, 0.17);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 6), accentMat);
    boss.position.set(-0.04, -0.12, 0.21);
    fig.leftArm.add(buckler, boss);
  } else if (isNavalOfficer) {
    const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), clayMat('#1e293b', { metal: 0.45 }));
    bomb.position.set(0.02, -0.1, 0.17);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), clayMat('#f97316', { emissive: '#f97316', emissiveInt: 1 }));
    spark.position.set(0.02, 0.04, 0.17);
    fig.rightArm.add(bomb, spark);
  } else {
    // Classic Warrior: Tribe sword/scimitar + rounded wooden/trimmed shield
    const sword = createSword(unit.ownerId, 0.95);
    sword.position.set(0.02, -0.12, 0.15);
    sword.rotation.x = 0.48;
    fig.rightArm.add(sword);

    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 14), woodMat);
    shield.rotation.x = Math.PI / 2;
    shield.position.set(-0.04, -0.12, 0.16);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.022, 6, 14), steelMat);
    rim.position.set(-0.04, -0.12, 0.16);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), accentMat);
    boss.position.set(-0.04, -0.12, 0.19);
    fig.leftArm.add(shield, rim, boss);
  }

  return { group: g, anim: { bobTarget: fig.body, bobAmp: 0.022, swayArm: fig.rightArm, phase } };
}
