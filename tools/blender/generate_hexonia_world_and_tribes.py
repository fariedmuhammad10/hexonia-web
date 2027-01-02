"""
HEXONIA: Reborn v6.0 — Sculpted Blender 5.3 World, Buildings & New Tribes Generator.

Builds and exports 27 additional collectible tabletop .glb models into `public/models/`:
  - 2 New Playable Tribes (Katumba Jungle Sun Empire & Ragnar Frostfjord Raiders):
      helm_katumba.glb, helm_ragnar.glb,
      jaguar_warrior.glb, berserker.glb,
      quetzal.glb, shaman.glb, frost_yeti.glb, valkyrie.glb
  - 6 Tribe City Architectures + Neutral Village + City Wall:
      city_frelia.glb, city_arthunion.glb, city_arabis.glb, city_hann.glb,
      city_katumba.glb, city_ragnar.glb, city_neutral.glb, city_wall.glb
  - 10 Resource Buildings + Ancient Ruins:
      bldg_farm.glb, bldg_windmill.glb, bldg_mine.glb, bldg_quarry.glb,
      bldg_lumber_mill.glb, bldg_paper_mill.glb, bldg_camp.glb, bldg_pasture.glb,
      bldg_coral_farm.glb, bldg_fish_farm.glb, prop_ruins.glb

Also renders 2 high-res Blender EEVEE showcase sheets (`showcase_v6_tribes_cities.png` &
`showcase_v6_buildings.png`) for visual verification.
"""
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from blender_helpers import (
    clear_scene,
    make_mat,
    make_palette,
    make_empty,
    finish_bm,
    add_lathe,
    add_box,
    add_sphere,
    add_cylinder,
    add_capsule,
    add_torus,
    add_chibi_head,
    add_sculpted_cape,
    animate_idle_bob,
    export_glb,
)

REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(REPO_ROOT, "public", "models")
OUT_RENDER_DIR = os.path.join(SCRIPT_DIR, "renders")
os.makedirs(OUT_MODELS_DIR, exist_ok=True)
os.makedirs(OUT_RENDER_DIR, exist_ok=True)


def make_world_palette():
    p = make_palette()
    p.update({
        "teal_feather": make_mat("MatTealFeather", "#14b8a6", rough=0.45, metal=0.05),
        "emerald": make_mat("MatEmerald", "#10b981", rough=0.40, metal=0.08),
        "emerald_dark": make_mat("MatEmeraldDark", "#047857", rough=0.52, metal=0.05),
        "frost": make_mat("MatFrost", "#bae6fd", rough=0.25, metal=0.18, emissive_hex="#38bdf8", emissive_str=0.45),
        "snow": make_mat("MatSnow", "#f1f5f9", rough=0.68, metal=0.02),
        "ice": make_mat("MatIce", "#7dd3fc", rough=0.18, metal=0.25, emissive_hex="#0ea5e9", emissive_str=0.35),
        "fur_white": make_mat("MatFurWhite", "#e2e8f0", rough=0.72, metal=0.0),
        "fur_brown": make_mat("MatFurBrown", "#78492a", rough=0.75, metal=0.0),
        "ivory": make_mat("MatIvory", "#fef9c3", rough=0.42, metal=0.05),
        "sandstone": make_mat("MatSandstone", "#e7c99b", rough=0.76, metal=0.02),
        "sandstone_dark": make_mat("MatSandstoneDark", "#c49a6c", rough=0.80, metal=0.02),
        "marble": make_mat("MatMarble", "#f1f5f9", rough=0.42, metal=0.05),
        "roof_frelia": make_mat("MatRoofFrelia", "#2563eb", rough=0.48, metal=0.05),
        "roof_arthunion": make_mat("MatRoofArthunion", "#7c3aed", rough=0.45, metal=0.08),
        "roof_arabis": make_mat("MatRoofArabis", "#f59e0b", rough=0.32, metal=0.55),
        "roof_hann": make_mat("MatRoofHann", "#b91c1c", rough=0.38, metal=0.10),
        "roof_katumba": make_mat("MatRoofKatumba", "#059669", rough=0.46, metal=0.06),
        "roof_ragnar": make_mat("MatRoofRagnar", "#0284c7", rough=0.48, metal=0.08),
        "thatch": make_mat("MatThatch", "#d99b43", rough=0.82, metal=0.0),
        "wheat": make_mat("MatWheat", "#eab308", rough=0.74, metal=0.0),
        "soil": make_mat("MatSoil", "#6b4423", rough=0.90, metal=0.0),
        "coral_pink": make_mat("MatCoralPink", "#fb7185", rough=0.50, metal=0.0),
        "coral_orange": make_mat("MatCoralOrange", "#fb923c", rough=0.50, metal=0.0),
        "coral_teal": make_mat("MatCoralTeal", "#2dd4bf", rough=0.50, metal=0.0),
        "canvas": make_mat("MatCanvas", "#fef3c7", rough=0.76, metal=0.0),
        "barn_red": make_mat("MatBarnRed", "#dc2626", rough=0.56, metal=0.04),
        "purple_gem": make_mat("MatPurpleGem", "#a855f7", rough=0.22, metal=0.15, emissive_hex="#9333ea", emissive_str=0.9),
        "lantern": make_mat("MatLantern", "#fb923c", rough=0.25, metal=0.05, emissive_hex="#f97316", emissive_str=1.5),
    })
    return p


def build_chibi_body(root, p, face_key="face_hero", tunic_mat=None, has_cape=False, skin_mat=None):
    """Reusable chunky Hexonia chibi body matching v5.0 unit proportions."""
    tunic_mat = tunic_mat or p["primary"]
    skin_mat = skin_mat or p["skin"]
    body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0))

    # Rounded boots
    for sx in (-1, 1):
        add_capsule(f"Boot_{sx}", 0.068, 0.09, p["leather"], parent=body, loc=(sx * 0.10, 0, 0.10))
        add_sphere(f"Foot_{sx}", 0.072, p["leather"], parent=body, loc=(sx * 0.10, -0.025, 0.055), scale=(1.0, 1.35, 0.72))

    # Tapered chubby tunic
    tunic_profile = [
        (0.0, 0.14),
        (0.225, 0.15),
        (0.215, 0.24),
        (0.185, 0.36),
        (0.160, 0.48),
        (0.120, 0.52),
        (0.0, 0.52),
    ]
    add_lathe("Tunic", tunic_profile, tunic_mat, parent=body, segs=18)
    add_torus("Belt", 0.205, 0.028, p["leather"], parent=body, loc=(0, 0, 0.23))
    add_box("Buckle", (0.075, 0.032, 0.062), p["accent"], parent=body, loc=(0, -0.215, 0.23), bevel=0.008)
    add_torus("Collar", 0.148, 0.032, p["accent"], parent=body, loc=(0, 0, 0.49))

    if has_cape:
        add_sculpted_cape("Cape", p["secondary"], parent=body, loc=(0, 0.135, 0.48))

    # Left and right arms with pivots
    arms = {}
    for side, name in ((-1, "LeftArmPivot"), (1, "RightArmPivot")):
        piv = make_empty(name, parent=body, loc=(side * 0.215, 0.0, 0.435))
        add_sphere(f"Pauldron_{side}", 0.088, p["accent"], parent=piv, loc=(0, 0, 0.01), scale=(1.05, 1.0, 0.92))
        add_capsule(f"Sleeve_{side}", 0.054, 0.13, tunic_mat, parent=piv, loc=(0, -0.04, -0.105), rot=(0.35, 0, 0))
        add_sphere(f"Hand_{side}", 0.062, skin_mat, parent=piv, loc=(0, -0.095, -0.195))
        arms[name] = piv

    # Sculpted chibi head + HEADGEAR_MOUNT
    head = add_chibi_head("Head", p[face_key], skin_mat, parent=body, loc=(0, 0, 0.72), radius=0.225)
    mount = make_empty("HEADGEAR_MOUNT", parent=head, loc=(0, 0, 0.0))
    return body, head, mount, arms["LeftArmPivot"], arms["RightArmPivot"]


# =============================================================================
# 1. NEW TRIBE HEADGEAR ATTACHMENTS (Katumba & Ragnar)
# =============================================================================

def build_helm_katumba(p, parent=None):
    """Feathered Aztec/Mayan gold-and-emerald sun-crown headdress."""
    root = make_empty("Helm_Katumba", parent=parent)
    # Gold sculpted headband + carved sun brow emblem
    add_torus("Band", 0.228, 0.036, p["accent"], parent=root, loc=(0, 0, 0.06))
    add_box("FrontCrest", (0.14, 0.055, 0.12), p["accent"], parent=root, loc=(0, -0.23, 0.11), bevel=0.014)
    add_sphere("JadeGem", 0.048, p["emerald_glow"], parent=root, loc=(0, -0.258, 0.115), scale=(1.0, 0.6, 1.2))
    # Cap dome
    add_lathe("Cap", [(0.22, 0.06), (0.21, 0.16), (0.14, 0.22), (0.0, 0.235)], p["primary"], parent=root, segs=18)
    # Fan of 7 sculpted sweeping jungle quetzal feathers!
    feather_mats = [p["teal_feather"], p["emerald"], p["crimson"], p["accent"], p["crimson"], p["emerald"], p["teal_feather"]]
    for i in range(7):
        ang = (i - 3) * 0.28
        f_len = 0.28 - abs(i - 3) * 0.025
        fx = math.sin(ang) * 0.18
        fz = 0.24 + math.cos(ang) * 0.08
        f = add_capsule(f"Feather_{i}", 0.036, f_len, feather_mats[i], parent=root, loc=(fx, 0.05, fz), rot=(0.25, ang, 0))
        f.scale = Vector((0.85, 0.42, 1.0))
    return root


def build_helm_ragnar(p, parent=None):
    """Iconic Nordic steel Viking horned helmet with gold rim & nasal guard."""
    root = make_empty("Helm_Ragnar", parent=parent)
    dome_prof = [
        (0.232, 0.03),
        (0.236, 0.08),
        (0.215, 0.16),
        (0.145, 0.225),
        (0.0, 0.255),
    ]
    add_lathe("Dome", dome_prof, p["steel"], parent=root, segs=20)
    add_torus("Rim", 0.234, 0.030, p["accent"], parent=root, loc=(0, 0, 0.045))
    # Protective Norse brow/nose guard
    add_box("NasalGuard", (0.045, 0.032, 0.13), p["steel"], parent=root, loc=(0, -0.238, 0.01), bevel=0.007)
    add_sphere("TopFinial", 0.052, p["accent"], parent=root, loc=(0, 0, 0.265))

    # Sweeping curved ivory Viking horns!
    for sx in (-1, 1):
        # Gold horn socket
        add_cylinder(f"HornBase_{sx}", 0.056, 0.048, 0.06, p["accent"], parent=root, loc=(sx * 0.225, -0.01, 0.13), rot=(0, sx * 1.25, 0))
        # Curved horn from 5 tapered segments
        pts = [
            (sx * 0.24, -0.01, 0.14, 0.048),
            (sx * 0.32, -0.03, 0.18, 0.042),
            (sx * 0.38, -0.05, 0.25, 0.032),
            (sx * 0.39, -0.07, 0.33, 0.020),
            (sx * 0.35, -0.09, 0.40, 0.005),
        ]
        bm = bmesh.new()
        rings = []
        segs = 10
        for px, py, pz, r in pts:
            ring = []
            for k in range(segs):
                a = 2 * math.pi * k / segs
                ring.append(bm.verts.new((px + r * math.cos(a) * 0.5, py + r * math.sin(a), pz + r * math.cos(a) * 0.85)))
            rings.append(ring)
        for j in range(len(rings) - 1):
            r0, r1 = rings[j], rings[j + 1]
            for k in range(segs):
                nk = (k + 1) % segs
                bm.faces.new((r0[k], r0[nk], r1[nk], r1[k]))
        bm.faces.new(rings[-1])
        finish_bm(f"Horn_{sx}", bm, p["ivory"], parent=root, smooth=True)
    return root


# =============================================================================
# 2. NEW TRIBE UNIQUE UNITS & GUARDIANS (6 Models)
# =============================================================================

def build_jaguar_warrior(p):
    """Katumba Unique Unit: Jaguar Pelt Warrior with Obsidian Macuahuitl & Feathered Chimalli Shield."""
    root = make_empty("JaguarWarrior_Root")
    body, head, mount, arm_l, arm_r = build_chibi_body(root, p, face_key="face_katumba", tunic_mat=p["primary"], has_cape=True)
    # Remove default headgear mount so jaguar cowl shines cleanly
    bpy.data.objects.remove(mount, do_unlink=True)

    # Sculpted Jaguar head pelt cowl over head!
    add_lathe("JaguarHood", [(0.245, 0.02), (0.255, 0.14), (0.20, 0.24), (0.0, 0.27)], p["fur_gold"], parent=head, segs=18)
    # Jaguar snout visor on top of forehead
    add_sphere("JagSnout", 0.115, p["fur_gold"], parent=head, loc=(0, -0.22, 0.18), scale=(1.1, 1.0, 0.72))
    add_sphere("JagNose", 0.042, p["obsidian"], parent=head, loc=(0, -0.32, 0.19), scale=(1.1, 0.7, 0.75))
    for sx in (-1, 1):
        add_sphere(f"JagEar_{sx}", 0.065, p["fur_gold"], parent=head, loc=(sx * 0.16, -0.02, 0.26), scale=(0.8, 0.6, 1.0))
        add_sphere(f"JagEye_{sx}", 0.035, p["emerald_glow"], parent=head, loc=(sx * 0.095, -0.245, 0.215))
        add_cylinder(f"JagFang_{sx}", 0.020, 0.004, 0.07, p["white"], parent=head, loc=(sx * 0.065, -0.28, 0.12))
    # Jaguar spots on cowl
    for sx, sy, sz in ((-0.18, 0.08, 0.18), (0.17, 0.10, 0.16), (0.0, 0.22, 0.17), (-0.12, 0.18, 0.22), (0.13, 0.18, 0.22)):
        add_sphere(f"Spot_{sx}_{sz}", 0.036, p["stripe"], parent=head, loc=(sx, sy, sz), scale=(1.0, 0.5, 1.0))

    # Obsidian-bladed Macuahuitl Warclub in Right Hand!
    club = make_empty("Macuahuitl", parent=arm_r, loc=(0.04, -0.14, -0.16), rot=(-0.45, 0.15, 0.0))
    add_cylinder("ClubGrip", 0.026, 0.028, 0.22, p["leather"], parent=club, loc=(0, 0, 0.05))
    add_box("ClubPaddle", (0.11, 0.036, 0.44), p["wood"], parent=club, loc=(0, 0, 0.36), bevel=0.010)
    for k in range(4):
        z = 0.20 + k * 0.095
        for sx in (-1, 1):
            add_box(f"ObsBlade_{sx}_{k}", (0.042, 0.022, 0.062), p["obsidian"], parent=club, loc=(sx * 0.068, 0, z), bevel=0.004)

    # Round Feathered Chimalli Shield on Left Arm!
    shield = make_empty("ChimalliShield", parent=arm_l, loc=(-0.05, -0.15, -0.14), rot=(0.15, 0, 0.35))
    add_cylinder("ShieldDisc", 0.20, 0.20, 0.045, p["accent"], parent=shield, rot=(math.pi / 2, 0, 0), segs=18)
    add_cylinder("ShieldInner", 0.155, 0.155, 0.055, p["primary"], parent=shield, rot=(math.pi / 2, 0, 0), segs=18)
    add_sphere("ShieldJade", 0.06, p["emerald_glow"], parent=shield, loc=(0, -0.035, 0), scale=(1.0, 0.55, 1.0))
    for k in range(-2, 3):
        add_capsule(f"ShieldFeather_{k}", 0.022, 0.10, p["crimson"] if k % 2 == 0 else p["teal_feather"], parent=shield, loc=(k * 0.055, 0.0, -0.22), rot=(0, k * 0.15, 0))

    animate_idle_bob(body, amp=0.025, sway_arm=arm_r)
    return root


def build_berserker(p):
    """Ragnar Unique Unit: Bearded Twin-Axe Viking Berserker with Wolf-Fur Shoulders."""
    root = make_empty("Berserker_Root")
    body, head, mount, arm_l, arm_r = build_chibi_body(root, p, face_key="face_ragnar", tunic_mat=p["primary"], has_cape=True)
    # Replace headgear mount with fierce horned headband + fur pelt mantle
    bpy.data.objects.remove(mount, do_unlink=True)
    build_helm_ragnar(p, parent=head)

    # Thick shaggy Norse wolf-fur shoulder mantle (sits cleanly below chin so Viking beard shines!)
    add_torus("FurMantle", 0.215, 0.048, p["fur_white"], parent=body, loc=(0, 0.03, 0.455))
    for sx in (-1, 1):
        add_sphere(f"FurTuft_{sx}", 0.082, p["fur_white"], parent=body, loc=(sx * 0.22, 0.02, 0.45), scale=(1.1, 0.9, 0.78))

    # Twin Norse Bearded Battleaxes (Left & Right hands!)
    for side, piv in ((-1, arm_l), (1, arm_r)):
        axe = make_empty(f"VikingAxe_{side}", parent=piv, loc=(side * 0.04, -0.14, -0.16), rot=(-0.55, side * 0.2, 0))
        add_cylinder(f"AxeHaft_{side}", 0.024, 0.026, 0.56, p["dark_wood"], parent=axe, loc=(0, 0, 0.20))
        add_sphere(f"AxePommel_{side}", 0.036, p["accent"], parent=axe, loc=(0, 0, -0.09))
        # Sculpted double-bearded curved steel axe head
        add_box(f"AxeCollar_{side}", (0.065, 0.065, 0.085), p["dark_steel"], parent=axe, loc=(0, 0, 0.43), bevel=0.01)
        bm = bmesh.new()
        pts = [(0.0, 0.04), (-0.18, 0.11), (-0.21, 0.0), (-0.16, -0.13), (0.0, -0.05)]
        f_v = [bm.verts.new((0.020, y, z)) for y, z in pts]
        b_v = [bm.verts.new((-0.020, y, z)) for y, z in pts]
        bm.faces.new(f_v)
        bm.faces.new(list(reversed(b_v)))
        for k in range(len(pts)):
            nk = (k + 1) % len(pts)
            bm.faces.new((f_v[k], f_v[nk], b_v[nk], b_v[k]))
        finish_bm(f"AxeBlade_{side}", bm, p["steel"], parent=axe, loc=(0, -0.02, 0.42), smooth=False, bevel=0.006)

    animate_idle_bob(body, amp=0.026, sway_arm=arm_r)
    return root


def build_quetzal(p):
    """Katumba Primary Guardian: Winged Feathered Sun Serpent (Quetzalcoatl) with flapping wings!"""
    root = make_empty("Quetzal_Root")
    body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0.56))

    # Undulating S-curved emerald & gold serpent body
    seg_coords = [
        (0.0, -0.28, 0.34, 0.155),
        (0.0, -0.16, 0.20, 0.165),
        (0.0, 0.02, 0.08, 0.170),
        (0.0, 0.20, 0.12, 0.145),
        (0.0, 0.35, 0.24, 0.115),
        (0.0, 0.44, 0.38, 0.085),
    ]
    for i, (sx, sy, sz, rad) in enumerate(seg_coords):
        mat = p["emerald"] if i % 2 == 0 else p["teal_feather"]
        add_sphere(f"SerpSeg_{i}", rad, mat, parent=body, loc=(sx, sy, sz), scale=(1.0, 1.15, 0.95))
        # Golden belly & back crest scales
        add_sphere(f"Scale_{i}", rad * 0.65, p["accent"], parent=body, loc=(sx, sy, sz + rad * 0.72), scale=(0.45, 0.9, 0.75))

    # Tail plume fan of glowing feathers
    for k in range(-2, 3):
        add_capsule(f"TailPlume_{k}", 0.032, 0.22, p["crimson"] if abs(k) == 1 else p["accent"], parent=body, loc=(k * 0.06, 0.54, 0.48), rot=(-0.6, k * 0.25, 0))

    # Majestic Serpent Dragon Head + Golden Sun Crest
    head = make_empty("QuetzalHead", parent=body, loc=(0, -0.34, 0.44))
    add_sphere("HeadMain", 0.185, p["emerald"], parent=head, scale=(1.05, 1.25, 0.92))
    add_box("Snout", (0.18, 0.20, 0.12), p["teal_feather"], parent=head, loc=(0, -0.18, -0.02), bevel=0.03)
    for sx in (-1, 1):
        add_sphere(f"Eye_{sx}", 0.042, p["gold_glow"], parent=head, loc=(sx * 0.135, -0.12, 0.04))
        add_cylinder(f"Fang_{sx}", 0.020, 0.005, 0.08, p["white"], parent=head, loc=(sx * 0.065, -0.25, -0.08))
    # Radiant feathered mane crown around head
    for i in range(7):
        a = (i - 3) * 0.34
        mat = p["accent"] if i % 2 == 0 else p["crimson"]
        add_capsule(f"CrownFeather_{i}", 0.034, 0.22, mat, parent=head, loc=(math.sin(a) * 0.19, 0.06, 0.14 + math.cos(a) * 0.10), rot=(0.35, a, 0))

    # Flapping layered emerald-and-gold wings (`WingL` & `WingR`)!
    wings = {}
    for side, wname in ((-1, "WingL"), (1, "WingR")):
        wp = make_empty(wname, parent=body, loc=(side * 0.16, -0.04, 0.24))
        add_capsule(f"WingArm_{side}", 0.044, 0.50, p["accent"], parent=wp, loc=(side * 0.26, 0.02, 0.08), rot=(0, side * 1.32, 0))
        for k in range(7):
            t = k / 6.0
            fx = side * (0.14 + t * 0.52)
            fz = 0.08 - t * 0.04
            flen = 0.34 + math.sin(t * math.pi) * 0.18
            mat = p["teal_feather"] if k % 2 == 0 else (p["accent"] if k == 6 else p["emerald"])
            f = add_capsule(f"WFeather_{side}_{k}", 0.042, flen, mat, parent=wp, loc=(fx, 0.16 + t * 0.06, fz), rot=(1.35, 0, side * -0.18 * t))
            f.scale = Vector((0.92, 0.35, 1.0))
        wings[wname] = wp

    animate_idle_bob(body, amp=0.07, wing_l=wings["WingL"], wing_r=wings["WingR"])
    return root


def build_shaman(p):
    """Katumba Secondary Guardian: Floating Sun Shaman with Golden Mask, Jade Staff & Orbiting Sun Totems."""
    root = make_empty("Shaman_Root")
    body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0.12))

    # Flowing layered jungle shaman robe
    add_lathe("Robe", [(0.30, 0.0), (0.27, 0.18), (0.22, 0.38), (0.16, 0.56), (0.0, 0.58)], p["emerald_dark"], parent=body, segs=18)
    add_torus("JadeCollar", 0.19, 0.042, p["accent"], parent=body, loc=(0, 0, 0.54))
    add_torus("RobeTrim", 0.295, 0.025, p["accent"], parent=body, loc=(0, 0, 0.04))

    # Sleeves & hands
    arm_r = make_empty("RightArmPivot", parent=body, loc=(0.22, 0, 0.48))
    add_capsule("SleeveR", 0.06, 0.18, p["emerald"], parent=arm_r, loc=(0.02, -0.06, -0.08), rot=(0.45, 0, -0.2))
    add_sphere("HandR", 0.06, p["skin"], parent=arm_r, loc=(0.04, -0.14, -0.15))

    arm_l = make_empty("LeftArmPivot", parent=body, loc=(-0.22, 0, 0.48))
    add_capsule("SleeveL", 0.06, 0.18, p["emerald"], parent=arm_l, loc=(-0.02, -0.06, -0.08), rot=(0.45, 0, 0.2))
    add_sphere("HandL", 0.06, p["skin"], parent=arm_l, loc=(-0.04, -0.14, -0.15))

    # Golden Ceremonial Sun Mask Head
    head = add_chibi_head("Head", p["face_katumba"], p["skin"], parent=body, loc=(0, 0, 0.76), radius=0.215)
    # Ornate golden mask plate + glowing fire eyes + big sun-ray crown
    add_cylinder("SunHalo", 0.34, 0.34, 0.032, p["accent"], parent=head, loc=(0, 0.08, 0.08), rot=(math.pi / 2, 0, 0), segs=12)
    for i in range(9):
        a = -math.pi * 0.65 + (i / 8.0) * math.pi * 1.3
        add_cylinder(f"SunRay_{i}", 0.038, 0.008, 0.16, p["gold_glow"] if i % 2 == 0 else p["crimson"], parent=head, loc=(math.sin(a) * 0.36, 0.08, 0.08 + math.cos(a) * 0.36), rot=(0, a, 0))
    add_box("MaskBrow", (0.26, 0.06, 0.08), p["accent"], parent=head, loc=(0, -0.21, 0.10), bevel=0.012)
    add_sphere("MaskGem", 0.045, p["fire_glow"], parent=head, loc=(0, -0.245, 0.105))

    # Tall Sun-Fire Totem Staff held in Right Hand
    staff = make_empty("SunStaff", parent=arm_r, loc=(0.06, -0.15, -0.20))
    add_cylinder("StaffPole", 0.026, 0.030, 1.05, p["wood"], parent=staff, loc=(0, 0, 0.35))
    add_torus("StaffRing", 0.11, 0.024, p["accent"], parent=staff, loc=(0, 0, 0.94), rot=(math.pi / 2, 0, 0))
    add_sphere("StaffOrb", 0.078, p["fire_glow"], parent=staff, loc=(0, 0, 0.94))

    # Orbiting glowing sun totems (`OrbitGroup`)
    orbit = make_empty("OrbitGroup", parent=body, loc=(0, 0, 0.56))
    for i in range(3):
        a = (i * 2 * math.pi) / 3
        add_sphere(f"SunOrb_{i}", 0.068, p["fire_glow"] if i % 2 == 0 else p["emerald_glow"], parent=orbit, loc=(math.cos(a) * 0.50, math.sin(a) * 0.50, 0.06 * math.sin(i * 2)))

    animate_idle_bob(body, amp=0.065, sway_arm=arm_r, orbit=orbit)
    return root


def build_frost_yeti(p):
    """Ragnar Primary Guardian: Colossal Horned Frost Yeti Titan with Ice-Crystal Shoulders & Glacier Club."""
    root = make_empty("FrostYeti_Root")
    body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0))

    # Heavy yeti legs
    for sx in (-1, 1):
        add_capsule(f"Leg_{sx}", 0.145, 0.22, p["fur_white"], parent=body, loc=(sx * 0.21, 0, 0.19))
        add_sphere(f"Foot_{sx}", 0.15, p["ice"], parent=body, loc=(sx * 0.21, -0.05, 0.07), scale=(1.05, 1.35, 0.55))

    # Massive barrel-chested snowy yeti torso
    add_sphere("Torso", 0.42, p["fur_white"], parent=body, loc=(0, 0, 0.66), scale=(1.15, 0.94, 1.02))
    add_sphere("ChestFur", 0.34, p["snow"], parent=body, loc=(0, -0.14, 0.64), scale=(1.05, 0.85, 0.95))
    # Jagged glowing ice crystals erupting from shoulders!
    for sx in (-1, 1):
        add_cylinder(f"IceShard1_{sx}", 0.11, 0.012, 0.38, p["ice"], parent=body, loc=(sx * 0.40, 0.04, 0.98), rot=(0.15, sx * 0.48, 0), segs=6)
        add_cylinder(f"IceShard2_{sx}", 0.08, 0.010, 0.28, p["frost"], parent=body, loc=(sx * 0.32, 0.12, 1.04), rot=(-0.2, sx * 0.25, 0), segs=6)

    # Fierce Yeti Head with swept dark-ice horns & glowing cyan eyes
    head = make_empty("YetiHead", parent=body, loc=(0, -0.10, 1.08))
    add_sphere("Skull", 0.255, p["fur_white"], parent=head, scale=(1.08, 0.96, 0.95))
    add_sphere("FacePlate", 0.17, p["ice"], parent=head, loc=(0, -0.16, -0.02), scale=(1.12, 0.62, 0.86))
    for sx in (-1, 1):
        add_sphere(f"Eye_{sx}", 0.044, p["cyan_glow"], parent=head, loc=(sx * 0.085, -0.24, 0.04))
        add_cylinder(f"Fang_{sx}", 0.025, 0.005, 0.085, p["white"], parent=head, loc=(sx * 0.075, -0.24, -0.10))
        add_cylinder(f"Horn_{sx}", 0.062, 0.012, 0.32, p["dark_steel"], parent=head, loc=(sx * 0.22, 0.0, 0.16), rot=(-0.2, sx * 0.85, 0), segs=8)

    # Colossal gorilla-like arms + Giant Frost Glacier Club in Right Hand
    arm_l = make_empty("LeftArmPivot", parent=body, loc=(-0.48, 0, 0.78))
    add_capsule("ArmL", 0.135, 0.36, p["fur_white"], parent=arm_l, loc=(-0.04, -0.06, -0.22), rot=(0.25, 0, 0.14))
    add_sphere("FistL", 0.145, p["ice"], parent=arm_l, loc=(-0.06, -0.12, -0.44))

    arm_r = make_empty("RightArmPivot", parent=body, loc=(0.48, 0, 0.78))
    add_capsule("ArmR", 0.135, 0.36, p["fur_white"], parent=arm_r, loc=(0.04, -0.08, -0.20), rot=(0.48, 0, -0.14))
    add_sphere("FistR", 0.145, p["ice"], parent=arm_r, loc=(0.06, -0.18, -0.40))
    # Giant Ice Crystal Maul
    add_cylinder("IceClubShaft", 0.048, 0.085, 0.76, p["frost"], parent=arm_r, loc=(0.06, -0.34, -0.28), rot=(1.15, 0, 0), segs=6)
    add_sphere("IceClubTip", 0.15, p["cyan_glow"], parent=arm_r, loc=(0.06, -0.62, -0.12), scale=(0.95, 1.35, 0.95), u=8, v=6)

    animate_idle_bob(body, amp=0.03, sway_arm=arm_r)
    return root


def build_valkyrie(p):
    """Ragnar Secondary Guardian: Winged Sky Valkyrie with Angelic Wings, Frost Spear & Rune Halo."""
    root = make_empty("Valkyrie_Root")
    body, head, mount, arm_l, arm_r = build_chibi_body(root, p, face_key="face_mystic", tunic_mat=p["steel"], has_cape=True)
    bpy.data.objects.remove(mount, do_unlink=True)
    body.location.z = 0.18

    # Winged Silver & Gold Valkyrie Helm
    add_lathe("ValkHelm", [(0.23, 0.04), (0.22, 0.16), (0.14, 0.23), (0.0, 0.25)], p["steel"], parent=head, segs=18)
    add_torus("ValkCrown", 0.232, 0.028, p["accent"], parent=head, loc=(0, 0, 0.06))
    for sx in (-1, 1):
        add_box(f"HelmWing_{sx}", (0.035, 0.16, 0.18), p["white"], parent=head, loc=(sx * 0.24, 0.04, 0.18), rot=(-0.4, sx * 0.3, 0), bevel=0.008)

    # Radiant Frost Spear in Right Hand
    spear = make_empty("FrostSpear", parent=arm_r, loc=(0.05, -0.12, -0.18), rot=(-0.35, 0, 0))
    add_cylinder("SpearPole", 0.022, 0.024, 1.15, p["accent"], parent=spear, loc=(0, 0, 0.36))
    add_cylinder("SpearBlade", 0.062, 0.004, 0.28, p["cyan_glow"], parent=spear, loc=(0, 0, 1.02), segs=6)

    # Nordic Round Shield on Left Hand
    add_cylinder("ValkShield", 0.20, 0.20, 0.042, p["primary"], parent=arm_l, loc=(-0.05, -0.15, -0.15), rot=(math.pi / 2, 0, 0.3), segs=18)
    add_torus("ValkShieldRim", 0.20, 0.022, p["accent"], parent=arm_l, loc=(-0.05, -0.15, -0.15), rot=(math.pi / 2, 0, 0.3))
    add_sphere("ValkShieldBoss", 0.058, p["cyan_glow"], parent=arm_l, loc=(-0.07, -0.18, -0.15), scale=(1, 0.5, 1))

    # Angelic Feathered Valkyrie Wings (`WingL` & `WingR`)
    wings = {}
    for side, wname in ((-1, "WingL"), (1, "WingR")):
        wp = make_empty(wname, parent=body, loc=(side * 0.14, 0.16, 0.44))
        for k in range(5):
            t = k / 4.0
            fx = side * (0.14 + t * 0.42)
            fz = 0.10 - t * 0.10
            flen = 0.24 + (1.0 - t * 0.3) * 0.18
            f = add_capsule(f"VWing_{side}_{k}", 0.040, flen, p["white"] if k < 4 else p["frost"], parent=wp, loc=(fx, 0.06, fz), rot=(0.35, side * (0.45 + t * 0.35), 0))
            f.scale = Vector((0.85, 0.35, 1.0))
        wings[wname] = wp

    # Orbiting Nordic Golden Runes (`OrbitGroup`)
    orbit = make_empty("OrbitGroup", parent=body, loc=(0, 0, 0.48))
    for i in range(3):
        a = (i * 2 * math.pi) / 3
        add_box(f"Rune_{i}", (0.06, 0.025, 0.11), p["gold_glow"], parent=orbit, loc=(math.cos(a) * 0.48, math.sin(a) * 0.48, 0), rot=(0, 0, a))

    animate_idle_bob(body, amp=0.075, sway_arm=arm_r, wing_l=wings["WingL"], wing_r=wings["WingR"], orbit=orbit)
    return root


# =============================================================================
# 3. 6 TRIBE CITY ARCHITECTURES + NEUTRAL VILLAGE + CITY WALL (8 Models)
#    Scale fits nicely inside HEX_SIZE = 1.15 hex tile (radius ~0.68)
# =============================================================================

def add_hex_plaza(p, parent, mat_key="stone", radius=0.66, height=0.08):
    return add_cylinder("Plaza", radius, radius * 1.06, height, p[mat_key], parent=parent, loc=(0, 0, height * 0.5), segs=6, smooth=False)


def build_city_frelia(p):
    """Medieval Emerald-Stone Castle Keep with twin turrets & royal-blue conical spires."""
    root = make_empty("City_Frelia")
    add_hex_plaza(p, root, "stone", 0.66, 0.08)
    # Central stone keep
    add_box("Keep", (0.42, 0.42, 0.52), p["marble"], parent=root, loc=(-0.06, 0.06, 0.34), bevel=0.018)
    add_cylinder("KeepRoof", 0.34, 0.01, 0.40, p["roof_frelia"], parent=root, loc=(-0.06, 0.06, 0.80), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    add_sphere("KeepFinial", 0.045, p["accent"], parent=root, loc=(-0.06, 0.06, 1.02))
    # Arched timber gate
    add_box("Gate", (0.14, 0.06, 0.20), p["dark_wood"], parent=root, loc=(-0.06, -0.15, 0.18), bevel=0.01)
    # Twin side watchtowers
    for tx, ty, th in ((-0.36, 0.22, 0.44), (0.24, 0.26, 0.38), (-0.36, -0.18, 0.34)):
        add_cylinder(f"Tower_{tx}_{ty}", 0.11, 0.13, th, p["marble"], parent=root, loc=(tx, ty, 0.08 + th * 0.5), segs=10)
        add_cylinder(f"Spire_{tx}_{ty}", 0.155, 0.008, 0.24, p["roof_frelia"], parent=root, loc=(tx, ty, 0.08 + th + 0.12), segs=10)
    # Courtyard cottage
    add_box("House", (0.22, 0.18, 0.18), p["cream"], parent=root, loc=(0.24, -0.16, 0.17), bevel=0.012)
    add_cylinder("HouseRoof", 0.17, 0.01, 0.14, p["roof_frelia"], parent=root, loc=(0.24, -0.16, 0.33), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    return root


def build_city_arthunion(p):
    """Noble Maritime Marble Citadel with violet spires & gilded lighthouse dome."""
    root = make_empty("City_Arthunion")
    add_hex_plaza(p, root, "marble", 0.66, 0.08)
    # Grand octagonal palace hall
    add_cylinder("PalaceBase", 0.30, 0.33, 0.44, p["marble"], parent=root, loc=(-0.06, 0.06, 0.30), segs=8, smooth=False)
    add_torus("GoldCornice", 0.31, 0.028, p["accent"], parent=root, loc=(-0.06, 0.06, 0.52))
    add_cylinder("PalaceRoof", 0.34, 0.02, 0.38, p["roof_arthunion"], parent=root, loc=(-0.06, 0.06, 0.72), segs=8, smooth=False)
    add_sphere("BeaconOrb", 0.075, p["gold_glow"], parent=root, loc=(-0.06, 0.06, 0.96))
    # Marble colonnade pillars + twin spires
    for tx, ty, th in ((-0.36, 0.18, 0.42), (0.26, 0.22, 0.48), (-0.28, -0.22, 0.30)):
        add_cylinder(f"SpireBase_{tx}", 0.10, 0.12, th, p["marble"], parent=root, loc=(tx, ty, 0.08 + th * 0.5), segs=12)
        add_cylinder(f"SpireRoof_{tx}", 0.14, 0.008, 0.26, p["roof_arthunion"], parent=root, loc=(tx, ty, 0.08 + th + 0.13), segs=12)
        add_sphere(f"Tip_{tx}", 0.032, p["accent"], parent=root, loc=(tx, ty, 0.08 + th + 0.27))
    return root


def build_city_arabis(p):
    """Golden Sultanate Sandstone Palace with onion domes & twin minarets."""
    root = make_empty("City_Arabis")
    add_hex_plaza(p, root, "sandstone_dark", 0.66, 0.08)
    # Sandstone courtyard fortress
    add_box("PalaceHall", (0.48, 0.44, 0.38), p["sandstone"], parent=root, loc=(-0.05, 0.06, 0.27), bevel=0.02)
    add_box("ArchDoor", (0.14, 0.06, 0.20), p["obsidian"], parent=root, loc=(-0.05, -0.15, 0.18), bevel=0.02)
    # Ribbed golden Sultanate onion dome
    dome_prof = [(0.24, 0.0), (0.27, 0.09), (0.24, 0.20), (0.14, 0.30), (0.04, 0.36), (0.0, 0.44)]
    add_lathe("MainDome", dome_prof, p["roof_arabis"], parent=root, loc=(-0.05, 0.06, 0.45), segs=18)
    add_torus("CrescentFinial", 0.055, 0.015, p["gold_glow"], parent=root, loc=(-0.05, 0.06, 0.94), rot=(math.pi / 2, 0, 0), arc=math.pi * 1.45)
    # Twin slender minarets
    for tx, ty, th in ((-0.36, 0.22, 0.56), (0.28, 0.22, 0.52)):
        add_cylinder(f"Minaret_{tx}", 0.075, 0.095, th, p["sandstone"], parent=root, loc=(tx, ty, 0.08 + th * 0.5), segs=12)
        add_torus(f"Balcony_{tx}", 0.10, 0.022, p["accent"], parent=root, loc=(tx, ty, 0.08 + th - 0.06))
        add_sphere(f"MiniDome_{tx}", 0.095, p["crimson"], parent=root, loc=(tx, ty, 0.08 + th + 0.04), scale=(1, 1, 1.25))
    # Market awning
    add_box("Bazaar", (0.22, 0.16, 0.16), p["cream"], parent=root, loc=(0.24, -0.20, 0.16), bevel=0.01)
    add_box("Awning", (0.25, 0.20, 0.04), p["crimson"], parent=root, loc=(0.24, -0.20, 0.26), bevel=0.008)
    return root


def build_city_hann(p):
    """Tiered Crimson & Gold Dynasty Pagoda with curved eaves & glowing lanterns."""
    root = make_empty("City_Hann")
    add_hex_plaza(p, root, "stone_dark", 0.66, 0.08)
    # 3-Tier Pagoda tower!
    tiers = [
        (0.42, 0.24, 0.08, 0.56),
        (0.32, 0.22, 0.34, 0.44),
        (0.22, 0.20, 0.58, 0.32),
    ]
    for i, (w, h, z0, roof_w) in enumerate(tiers):
        add_box(f"PagodaFloor_{i}", (w, w, h), p["cream"], parent=root, loc=(-0.06, 0.06, z0 + h * 0.5), bevel=0.012)
        # Flared upturned eave roof
        add_cylinder(f"PagodaRoof_{i}", roof_w * 0.72, roof_w * 0.32, 0.14, p["roof_hann"], parent=root, loc=(-0.06, 0.06, z0 + h + 0.05), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
        add_box(f"Trim_{i}", (roof_w * 0.96, roof_w * 0.96, 0.025), p["accent"], parent=root, loc=(-0.06, 0.06, z0 + h - 0.01), bevel=0.005)
    add_cylinder("PagodaSpire", 0.032, 0.008, 0.24, p["accent"], parent=root, loc=(-0.06, 0.06, 0.98))
    # Side pavilion + glowing red lanterns
    add_box("Pavilion", (0.22, 0.20, 0.18), p["wood"], parent=root, loc=(0.28, -0.18, 0.17), bevel=0.01)
    add_cylinder("PavRoof", 0.22, 0.04, 0.13, p["roof_hann"], parent=root, loc=(0.28, -0.18, 0.31), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    for lx, ly in ((-0.26, -0.22), (0.12, -0.22)):
        add_cylinder(f"Post_{lx}", 0.018, 0.018, 0.22, p["dark_wood"], parent=root, loc=(lx, ly, 0.19))
        add_sphere(f"Lantern_{lx}", 0.048, p["lantern"], parent=root, loc=(lx, ly, 0.32))
    return root


def build_city_katumba(p):
    """Stepped Mayan/Aztec Sun Pyramid with ceremonial stairs, temple shrine & sun brazier!"""
    root = make_empty("City_Katumba")
    add_hex_plaza(p, root, "stone_dark", 0.66, 0.08)
    # 4 Stepped carved limestone pyramid terraces
    steps = [
        (0.76, 0.15, 0.08),
        (0.60, 0.15, 0.23),
        (0.45, 0.15, 0.38),
        (0.32, 0.14, 0.53),
    ]
    for i, (w, h, z0) in enumerate(steps):
        add_box(f"PyrStep_{i}", (w, w, h), p["sandstone_dark"] if i % 2 == 0 else p["stone"], parent=root, loc=(-0.04, 0.06, z0 + h * 0.5), bevel=0.014)
    # Central stone staircase ascending the front (-Y)
    add_box("StairRamp", (0.20, 0.42, 0.58), p["sandstone"], parent=root, loc=(-0.04, -0.18, 0.34), rot=(0.56, 0, 0), bevel=0.01)
    # Top Sun Temple Shrine with emerald-gold cornice + blazing fire brazier
    add_box("Shrine", (0.24, 0.22, 0.22), p["sandstone"], parent=root, loc=(-0.04, 0.06, 0.78), bevel=0.012)
    add_box("ShrineRoof", (0.28, 0.26, 0.07), p["roof_katumba"], parent=root, loc=(-0.04, 0.06, 0.92), bevel=0.01)
    add_box("ShrineDoor", (0.10, 0.05, 0.14), p["obsidian"], parent=root, loc=(-0.04, -0.05, 0.74), bevel=0.008)
    add_sphere("SunBrazier", 0.085, p["fire_glow"], parent=root, loc=(-0.04, 0.06, 1.02))
    # Twin emerald obelisks flanking the stairs
    for sx in (-1, 1):
        add_cylinder(f"Obelisk_{sx}", 0.055, 0.025, 0.32, p["emerald"], parent=root, loc=(-0.04 + sx * 0.26, -0.34, 0.24), segs=4, smooth=False)
        add_sphere(f"ObGem_{sx}", 0.04, p["gold_glow"], parent=root, loc=(-0.04 + sx * 0.26, -0.34, 0.42))
    return root


def build_city_ragnar(p):
    """Snow-dusted Nordic Timber Longhouse Mead Hall with dragon gables & watchtower."""
    root = make_empty("City_Ragnar")
    add_hex_plaza(p, root, "snow", 0.66, 0.08)
    # Main timber-and-stone Viking Great Hall
    add_box("HallWalls", (0.44, 0.56, 0.28), p["wood"], parent=root, loc=(-0.06, 0.06, 0.22), bevel=0.015)
    # Steep A-frame Nordic roof (triangular prism via 3-sided cylinder!)
    bm = bmesh.new()
    verts = [
        bm.verts.new((-0.28, -0.32, 0.34)),
        bm.verts.new((0.28, -0.32, 0.34)),
        bm.verts.new((0.0, -0.32, 0.72)),
        bm.verts.new((-0.28, 0.32, 0.34)),
        bm.verts.new((0.28, 0.32, 0.34)),
        bm.verts.new((0.0, 0.32, 0.72)),
    ]
    bm.faces.new((verts[0], verts[1], verts[2]))
    bm.faces.new((verts[5], verts[4], verts[3]))
    bm.faces.new((verts[0], verts[3], verts[5], verts[2]))
    bm.faces.new((verts[1], verts[2], verts[5], verts[4]))
    bm.faces.new((verts[0], verts[1], verts[4], verts[3]))
    finish_bm("HallRoof", bm, p["roof_ragnar"], parent=root, loc=(-0.06, 0.06, 0), smooth=False, bevel=0.012)
    # Snow ridge cap & dragon gable horns
    add_box("SnowRidge", (0.10, 0.66, 0.07), p["snow"], parent=root, loc=(-0.06, 0.06, 0.72), bevel=0.015)
    for sy in (-0.34, 0.34):
        add_box(f"DragonHornL_{sy}", (0.04, 0.04, 0.18), p["accent"], parent=root, loc=(-0.12, 0.06 + sy, 0.76), rot=(0, 0.45, 0))
        add_box(f"DragonHornR_{sy}", (0.04, 0.04, 0.18), p["accent"], parent=root, loc=(0.0, 0.06 + sy, 0.76), rot=(0, -0.45, 0))
    # Stone hearth chimney with warm fire glow
    add_box("Chimney", (0.12, 0.12, 0.32), p["stone"], parent=root, loc=(0.10, 0.16, 0.66), bevel=0.01)
    add_sphere("HearthGlow", 0.055, p["lantern"], parent=root, loc=(-0.06, -0.22, 0.20))
    # Nordic wooden watchtower + glowing rune stone
    add_cylinder("WatchTower", 0.12, 0.14, 0.46, p["dark_wood"], parent=root, loc=(0.30, 0.18, 0.31), segs=8, smooth=False)
    add_cylinder("TowerCap", 0.17, 0.01, 0.22, p["snow"], parent=root, loc=(0.30, 0.18, 0.65), segs=8, smooth=False)
    add_box("RuneStone", (0.10, 0.06, 0.26), p["stone"], parent=root, loc=(-0.38, -0.18, 0.21), bevel=0.012)
    add_sphere("RuneGlow", 0.038, p["cyan_glow"], parent=root, loc=(-0.38, -0.215, 0.22))
    return root


def build_city_neutral(p):
    """Cozy neutral frontier village of 3 sculpted thatched timber huts around a cobbled campfire."""
    root = make_empty("City_Neutral")
    add_hex_plaza(p, root, "soil", 0.64, 0.07)
    for idx, (hx, hy, rotz, sc) in enumerate(((-0.24, 0.16, 0.4, 1.0), (0.26, 0.12, -0.5, 0.94), (-0.02, -0.24, 0.1, 0.90))):
        add_cylinder(f"HutWall_{idx}", 0.15 * sc, 0.17 * sc, 0.20 * sc, p["cream"], parent=root, loc=(hx, hy, 0.07 + 0.10 * sc), segs=8)
        add_cylinder(f"HutRoof_{idx}", 0.23 * sc, 0.015, 0.22 * sc, p["thatch"], parent=root, loc=(hx, hy, 0.07 + 0.28 * sc), segs=8)
    # Central campfire ring
    add_torus("FireRing", 0.09, 0.025, p["stone"], parent=root, loc=(0.0, 0.02, 0.09))
    add_sphere("CampFlame", 0.055, p["fire_glow"], parent=root, loc=(0.0, 0.02, 0.13))
    return root


def build_city_wall(p):
    """Hexagonal fortified stone curtain wall with 6 corner towers & crenellated battlements."""
    root = make_empty("City_Wall")
    r = 0.74
    for i in range(6):
        a0 = i * math.pi / 3.0 + math.pi / 6.0
        a1 = (i + 1) * math.pi / 3.0 + math.pi / 6.0
        x0, y0 = math.cos(a0) * r, math.sin(a0) * r
        x1, y1 = math.cos(a1) * r, math.sin(a1) * r
        # Corner bastion tower
        add_cylinder(f"Bastion_{i}", 0.10, 0.115, 0.34, p["stone"], parent=root, loc=(x0, y0, 0.17), segs=8, smooth=False)
        add_cylinder(f"BastionCap_{i}", 0.12, 0.11, 0.06, p["stone_dark"], parent=root, loc=(x0, y0, 0.36), segs=8, smooth=False)
        # Wall segment (front -Y gatehouse gets archway cutout!)
        mx, my = (x0 + x1) * 0.5, (y0 + y1) * 0.5
        seg_len = math.hypot(x1 - x0, y1 - y0)
        ang = math.atan2(y1 - y0, x1 - x0)
        add_box(f"WallSeg_{i}", (seg_len * 0.92, 0.09, 0.24), p["stone"], parent=root, loc=(mx, my, 0.12), rot=(0, 0, ang), bevel=0.01)
        # Crenellation merlons along wall top
        for m in (-0.25, 0.0, 0.25):
            cx = mx + math.cos(ang) * m * seg_len
            cy = my + math.sin(ang) * m * seg_len
            add_box(f"Merlon_{i}_{m}", (0.09, 0.10, 0.07), p["marble"], parent=root, loc=(cx, cy, 0.27), rot=(0, 0, ang), bevel=0.006)
    return root


# =============================================================================
# 4. 10 RESOURCE BUILDINGS + ANCIENT RUINS (11 Models)
# =============================================================================

def build_bldg_farm(p):
    root = make_empty("Bldg_Farm")
    # Soil base & golden wheat furrows
    add_box("SoilPad", (0.76, 0.68, 0.05), p["soil"], parent=root, loc=(0, 0, 0.025), bevel=0.01)
    for k in range(-2, 3):
        add_box(f"WheatRow_{k}", (0.64, 0.085, 0.10), p["wheat"], parent=root, loc=(0, k * 0.13, 0.09), bevel=0.015)
    # Mini farm shed & fence corner
    add_box("Shed", (0.20, 0.18, 0.18), p["barn_red"], parent=root, loc=(-0.24, 0.22, 0.14), bevel=0.01)
    add_cylinder("ShedRoof", 0.16, 0.01, 0.12, p["thatch"], parent=root, loc=(-0.24, 0.22, 0.29), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    return root


def build_bldg_windmill(p):
    root = make_empty("Bldg_Windmill")
    add_cylinder("BasePad", 0.34, 0.38, 0.06, p["stone_dark"], parent=root, loc=(0, 0, 0.03), segs=10)
    add_cylinder("Tower", 0.24, 0.15, 0.64, p["cream"], parent=root, loc=(0, 0, 0.36), segs=12)
    add_box("Door", (0.10, 0.05, 0.16), p["dark_wood"], parent=root, loc=(0, -0.22, 0.14), bevel=0.008)
    add_cylinder("Roof", 0.20, 0.01, 0.24, p["barn_red"], parent=root, loc=(0, 0, 0.78), segs=12)
    # Spinning Rotor Hub (`WindmillBlades` — faces -Y -> +Z in Three.js!)
    hub = make_empty("WindmillBlades", parent=root, loc=(0, -0.20, 0.66))
    add_cylinder("Axle", 0.045, 0.045, 0.10, p["dark_wood"], parent=hub, rot=(math.pi / 2, 0, 0))
    for i in range(4):
        ang = i * math.pi / 2.0
        arm = make_empty(f"BladeArm_{i}", parent=hub, rot=(0, ang, 0))
        add_box(f"Spar_{i}", (0.028, 0.024, 0.34), p["wood"], parent=arm, loc=(0, -0.04, 0.17), bevel=0.004)
        add_box(f"Sail_{i}", (0.10, 0.018, 0.25), p["white"], parent=arm, loc=(0.052, -0.045, 0.20), bevel=0.004)
    return root


def build_bldg_mine(p):
    """Full Mountain-Mine tile replacement: carved rocky cliff backdrop + timber mine tunnel + steel rails + overflowing gem cart + lantern."""
    root = make_empty("Bldg_Mine")
    # Rocky mine base slab flush at z=0
    add_cylinder("MineBase", 0.62, 0.68, 0.08, p["stone_dark"], parent=root, loc=(0, 0, 0.04), segs=6, smooth=False)
    # Carved rocky mountain cliff rising behind the mine portal (+Y is back!)
    add_cylinder("CliffMain", 0.44, 0.14, 0.62, p["stone"], parent=root, loc=(0.0, 0.24, 0.35), segs=6, smooth=False)
    add_cylinder("CliffCap", 0.16, 0.02, 0.20, p["snow"], parent=root, loc=(0.0, 0.24, 0.72), segs=6, smooth=False)
    add_cylinder("CliffSideL", 0.28, 0.08, 0.44, p["stone_dark"], parent=root, loc=(-0.34, 0.14, 0.26), segs=5, smooth=False)
    add_cylinder("CliffSideR", 0.26, 0.08, 0.40, p["stone_dark"], parent=root, loc=(0.34, 0.16, 0.24), segs=5, smooth=False)
    # Heavy timber mine entrance frame embedded cleanly into the front face of the cliff!
    for sx in (-0.21, 0.21):
        add_box(f"Post_{sx}", (0.085, 0.11, 0.38), p["dark_wood"], parent=root, loc=(sx, -0.02, 0.27), bevel=0.01)
    add_box("CrossBeam", (0.56, 0.14, 0.095), p["dark_wood"], parent=root, loc=(0, -0.02, 0.48), bevel=0.012)
    add_box("TunnelVoid", (0.32, 0.12, 0.34), p["obsidian"], parent=root, loc=(0, 0.03, 0.25), bevel=0.008)
    # Steel minecart tracks running out the front (-Y)!
    for sx in (-0.095, 0.095):
        add_box(f"Rail_{sx}", (0.028, 0.56, 0.024), p["steel"], parent=root, loc=(sx, -0.24, 0.095), bevel=0.004)
    for ry in (-0.08, -0.20, -0.32, -0.44):
        add_box(f"Tie_{ry}", (0.28, 0.04, 0.02), p["wood"], parent=root, loc=(0, ry, 0.085), bevel=0.003)
    # Steel ore cart on tracks overflowing with glowing purple crystals & gold!
    add_box("CartBody", (0.24, 0.28, 0.16), p["dark_steel"], parent=root, loc=(0, -0.28, 0.20), bevel=0.012)
    for wx in (-0.125, 0.125):
        for wy in (-0.19, -0.37):
            add_cylinder(f"Wheel_{wx}_{wy}", 0.045, 0.045, 0.03, p["steel"], parent=root, loc=(wx, wy, 0.13), rot=(0, math.pi / 2, 0), segs=10)
    for gx, gy, gz, sc in ((-0.05, -0.27, 0.34, 1.0), (0.06, -0.25, 0.35, 1.1), (0.0, -0.33, 0.33, 0.9)):
        add_cylinder(f"OreGem_{gx}", 0.068 * sc, 0.010, 0.18 * sc, p["purple_gem"], parent=root, loc=(gx, gy, gz), segs=5, smooth=False)
    # Bright glowing orange mine lanterns flanking the timber portal!
    add_sphere("MineLanternL", 0.058, p["lantern"], parent=root, loc=(-0.22, -0.10, 0.38))
    add_sphere("MineLanternR", 0.058, p["lantern"], parent=root, loc=(0.22, -0.10, 0.38))
    # Golden pickaxe crest mounted above the tunnel beam!
    add_cylinder("SignHandle", 0.02, 0.02, 0.24, p["wood"], parent=root, loc=(0, -0.09, 0.56), rot=(0, 0.55, 0))
    add_box("SignPick", (0.22, 0.03, 0.045), p["accent"], parent=root, loc=(0, -0.09, 0.63), bevel=0.006)
    return root


def build_bldg_quarry(p):
    """Full Mountain-Quarry tile replacement: carved stepped stone cliff terraces + A-frame hoist crane + carved marble blocks."""
    root = make_empty("Bldg_Quarry")
    add_cylinder("QuarryBase", 0.62, 0.68, 0.08, p["stone_dark"], parent=root, loc=(0, 0, 0.04), segs=6, smooth=False)
    # Stepped carved limestone/marble quarry terraces rising toward the back (+Y)
    add_box("Terrace1", (0.78, 0.62, 0.14), p["stone"], parent=root, loc=(0, 0.08, 0.15), bevel=0.012)
    add_box("Terrace2", (0.64, 0.42, 0.18), p["marble"], parent=root, loc=(-0.04, 0.20, 0.30), bevel=0.012)
    add_box("Terrace3", (0.44, 0.26, 0.20), p["stone"], parent=root, loc=(-0.08, 0.30, 0.48), bevel=0.012)
    # Tall timber A-frame crane hoisting a bright carved marble block!
    for sx in (-0.18, 0.18):
        add_cylinder(f"CraneLeg_{sx}", 0.03, 0.032, 0.60, p["dark_wood"], parent=root, loc=(sx, -0.10, 0.36), rot=(0.22, sx * -0.32, 0))
    add_cylinder("CraneJib", 0.032, 0.032, 0.48, p["wood"], parent=root, loc=(0.08, -0.16, 0.62), rot=(0, 1.15, 0))
    add_cylinder("HoistRope", 0.012, 0.012, 0.24, p["ivory"], parent=root, loc=(0.22, -0.22, 0.46))
    add_box("HangingBlock", (0.20, 0.18, 0.18), p["marble"], parent=root, loc=(0.22, -0.22, 0.30), bevel=0.012)
    # Stacked finished stone blocks in foreground
    add_box("CutBlock1", (0.18, 0.16, 0.14), p["marble"], parent=root, loc=(-0.22, -0.26, 0.15), bevel=0.01)
    add_box("CutBlock2", (0.16, 0.15, 0.13), p["cream"], parent=root, loc=(-0.02, -0.34, 0.145), bevel=0.01)
    return root


def build_bldg_lumber_mill(p):
    root = make_empty("Bldg_LumberMill")
    add_box("Deck", (0.60, 0.46, 0.06), p["wood"], parent=root, loc=(0, 0, 0.03), bevel=0.01)
    add_box("MillHouse", (0.34, 0.30, 0.24), p["dark_wood"], parent=root, loc=(-0.08, 0.04, 0.18), bevel=0.012)
    add_cylinder("MillRoof", 0.28, 0.02, 0.18, p["wheat"], parent=root, loc=(-0.08, 0.04, 0.38), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    # Stacked timber logs + shiny steel saw blade
    for k, (lx, lz) in enumerate(((0.18, 0.11), (0.26, 0.11), (0.22, 0.18))):
        add_cylinder(f"Log_{k}", 0.042, 0.042, 0.34, p["wood"], parent=root, loc=(lx, -0.02, lz), rot=(math.pi / 2, 0, 0), segs=8)
    add_cylinder("SawBlade", 0.11, 0.11, 0.02, p["steel"], parent=root, loc=(0.14, -0.18, 0.18), rot=(0, math.pi / 2, 0), segs=16)
    return root


def build_bldg_paper_mill(p):
    root = make_empty("Bldg_PaperMill")
    add_box("Floor", (0.58, 0.48, 0.06), p["stone"], parent=root, loc=(0, 0, 0.03), bevel=0.01)
    add_box("Workshop", (0.36, 0.30, 0.26), p["cream"], parent=root, loc=(-0.08, 0.04, 0.19), bevel=0.012)
    add_cylinder("Roof", 0.29, 0.02, 0.18, p["stone_dark"], parent=root, loc=(-0.08, 0.04, 0.40), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    # Side water/press wheel + white parchment drying rack
    add_torus("PressWheel", 0.13, 0.024, p["wood"], parent=root, loc=(0.14, 0.04, 0.18), rot=(0, math.pi / 2, 0))
    add_box("ScrollRack", (0.18, 0.08, 0.20), p["white"], parent=root, loc=(0.18, -0.16, 0.16), bevel=0.008)
    return root


def build_bldg_camp(p):
    root = make_empty("Bldg_Camp")
    # Nomadic pavilion tent with colored trim + campfire
    add_cylinder("TentMain", 0.32, 0.02, 0.42, p["canvas"], parent=root, loc=(-0.06, 0.06, 0.21), segs=8)
    add_torus("TentTrim", 0.31, 0.024, p["barn_red"], parent=root, loc=(-0.06, 0.06, 0.04))
    add_sphere("TentFinial", 0.045, p["accent"], parent=root, loc=(-0.06, 0.06, 0.44))
    # Campfire & supply crate
    add_torus("Pit", 0.10, 0.025, p["stone"], parent=root, loc=(0.24, -0.20, 0.03))
    add_sphere("Flame", 0.065, p["fire_glow"], parent=root, loc=(0.24, -0.20, 0.08))
    add_box("Crate", (0.14, 0.14, 0.12), p["wood"], parent=root, loc=(-0.30, -0.22, 0.06), bevel=0.008)
    return root


def build_bldg_pasture(p):
    root = make_empty("Bldg_Pasture")
    # Hexagonal wooden paddock fence
    add_torus("FenceTop", 0.42, 0.022, p["wood"], parent=root, loc=(0, 0, 0.12), maj_segs=6, smooth=False)
    add_torus("FenceBot", 0.42, 0.018, p["wood"], parent=root, loc=(0, 0, 0.06), maj_segs=6, smooth=False)
    # Red barn
    add_box("Barn", (0.28, 0.24, 0.22), p["barn_red"], parent=root, loc=(-0.08, 0.10, 0.11), bevel=0.012)
    add_cylinder("BarnRoof", 0.23, 0.02, 0.15, p["dark_wood"], parent=root, loc=(-0.08, 0.10, 0.29), rot=(0, 0, math.pi / 4), segs=4, smooth=False)
    # 2 Cute chunky chibi sheep!
    for idx, (sx, sy) in enumerate(((0.18, -0.14), (-0.16, -0.20))):
        add_sphere(f"SheepBody_{idx}", 0.085, p["white"], parent=root, loc=(sx, sy, 0.09), scale=(1.2, 0.9, 0.95))
        add_sphere(f"SheepHead_{idx}", 0.048, p["obsidian"], parent=root, loc=(sx + 0.09, sy - 0.02, 0.11))
    return root


def build_bldg_coral_farm(p):
    root = make_empty("Bldg_CoralFarm")
    # Floating timber aquaculture ring + vibrant sculpted reef coral branches
    add_torus("BuoyRing", 0.38, 0.032, p["wood"], parent=root, loc=(0, 0, 0.04), maj_segs=12)
    corals = [
        (-0.14, 0.08, 0.14, "coral_pink"),
        (0.16, -0.06, 0.12, "coral_orange"),
        (0.0, 0.16, 0.15, "coral_teal"),
        (-0.08, -0.16, 0.11, "coral_orange"),
        (0.14, 0.14, 0.10, "coral_pink"),
    ]
    for i, (cx, cy, r, mk) in enumerate(corals):
        add_sphere(f"CoralBase_{i}", r, p[mk], parent=root, loc=(cx, cy, r * 0.9), scale=(1.0, 0.9, 1.35), u=10, v=8)
        add_capsule(f"CoralTip_{i}", r * 0.42, r * 1.4, p[mk], parent=root, loc=(cx + 0.05, cy, r * 1.7), rot=(0.3, 0.35 * (i % 3 - 1), 0))
    return root


def build_bldg_fish_farm(p):
    root = make_empty("Bldg_FishFarm")
    # Elevated stilt wooden pier + coastal fisherman hut + skiff
    for sx in (-0.22, 0.22):
        for sy in (-0.22, 0.22):
            add_cylinder(f"Stilt_{sx}_{sy}", 0.03, 0.03, 0.24, p["dark_wood"], parent=root, loc=(sx, sy, 0.06))
    add_box("PierDeck", (0.56, 0.56, 0.06), p["wood"], parent=root, loc=(0, 0, 0.16), bevel=0.01)
    add_cylinder("Hut", 0.17, 0.19, 0.18, p["cream"], parent=root, loc=(-0.06, 0.06, 0.28), segs=8)
    add_cylinder("HutRoof", 0.25, 0.015, 0.22, p["roof_ragnar"], parent=root, loc=(-0.06, 0.06, 0.48), segs=8)
    # Floating wooden skiff moored next to pier
    add_capsule("Skiff", 0.075, 0.22, p["wood"], parent=root, loc=(0.32, -0.18, 0.06), rot=(math.pi / 2, 0, 0.4))
    return root


def build_prop_ruins(p):
    """Ancient mossy hexagonal temple ruins with weathered columns & levitating Golden Relic (`HoverGem`)."""
    root = make_empty("Prop_Ruins")
    add_cylinder("Dais1", 0.48, 0.54, 0.10, p["stone"], parent=root, loc=(0, 0, 0.05), segs=6, smooth=False)
    add_cylinder("Dais2", 0.36, 0.40, 0.08, p["marble"], parent=root, loc=(0, 0, 0.14), segs=6, smooth=False)
    # 4 weathered temple pillars (one broken!)
    for idx, (px, py, ph) in enumerate(((-0.24, 0.18, 0.48), (0.24, 0.18, 0.52), (-0.24, -0.16, 0.24), (0.24, -0.16, 0.40))):
        add_cylinder(f"Col_{idx}", 0.055, 0.062, ph, p["marble"], parent=root, loc=(px, py, 0.16 + ph * 0.5), segs=10)
        add_box(f"ColCap_{idx}", (0.14, 0.14, 0.045), p["stone"], parent=root, loc=(px, py, 0.16 + ph), bevel=0.006)
    # Moss patches
    add_sphere("Moss1", 0.11, p["moss"], parent=root, loc=(-0.22, -0.14, 0.18), scale=(1.3, 1.0, 0.45))
    add_sphere("Moss2", 0.10, p["moss"], parent=root, loc=(0.18, 0.22, 0.14), scale=(1.1, 1.2, 0.4))
    # Levitating Golden Ancient Sun Relic (`HoverGem`)
    gem = make_empty("HoverGem", parent=root, loc=(0, 0, 0.62))
    add_cylinder("RelicTop", 0.14, 0.005, 0.18, p["gold_glow"], parent=gem, loc=(0, 0, 0.09), segs=4, smooth=False)
    add_cylinder("RelicBot", 0.005, 0.14, 0.18, p["gold_glow"], parent=gem, loc=(0, 0, -0.09), segs=4, smooth=False)
    add_torus("RelicRing", 0.18, 0.018, p["accent"], parent=gem, loc=(0, 0, 0), rot=(0.5, 0.4, 0))
    return root


# =============================================================================
# EXPORT ALL 27 MODELS + RENDER 2 EEVEE SHOWCASE SHEETS
# =============================================================================

BUILDERS = [
    # New Tribes & Guardians (8)
    ("helm_katumba", lambda p: build_helm_katumba(p)),
    ("helm_ragnar", lambda p: build_helm_ragnar(p)),
    ("jaguar_warrior", build_jaguar_warrior),
    ("berserker", build_berserker),
    ("quetzal", build_quetzal),
    ("shaman", build_shaman),
    ("frost_yeti", build_frost_yeti),
    ("valkyrie", build_valkyrie),
    # 6 Tribe Cities + Neutral + City Wall (8)
    ("city_frelia", build_city_frelia),
    ("city_arthunion", build_city_arthunion),
    ("city_arabis", build_city_arabis),
    ("city_hann", build_city_hann),
    ("city_katumba", build_city_katumba),
    ("city_ragnar", build_city_ragnar),
    ("city_neutral", build_city_neutral),
    ("city_wall", build_city_wall),
    # 10 Resource Buildings + Ancient Ruins (11)
    ("bldg_farm", build_bldg_farm),
    ("bldg_windmill", build_bldg_windmill),
    ("bldg_mine", build_bldg_mine),
    ("bldg_quarry", build_bldg_quarry),
    ("bldg_lumber_mill", build_bldg_lumber_mill),
    ("bldg_paper_mill", build_bldg_paper_mill),
    ("bldg_camp", build_bldg_camp),
    ("bldg_pasture", build_bldg_pasture),
    ("bldg_coral_farm", build_bldg_coral_farm),
    ("bldg_fish_farm", build_bldg_fish_farm),
    ("prop_ruins", build_prop_ruins),
]


def render_showcase(filename, items, cols=4, spacing_x=2.2, spacing_y=2.2, cam_dist=10.5, cam_z=5.6):
    clear_scene()
    p = make_world_palette()

    # Studio backdrop floor
    add_box("StudioFloor", (24, 24, 0.1), p["marble"], loc=(0, 0, -0.06), bevel=0.0)

    rows = math.ceil(len(items) / cols)
    for idx, (label, fn) in enumerate(items):
        r = idx // cols
        c = idx % cols
        x = (c - (cols - 1) * 0.5) * spacing_x
        y = (r - (rows - 1) * 0.5) * spacing_y
        obj = fn(p)
        obj.location = Vector((x, y, 0.0))

    # Three-point sunlit diorama lighting
    def add_light(name, kind, energy, loc, rot, color=(1, 1, 1)):
        ld = bpy.data.lights.new(name, type=kind)
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = Euler(rot)
        return lo

    add_light("KeySun", "SUN", 3.4, (4, -6, 9), (math.radians(48), math.radians(12), math.radians(28)), (1.0, 0.96, 0.88))
    add_light("FillLight", "AREA", 180.0, (-6, -5, 5), (math.radians(58), 0, math.radians(-42)), (0.78, 0.90, 1.0))
    add_light("RimLight", "AREA", 140.0, (0, 7, 5), (math.radians(-55), 0, 0), (1.0, 0.95, 0.82))

    # Camera
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 42
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    bpy.context.scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector((0, -cam_dist, cam_z))
    direction = Vector((0, 0, 0.55)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj

    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 760
    sc.render.image_settings.file_format = "PNG"
    sc.view_settings.view_transform = "AgX"
    sc.world = bpy.data.worlds.new("Sky")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.42, 0.72, 0.92, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    out_png = os.path.join(OUT_RENDER_DIR, filename)
    sc.render.filepath = out_png
    bpy.ops.render.render(write_still=True)
    print(f"[RENDER] Saved {out_png}")


def main():
    exported = 0
    for name, fn in BUILDERS:
        clear_scene()
        p = make_world_palette()
        fn(p)
        out_path = os.path.join(OUT_MODELS_DIR, f"{name}.glb")
        export_glb(out_path)
        size_kb = os.path.getsize(out_path) / 1024.0
        print(f"[GLB] {name}.glb ({size_kb:.1f} KB)")
        exported += 1

    # Render showcase sheets for visual QA!
    tribes_and_cities = [
        ("jaguar_warrior", build_jaguar_warrior),
        ("berserker", build_berserker),
        ("quetzal", build_quetzal),
        ("shaman", build_shaman),
        ("frost_yeti", build_frost_yeti),
        ("valkyrie", build_valkyrie),
        ("city_frelia", build_city_frelia),
        ("city_arthunion", build_city_arthunion),
        ("city_arabis", build_city_arabis),
        ("city_hann", build_city_hann),
        ("city_katumba", build_city_katumba),
        ("city_ragnar", build_city_ragnar),
    ]
    render_showcase("showcase_v6_tribes_cities.png", tribes_and_cities, cols=4, spacing_x=2.15, spacing_y=2.25, cam_dist=9.8, cam_z=5.6)

    buildings_and_props = [
        ("city_neutral", build_city_neutral),
        ("city_wall", build_city_wall),
        ("bldg_farm", build_bldg_farm),
        ("bldg_windmill", build_bldg_windmill),
        ("bldg_mine", build_bldg_mine),
        ("bldg_quarry", build_bldg_quarry),
        ("bldg_lumber_mill", build_bldg_lumber_mill),
        ("bldg_paper_mill", build_bldg_paper_mill),
        ("bldg_camp", build_bldg_camp),
        ("bldg_pasture", build_bldg_pasture),
        ("bldg_coral_farm", build_bldg_coral_farm),
        ("bldg_fish_farm", build_bldg_fish_farm),
        ("prop_ruins", build_prop_ruins),
    ]
    render_showcase("showcase_v6_buildings.png", buildings_and_props, cols=5, spacing_x=1.85, spacing_y=1.95, cam_dist=9.5, cam_z=5.8)

    print(f"[DONE] Exported {exported} new v6.0 Blender .glb models into {OUT_MODELS_DIR}!")


if __name__ == "__main__":
    main()
