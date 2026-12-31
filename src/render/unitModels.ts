import * as THREE from 'three';
import { TRIBES } from '../game/data';
import { TribeId, Unit } from '../game/types';

export interface UnitAnimParts {
  bobTarget?: THREE.Object3D;
  bobBaseY?: number;
  bobAmp?: number;
  wingL?: THREE.Object3D;
  wingR?: THREE.Object3D;
  orbitGroup?: THREE.Object3D;
  phase: number;
}

export interface BuiltUnitMesh {
  group: THREE.Group;
  anim: UnitAnimParts;
}

function mat(color: string, opts: { rough?: number; metal?: number; emissive?: string; emissiveInt?: number } = {}): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    flatShading: true,
    roughness: opts.rough ?? 0.65,
    metalness: opts.metal ?? 0.08,
    emissive: opts.emissive ? new THREE.Color(opts.emissive) : undefined,
    emissiveIntensity: opts.emissiveInt ?? 0,
  });
}

/** Shared chibi humanoid torso + boots + arms + expressive head with eyes + tribe headgear */
function createChibiBase(
  tribeId: TribeId,
  opts: {
    armorColor?: string;
    skinColor?: string;
    hasCape?: boolean;
    helmetOverride?: 'hood' | 'tricorn' | 'crown' | 'none';
    scale?: number;
  } = {}
): { root: THREE.Group; head: THREE.Group; rightArm: THREE.Group; leftArm: THREE.Group } {
  const tribe = TRIBES[tribeId];
  const root = new THREE.Group();

  const primaryMat = mat(opts.armorColor ?? tribe.colors.primary, { rough: 0.55 });
  const accentMat = mat(tribe.colors.accent, { metal: 0.4, rough: 0.4 });
  const bootMat = mat('#3b2f2f', { rough: 0.85 });
  const skinMat = mat(opts.skinColor ?? (tribeId === 'arabis' ? '#d9a473' : '#f4d2b2'), { rough: 0.7 });
  const eyeMat = mat('#0f172a', { rough: 0.2 });
  const steelMat = mat('#cbd5e1', { metal: 0.55, rough: 0.35 });

  // Subtle colored base disc so ownership is crisp from any angle
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.05, 6), primaryMat);
  base.position.y = 0.025;
  base.receiveShadow = true;
  root.add(base);

  // Stubby chibi boots/legs
  const legGeo = new THREE.BoxGeometry(0.11, 0.16, 0.13);
  const legL = new THREE.Mesh(legGeo, bootMat);
  legL.position.set(-0.08, 0.12, 0);
  legL.castShadow = true;
  const legR = legL.clone();
  legR.position.x = 0.08;
  root.add(legL, legR);

  // Tunic / Torso
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 0.28, 6), primaryMat);
  torso.position.y = 0.32;
  torso.castShadow = true;
  root.add(torso);

  // Belt with gold buckle
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.185, 0.06, 6), bootMat);
  belt.position.y = 0.24;
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.065, 0.05), accentMat);
  buckle.position.set(0, 0.24, 0.16);
  root.add(belt, buckle);

  // Optional fluttering cape
  if (opts.hasCape) {
    const cape = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 0.04), mat(tribe.colors.roof, { rough: 0.75 }));
    cape.position.set(0, 0.3, -0.17);
    cape.rotation.x = 0.22;
    cape.castShadow = true;
    root.add(cape);
  }

  // Arms (pivoted at shoulders)
  const rightArm = new THREE.Group();
  rightArm.position.set(0.2, 0.4, 0);
  const rShoulder = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), accentMat);
  const rForearm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.19, 0.09), primaryMat);
  rForearm.position.set(0, -0.09, 0.04);
  const rHand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), skinMat);
  rHand.position.set(0, -0.18, 0.07);
  rightArm.add(rShoulder, rForearm, rHand);
  root.add(rightArm);

  const leftArm = new THREE.Group();
  leftArm.position.set(-0.2, 0.4, 0);
  const lShoulder = rShoulder.clone();
  const lForearm = rForearm.clone();
  const lHand = rHand.clone();
  leftArm.add(lShoulder, lForearm, lHand);
  root.add(leftArm);

  // Expressive oversized chibi head!
  const head = new THREE.Group();
  head.position.set(0, 0.6, 0);

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.25, 0.26), skinMat);
  skull.castShadow = true;
  head.add(skull);

  // Two cute dark eyes + determined brows
  const eyeGeo = new THREE.BoxGeometry(0.042, 0.052, 0.02);
  const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
  eyeL.position.set(-0.06, 0.01, 0.132);
  const eyeR = eyeL.clone();
  eyeR.position.x = 0.06;
  head.add(eyeL, eyeR);

  // Tribe-specific iconic headgear!
  if (opts.helmetOverride === 'hood') {
    const hood = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.26, 6), primaryMat);
    hood.position.set(0, 0.15, -0.02);
    hood.rotation.x = -0.18;
    head.add(hood);
  } else if (opts.helmetOverride === 'tricorn') {
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 3), mat('#1e293b'));
    brim.position.y = 0.14;
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.14, 6), mat('#1e293b'));
    crown.position.y = 0.2;
    const badge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.04), accentMat);
    badge.position.set(0, 0.2, 0.15);
    head.add(brim, crown, badge);
  } else if (opts.helmetOverride !== 'none') {
    if (tribeId === 'frelia') {
      // Blue-steel knight helm + golden nasal guard + blue crest
      const dome = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.15, 0.3), steelMat);
      dome.position.y = 0.12;
      const nasal = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.14, 0.04), accentMat);
      nasal.position.set(0, 0.04, 0.15);
      const plume = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 0.24), primaryMat);
      plume.position.set(0, 0.23, -0.02);
      head.add(dome, nasal, plume);
    } else if (tribeId === 'arthunion') {
      // Royal purple-gold winged visor helm + white feather crest
      const helm = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.18, 6), steelMat);
      helm.position.y = 0.13;
      const crownBand = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.195, 0.05, 6), accentMat);
      crownBand.position.y = 0.1;
      const plume = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.22, 5), mat('#f8fafc'));
      plume.position.set(0, 0.28, -0.04);
      plume.rotation.x = -0.35;
      head.add(helm, crownBand, plume);
    } else if (tribeId === 'arabis') {
      // Iconic desert wrapped turban + crimson ruby pin + face scarf
      const turban = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.075, 6, 8), mat('#fef3c7'));
      turban.rotation.x = Math.PI / 2;
      turban.position.y = 0.14;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 5), primaryMat);
      cap.position.y = 0.17;
      const ruby = new THREE.Mesh(new THREE.OctahedronGeometry(0.05, 0), mat('#ef4444', { emissive: '#991b1b', emissiveInt: 0.4 }));
      ruby.position.set(0, 0.16, 0.19);
      const wrap = new THREE.Mesh(new THREE.BoxGeometry(0.29, 0.08, 0.28), mat('#d97706'));
      wrap.position.set(0, -0.09, 0);
      head.add(turban, cap, ruby, wrap);
    } else {
      // Hann iconic wide conical bamboo/lacquer dynasty hat + gold crest!
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.18, 8), mat('#b91c1c'));
      hat.position.y = 0.18;
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.31, 0.025, 5, 8), accentMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.1;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.055, 6, 5), accentMat);
      finial.position.y = 0.28;
      head.add(hat, rim, finial);
    }
  }

  root.add(head);

  if (opts.scale) root.scale.setScalar(opts.scale);
  return { root, head, rightArm, leftArm };
}

/** Detailed low-poly Warhorse for Horseman / Knight / Paladin */
function createWarhorse(color: string, bardingColor?: string, accentColor?: string): THREE.Group {
  const g = new THREE.Group();
  const hMat = mat(color, { rough: 0.72 });
  const hoofMat = mat('#1e293b');

  // Muscular barrel body
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.22, 0.54), hMat);
  body.position.y = 0.32;
  body.castShadow = true;
  g.add(body);

  // 4 legs with hooves
  for (const [lx, lz] of [
    [-0.1, 0.18],
    [0.1, 0.18],
    [-0.1, -0.18],
    [0.1, -0.18],
  ]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.24, 0.08), hMat);
    leg.position.set(lx, 0.14, lz);
    leg.castShadow = true;
    const hoof = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.09), hoofMat);
    hoof.position.set(lx, 0.025, lz);
    g.add(leg, hoof);
  }

  // Arched neck + head + ears + mane
  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.15), hMat);
  neck.position.set(0, 0.48, 0.23);
  neck.rotation.x = 0.28;
  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.13, 0.22), hMat);
  snout.position.set(0, 0.58, 0.33);
  snout.rotation.x = 0.2;
  const earL = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.08, 4), hMat);
  earL.position.set(-0.045, 0.66, 0.26);
  const earR = earL.clone();
  earR.position.x = 0.045;
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.24, 0.06), hoofMat);
  tail.position.set(0, 0.28, -0.3);
  tail.rotation.x = -0.35;
  g.add(neck, snout, earL, earR, tail);

  // Armored caparison / barding for Knights & Paladins
  if (bardingColor) {
    const drape = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.58), mat(bardingColor, { rough: 0.5 }));
    drape.position.y = 0.31;
    g.add(drape);
    if (accentColor) {
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.33, 0.05, 0.59), mat(accentColor, { metal: 0.45 }));
      trim.position.y = 0.21;
      const headPlate = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.14, 0.12), mat('#cbd5e1', { metal: 0.6 }));
      headPlate.position.set(0, 0.6, 0.35);
      g.add(trim, headPlate);
    }
  }

  return g;
}

export function createDetailedUnitMesh(unit: Unit): BuiltUnitMesh {
  const g = new THREE.Group();
  const tribe = TRIBES[unit.ownerId];
  const primaryMat = mat(tribe.colors.primary, { rough: 0.55 });
  const accentMat = mat(tribe.colors.accent, { metal: 0.4, rough: 0.35 });
  const steelMat = mat('#cbd5e1', { metal: 0.6, rough: 0.3 });
  const woodMat = mat('#78350f', { rough: 0.85 });
  const phase = unit.q * 1.7 + unit.r * 2.3;

  // =========================================================================
  // 1. NAVAL SHIPS (Detailed Galleon, Bombship, Battleship & Hann Turtle Ship)
  // =========================================================================
  if (unit.isNaval) {
    if (unit.type === 'turtle_ship') {
      // Legendary Korean Geobukseon Dragon Ironclad!
      const hull = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.22, 0.96), woodMat);
      hull.position.y = 0.17;
      hull.castShadow = true;
      const shell = new THREE.Mesh(
        new THREE.SphereGeometry(0.4, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2),
        mat('#475569', { metal: 0.55, rough: 0.4 })
      );
      shell.scale.set(0.84, 0.62, 1.32);
      shell.position.y = 0.27;
      shell.castShadow = true;
      // Spikes along iron dome
      for (let i = -2; i <= 2; i++) {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.14, 4), steelMat);
        sp.position.set(0, 0.52 - Math.abs(i) * 0.03, i * 0.16);
        g.add(sp);
      }
      // Roaring golden dragon head at prow
      const dNeck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.2), accentMat);
      dNeck.position.set(0, 0.36, 0.52);
      dNeck.rotation.x = 0.35;
      const dHead = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.26), accentMat);
      dHead.position.set(0, 0.48, 0.64);
      const fire = new THREE.Mesh(new THREE.SphereGeometry(0.07, 6, 5), mat('#f97316', { emissive: '#ea580c', emissiveInt: 0.9 }));
      fire.position.set(0, 0.46, 0.78);
      // Oars on both flanks
      for (let side of [-1, 1]) {
        for (let k = -1; k <= 1; k++) {
          const oar = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.03, 0.04), woodMat);
          oar.position.set(side * 0.36, 0.14, k * 0.24);
          oar.rotation.z = side * -0.35;
          g.add(oar);
        }
      }
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.65, 5), woodMat);
      mast.position.set(0, 0.68, -0.15);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.34), primaryMat);
      flag.position.set(0, 0.85, -0.32);
      g.add(hull, shell, dNeck, dHead, fire, mast, flag);
      return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.045, phase } };
    }

    const isBig = unit.type === 'admiral' || unit.type === 'bomber';
    const hullLen = unit.type === 'admiral' ? 0.98 : unit.type === 'bomber' ? 0.84 : 0.68;
    const hullW = isBig ? 0.46 : 0.38;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(hullW, 0.22, hullLen), woodMat);
    hull.position.y = 0.16;
    hull.castShadow = true;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(hullW - 0.06, 0.06, hullLen - 0.08), mat('#b45309'));
    deck.position.y = 0.27;
    const prow = new THREE.Mesh(new THREE.ConeGeometry(hullW * 0.56, 0.3, 4), woodMat);
    prow.rotation.x = Math.PI / 2;
    prow.rotation.y = Math.PI / 4;
    prow.position.set(0, 0.18, hullLen / 2 + 0.12);
    const stern = new THREE.Mesh(new THREE.BoxGeometry(hullW * 0.92, 0.18, 0.22), mat('#92400e'));
    stern.position.set(0, 0.34, -hullLen / 2 + 0.12);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, isBig ? 0.86 : 0.68, 5), woodMat);
    mast.position.set(0, isBig ? 0.62 : 0.52, 0.02);
    const sail = new THREE.Mesh(new THREE.BoxGeometry(isBig ? 0.54 : 0.44, isBig ? 0.48 : 0.38, 0.05), mat('#f8fafc'));
    sail.position.set(0, isBig ? 0.66 : 0.56, 0.06);
    sail.castShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(isBig ? 0.55 : 0.45, 0.14, 0.06), primaryMat);
    stripe.position.set(0, isBig ? 0.66 : 0.56, 0.065);
    const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.11, 0.22), accentMat);
    pennant.position.set(0, isBig ? 1.02 : 0.84, -0.08);
    g.add(hull, deck, prow, stern, mast, sail, stripe, pennant);

    if (isBig) {
      // Side bronze cannons + bow cannon!
      const bowGun = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.34, 6), steelMat);
      bowGun.rotation.x = Math.PI / 2;
      bowGun.position.set(0, 0.34, hullLen * 0.45);
      g.add(bowGun);
      for (const sx of [-1, 1]) {
        const sideGun = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.22, 6), mat('#334155', { metal: 0.6 }));
        sideGun.rotation.z = Math.PI / 2;
        sideGun.position.set(sx * (hullW * 0.54), 0.26, 0.05);
        g.add(sideGun);
      }
    }
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.045, phase } };
  }

  // =========================================================================
  // 2. PRIMARY GUARDIANS (Stone Golem, Griffin, Ifrit, Tiger)
  // =========================================================================
  if (unit.type === 'stone_golem') {
    const rockMat = mat('#64748b', { rough: 0.92 });
    const darkRock = mat('#475569', { rough: 0.92 });
    const mossMat = mat('#3d8b40', { rough: 0.85 });
    const runeMat = mat('#38bdf8', { emissive: '#0284c7', emissiveInt: 1.0 });

    // Stomping pillar legs
    const legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.3, 0.24), darkRock);
    legL.position.set(-0.18, 0.15, 0);
    legL.castShadow = true;
    const legR = legL.clone();
    legR.position.x = 0.18;

    // Massive hunched boulder torso + moss shoulders
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.4, 0), rockMat);
    torso.scale.set(1.15, 1.0, 0.9);
    torso.position.y = 0.58;
    torso.castShadow = true;
    const moss = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.12, 0.36), mossMat);
    moss.position.set(0, 0.88, -0.04);

    // Glowing rune core
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), runeMat);
    core.position.set(0, 0.58, 0.34);

    // Head with glowing cyan visor eyes
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.28), darkRock);
    head.position.set(0, 1.0, 0.06);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.05, 0.03), runeMat);
    eyeL.position.set(-0.07, 1.02, 0.205);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.07;

    // Giant boulder fists
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.54, 0.24), rockMat);
    armL.position.set(-0.48, 0.48, 0.08);
    armL.rotation.x = -0.2;
    armL.castShadow = true;
    const armR = armL.clone();
    armR.position.x = 0.48;

    // Orbiting floating rune pebbles!
    const orbit = new THREE.Group();
    orbit.position.y = 0.72;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.07, 0), runeMat);
      shard.position.set(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62);
      orbit.add(shard);
    }

    g.add(legL, legR, torso, moss, core, head, eyeL, eyeR, armL, armR, orbit);
    return { group: g, anim: { orbitGroup: orbit, phase } };
  }

  if (unit.type === 'griffin') {
    const lionMat = mat('#eab308', { rough: 0.65 });
    const featherMat = mat('#f8fafc', { rough: 0.6 });
    const beakMat = mat('#f59e0b', { metal: 0.2 });

    // Lion body + tail
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.25, 0.58), lionMat);
    body.position.y = 0.66;
    body.castShadow = true;
    const chest = new THREE.Mesh(new THREE.DodecahedronGeometry(0.22, 0), featherMat);
    chest.position.set(0, 0.74, 0.24);
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.34), lionMat);
    tail.position.set(0, 0.62, -0.4);
    tail.rotation.x = -0.4;

    // Eagle head + curved beak + eyes + crest
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.24), featherMat);
    head.position.set(0, 0.9, 0.34);
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.2, 4), beakMat);
    beak.rotation.x = Math.PI / 1.8;
    beak.position.set(0, 0.87, 0.5);
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.04, 0.04), mat('#0f172a'));
    eyeL.position.set(-0.11, 0.93, 0.4);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.11;

    // Articulated flapping wings!
    const wingL = new THREE.Group();
    wingL.position.set(-0.16, 0.78, 0.06);
    const wBladeL = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.32), featherMat);
    wBladeL.position.set(-0.31, 0, -0.02);
    const wTipL = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.22), primaryMat);
    wTipL.position.set(-0.54, 0, -0.06);
    wingL.add(wBladeL, wTipL);

    const wingR = new THREE.Group();
    wingR.position.set(0.16, 0.78, 0.06);
    const wBladeR = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.32), featherMat);
    wBladeR.position.set(0.31, 0, -0.02);
    const wTipR = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.05, 0.22), primaryMat);
    wTipR.position.set(0.54, 0, -0.06);
    wingR.add(wBladeR, wTipR);

    g.add(body, chest, tail, head, beak, eyeL, eyeR, wingL, wingR);
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.11, wingL, wingR, phase } };
  }

  if (unit.type === 'ifrit') {
    const flameMat = mat('#f97316', { emissive: '#ea580c', emissiveInt: 0.85 });
    const coreMat = mat('#fde047', { emissive: '#facc15', emissiveInt: 1.0 });
    const darkMat = mat('#450a0a', { rough: 0.7 });

    const vortex = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.62, 6), flameMat);
    vortex.rotation.x = Math.PI;
    vortex.position.y = 0.44;
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.3, 0), darkMat);
    torso.scale.set(1.15, 0.95, 0.85);
    torso.position.y = 0.82;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), flameMat);
    head.position.y = 1.1;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.03), coreMat);
    eyeL.position.set(-0.06, 1.12, 0.125);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.06;

    // Curved horns + Sultan crown
    const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 4), darkMat);
    hornL.position.set(-0.14, 1.24, 0);
    hornL.rotation.z = 0.45;
    const hornR = hornL.clone();
    hornR.position.x = 0.14;
    hornR.rotation.z = -0.45;
    const crown = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 5, 6), accentMat);
    crown.rotation.x = Math.PI / 2;
    crown.position.y = 1.24;

    // Flaming gauntlets
    const armL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.16), flameMat);
    armL.position.set(-0.36, 0.82, 0.1);
    armL.rotation.z = 0.35;
    const armR = armL.clone();
    armR.position.x = 0.36;
    armR.rotation.z = -0.35;

    // Orbiting fireballs!
    const orbit = new THREE.Group();
    orbit.position.y = 0.82;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.075, 6, 5), coreMat);
      orb.position.set(Math.cos(a) * 0.56, 0.08 * Math.sin(i * 2), Math.sin(a) * 0.56);
      orbit.add(orb);
    }

    g.add(vortex, torso, head, eyeL, eyeR, hornL, hornR, crown, armL, armR, orbit);
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.1, orbitGroup: orbit, phase } };
  }

  if (unit.type === 'tiger') {
    const furMat = mat('#f59e0b', { rough: 0.7 });
    const stripeMat = mat('#1e293b', { rough: 0.8 });
    const whiteMat = mat('#fef3c7');

    // Muscular tiger body + stripes
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 0.66), furMat);
    body.position.y = 0.36;
    body.castShadow = true;
    for (const sz of [-0.18, 0.0, 0.16]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.375, 0.26, 0.07), stripeMat);
      stripe.position.set(0, 0.37, sz);
      g.add(stripe);
    }
    // 4 muscular paws
    for (const [px, pz] of [
      [-0.14, 0.24],
      [0.14, 0.24],
      [-0.14, -0.24],
      [0.14, -0.24],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.26, 0.12), furMat);
      leg.position.set(px, 0.14, pz);
      leg.castShadow = true;
      const paw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.07, 0.15), whiteMat);
      paw.position.set(px, 0.035, pz + 0.02);
      g.add(leg, paw);
    }
    // Fierce head + fangs + glowing eyes + ears
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.28), furMat);
    head.position.set(0, 0.5, 0.38);
    const muzzle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.12), whiteMat);
    muzzle.position.set(0, 0.44, 0.52);
    const fangL = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.08, 4), mat('#ffffff'));
    fangL.rotation.x = Math.PI;
    fangL.position.set(-0.05, 0.38, 0.55);
    const fangR = fangL.clone();
    fangR.position.x = 0.05;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.02), mat('#fde047', { emissive: '#facc15', emissiveInt: 0.9 }));
    eyeL.position.set(-0.08, 0.54, 0.525);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.08;
    const earL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.05), furMat);
    earL.position.set(-0.12, 0.65, 0.34);
    const earR = earL.clone();
    earR.position.x = 0.12;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.38), furMat);
    tail.position.set(0, 0.42, -0.45);
    tail.rotation.x = 0.45;
    // Crimson-gold Hann war saddle
    const saddle = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.26), primaryMat);
    saddle.position.set(0, 0.5, 0.04);
    const goldPlate = new THREE.Mesh(new THREE.BoxGeometry(0.41, 0.05, 0.27), accentMat);
    goldPlate.position.set(0, 0.54, 0.04);

    g.add(body, head, muzzle, fangL, fangR, eyeL, eyeR, earL, earR, tail, saddle, goldPlate);
    return { group: g, anim: { phase } };
  }

  // =========================================================================
  // 3. SECONDARY GUARDIANS (Oracle, Priest, Genie, Priestess)
  // =========================================================================
  if (unit.type === 'genie') {
    const genieMat = mat('#22d3ee', { emissive: '#0891b2', emissiveInt: 0.65 });
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.1, 0.12, 6), accentMat);
    lamp.position.y = 0.08;
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.55, 6), genieMat);
    tail.rotation.x = Math.PI;
    tail.position.y = 0.46;
    const torso = new THREE.Mesh(new THREE.DodecahedronGeometry(0.28, 0), genieMat);
    torso.position.y = 0.84;
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.24), genieMat);
    head.position.y = 1.1;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.04, 0.02), mat('#ffffff', { emissive: '#ffffff', emissiveInt: 1 }));
    eyeL.position.set(-0.06, 1.12, 0.125);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.06;
    const turban = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.06, 6, 8), mat('#fef3c7'));
    turban.rotation.x = Math.PI / 2;
    turban.position.y = 1.24;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.06, 0), mat('#f43f5e', { emissive: '#e11d48', emissiveInt: 0.8 }));
    gem.position.set(0, 1.26, 0.16);

    const orbit = new THREE.Group();
    orbit.position.y = 0.84;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.065, 0), accentMat);
      star.position.set(Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52);
      orbit.add(star);
    }

    g.add(lamp, tail, torso, head, eyeL, eyeR, turban, gem, orbit);
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.1, orbitGroup: orbit, phase } };
  }

  if (unit.type === 'oracle' || unit.type === 'priest' || unit.type === 'priestess') {
    const robeColor = unit.type === 'oracle' ? '#2563eb' : unit.type === 'priest' ? '#f8fafc' : '#be123c';
    const glowColor = unit.type === 'priestess' ? '#34d399' : unit.type === 'oracle' ? '#38bdf8' : '#fde047';
    const glowMat = mat(glowColor, { emissive: glowColor, emissiveInt: 0.9 });

    const robe = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.66, 7), mat(robeColor, { rough: 0.6 }));
    robe.position.y = 0.36;
    robe.castShadow = true;
    const sash = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.12, 7), accentMat);
    sash.position.y = 0.36;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.23, 0.24), mat('#f4d2b2'));
    head.position.y = 0.78;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 0.02), mat('#0f172a'));
    eyeL.position.set(-0.055, 0.79, 0.125);
    const eyeR = eyeL.clone();
    eyeR.position.x = 0.055;

    // Headpiece + radiant halo
    if (unit.type === 'priest') {
      const mitre = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.28, 4), mat('#f8fafc'));
      mitre.position.y = 1.02;
      g.add(mitre);
    } else if (unit.type === 'priestess') {
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.13, 6, 5), mat('#1e293b'));
      bun.position.set(0, 0.92, -0.02);
      const pin = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.035, 0.035), accentMat);
      pin.position.set(0, 0.94, -0.02);
      g.add(bun, pin);
    } else {
      const hood = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.24, 6), mat('#1d4ed8'));
      hood.position.set(0, 0.94, -0.03);
      g.add(hood);
    }

    const halo = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.032, 5, 12), glowMat);
    halo.position.set(0, 0.86, -0.14);

    // Levitating Mystic Staff
    const staff = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 0.92, 5), accentMat);
    staff.position.set(0.26, 0.52, 0.12);
    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), glowMat);
    orb.position.set(0.26, 1.02, 0.12);

    const orbit = new THREE.Group();
    orbit.position.y = 0.6;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), glowMat);
      mote.position.set(Math.cos(a) * 0.48, 0, Math.sin(a) * 0.48);
      orbit.add(mote);
    }

    g.add(robe, sash, head, eyeL, eyeR, halo, staff, orb, orbit);
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.06, orbitGroup: orbit, phase } };
  }

  // =========================================================================
  // 4. CANNON (Wheeled Bronze Artillery + Chibi Gunner Crew!)
  // =========================================================================
  if (unit.type === 'cannon') {
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.36), woodMat);
    carriage.position.set(0.12, 0.2, 0);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.135, 0.58, 8), mat('#334155', { metal: 0.65, rough: 0.35 }));
    barrel.rotation.x = Math.PI / 2.3;
    barrel.position.set(0.12, 0.34, 0.1);
    barrel.castShadow = true;
    const muzzleRing = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 5, 8), accentMat);
    muzzleRing.position.set(0.12, 0.41, 0.38);
    const wheelL = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.06, 8), woodMat);
    wheelL.rotation.z = Math.PI / 2;
    wheelL.position.set(-0.07, 0.17, 0);
    const wheelR = wheelL.clone();
    wheelR.position.x = 0.31;
    g.add(carriage, barrel, muzzleRing, wheelL, wheelR);

    // Mini chibi gunner standing beside the cannon!
    const crew = createChibiBase(unit.ownerId, { scale: 0.72 });
    crew.root.position.set(-0.28, 0, -0.06);
    g.add(crew.root);
    return { group: g, anim: { phase } };
  }

  // =========================================================================
  // 5. CAVALRY (Horseman, Knight, Paladin)
  // =========================================================================
  if (unit.type === 'horseman' || unit.type === 'knight' || unit.type === 'paladin') {
    const isPaladin = unit.type === 'paladin';
    const isKnight = unit.type === 'knight';
    const horseColor = isPaladin ? '#f8fafc' : isKnight ? '#e2e8f0' : '#92400e';
    const horse = createWarhorse(
      horseColor,
      isPaladin ? tribe.colors.primary : isKnight ? tribe.colors.roof : undefined,
      isPaladin || isKnight ? tribe.colors.accent : undefined
    );
    g.add(horse);

    const rider = createChibiBase(unit.ownerId, {
      armorColor: isPaladin ? tribe.colors.accent : undefined,
      hasCape: isKnight || isPaladin,
      scale: 0.76,
    });
    rider.root.position.set(0, 0.36, -0.02);

    // Lance + banner or Paladin Greatsword
    if (isPaladin) {
      const sword = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.56, 0.04), mat('#fef08a', { emissive: '#eab308', emissiveInt: 0.45, metal: 0.6 }));
      sword.position.set(0, 0.12, 0.24);
      sword.rotation.x = 0.55;
      rider.rightArm.add(sword);
      const shield = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.06), primaryMat);
      shield.position.set(-0.06, -0.08, 0.16);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.07), accentMat);
      cross.position.copy(shield.position);
      rider.leftArm.add(shield, cross);
    } else {
      const lance = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.038, 0.96, 5), isKnight ? accentMat : woodMat);
      lance.rotation.x = Math.PI / 2.5;
      lance.position.set(0.04, 0.04, 0.34);
      const pennant = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.12, 0.24), primaryMat);
      pennant.position.set(0.04, 0.18, 0.64);
      rider.rightArm.add(lance, pennant);
    }
    g.add(rider.root);
    return { group: g, anim: { bobTarget: g, bobBaseY: 0, bobAmp: 0.025, phase } };
  }

  // =========================================================================
  // 6. CHIBI INFANTRY & UNIQUE LAND UNITS
  // =========================================================================
  const isAssassin = unit.type === 'assassin';
  const isArbalist = unit.type === 'arbalist';
  const isNavalOfficer = unit.type === 'bomber' || unit.type === 'admiral' || unit.type === 'turtle_ship';

  const chibi = createChibiBase(unit.ownerId, {
    armorColor: isAssassin ? '#1e293b' : undefined,
    hasCape: unit.type === 'swordsman' || isArbalist || isAssassin || unit.type === 'admiral',
    helmetOverride: unit.type === 'archer' || isAssassin ? 'hood' : isNavalOfficer ? 'tricorn' : undefined,
    scale: unit.type === 'guard' || unit.type === 'swordsman' ? 1.06 : 1.0,
  });
  g.add(chibi.root);

  if (unit.type === 'guard') {
    // Massive ornate tower shield + short spear
    const shield = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.48, 0.07), steelMat);
    shield.position.set(-0.04, -0.05, 0.18);
    shield.castShadow = true;
    const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.28, 0.08), accentMat);
    emblem.position.copy(shield.position);
    chibi.leftArm.add(shield, emblem);

    const spear = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.84, 5), woodMat);
    spear.position.set(0.04, 0.1, 0.1);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.16, 4), steelMat);
    tip.position.set(0.04, 0.56, 0.1);
    chibi.rightArm.add(spear, tip);
  } else if (unit.type === 'spearman') {
    const pike = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.08, 5), woodMat);
    pike.position.set(0.04, 0.2, 0.1);
    pike.rotation.x = 0.2;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.2, 4), steelMat);
    tip.position.set(0.04, 0.76, 0.21);
    tip.rotation.x = 0.2;
    const tassel = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.12), accentMat);
    tassel.position.set(0.04, 0.58, 0.17);
    chibi.rightArm.add(pike, tip, tassel);
  } else if (unit.type === 'archer') {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.028, 4, 8, Math.PI), woodMat);
    bow.rotation.z = -Math.PI / 2;
    bow.position.set(-0.02, -0.05, 0.18);
    chibi.leftArm.add(bow);
    const quiver = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.05, 0.24, 5), woodMat);
    quiver.position.set(-0.08, 0.38, -0.17);
    quiver.rotation.z = 0.35;
    chibi.root.add(quiver);
  } else if (unit.type === 'arbalist') {
    // Oversized heavy steel crossbow!
    const stock = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.48), woodMat);
    stock.position.set(0, -0.08, 0.24);
    const prod = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.05, 0.07), steelMat);
    prod.position.set(0, -0.07, 0.42);
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.34, 4), accentMat);
    bolt.rotation.x = Math.PI / 2;
    bolt.position.set(0, -0.03, 0.32);
    chibi.rightArm.add(stock, prod, bolt);
  } else if (unit.type === 'assassin') {
    // Twin gleaming curved daggers + crimson face mask
    const mask = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.1, 0.275), mat('#dc2626'));
    mask.position.set(0, -0.06, 0.01);
    chibi.head.add(mask);
    const d1 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.32, 0.07), steelMat);
    d1.position.set(0.02, -0.12, 0.2);
    d1.rotation.x = 0.9;
    const d2 = d1.clone();
    chibi.rightArm.add(d1);
    chibi.leftArm.add(d2);
  } else if (unit.type === 'swordsman') {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.56, 0.04), steelMat);
    blade.position.set(0.02, 0.14, 0.18);
    blade.rotation.x = 0.45;
    const guard = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.06), accentMat);
    guard.position.set(0.02, -0.08, 0.12);
    chibi.rightArm.add(blade, guard);
    const buckler = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.05, 6), steelMat);
    buckler.rotation.x = Math.PI / 2;
    buckler.position.set(-0.04, -0.12, 0.16);
    chibi.leftArm.add(buckler);
  } else if (isNavalOfficer) {
    const bomb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 7, 7), mat('#1e293b', { metal: 0.4 }));
    bomb.position.set(0.02, -0.1, 0.16);
    const spark = new THREE.Mesh(new THREE.SphereGeometry(0.045, 5, 5), mat('#f97316', { emissive: '#f97316', emissiveInt: 1 }));
    spark.position.set(0.02, 0.03, 0.16);
    chibi.rightArm.add(bomb, spark);
  } else {
    // Classic Warrior: Tribe-styled blade (Scimitar for Arabis, Dao for Hann, Broadsword for Frelia/Arthunion) + round shield
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.38, 0.06), steelMat);
    blade.position.set(0.02, 0.06, 0.16);
    blade.rotation.x = unit.ownerId === 'arabis' ? 0.65 : 0.4;
    const hilt = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.05), accentMat);
    hilt.position.set(0.02, -0.12, 0.1);
    chibi.rightArm.add(blade, hilt);

    const shield = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 6), woodMat);
    shield.rotation.x = Math.PI / 2;
    shield.position.set(-0.04, -0.12, 0.15);
    const boss = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 5), accentMat);
    boss.position.set(-0.04, -0.12, 0.18);
    chibi.leftArm.add(shield, boss);
  }

  return { group: g, anim: { bobTarget: chibi.root, bobBaseY: 0, bobAmp: 0.02, phase } };
}
