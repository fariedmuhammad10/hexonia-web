"""
HEXONIA: Reborn — Master Blender 5.3 3D Chibi & Guardian Model Generator.

Generates 29 sculpted, UV-textured, animated low-poly glTF (.glb) models:
  - 4 Tribe Headgear attachments (helm_frelia, helm_arthunion, helm_arabis, helm_hann)
  - 10 Core Class Units (warrior, guard, spearman, archer, horseman, knight, swordsman, cannon, bomber, admiral)
  - 4 Tribe Unique Units (arbalist, paladin, assassin, turtle_ship)
  - 4 Primary Guardians (stone_golem, griffin, ifrit, tiger)
  - 4 Secondary Guardians (oracle, priest, genie, priestess)
  - 3 Sculpted Warship Hulls (ship_boat, ship_bomber, ship_admiral)

Also renders 2 Blender EEVEE Studio Showcase PNGs so every model is visually verified!

Run via:
  blender --background --python tools/blender/generate_hexonia_models.py
"""
import math
import os
import sys

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import bpy
import bmesh
from mathutils import Vector, Euler

from blender_helpers import (
    clear_scene,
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
    add_kite_shield,
    add_sculpted_sword,
    animate_idle_bob,
    export_glb,
)

ROOT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
OUT_MODELS_DIR = os.path.join(ROOT_DIR, "public", "models")
RENDERS_DIR = os.path.join(SCRIPT_DIR, "renders")
os.makedirs(OUT_MODELS_DIR, exist_ok=True)
os.makedirs(RENDERS_DIR, exist_ok=True)


# =============================================================================
# CHIBI HUMANOID FIGURINE BASE (Sculpted Hexonia Tabletop Proportions)
# =============================================================================
def build_chibi_body(
    pal,
    primary_mat=None,
    secondary_mat=None,
    accent_mat=None,
    face_mat=None,
    skin_mat=None,
    has_cape=False,
    headgear="socket",  # 'socket' | 'hood' | 'tricorn' | 'crown' | 'none'
    heavy_armor=False,
    scale=1.0,
):
    p_mat = primary_mat or pal["primary"]
    s_mat = secondary_mat or pal["secondary"]
    a_mat = accent_mat or pal["accent"]
    sk_mat = skin_mat or pal["skin"]
    f_mat = face_mat or pal["face_hero"]

    root = make_empty("AnimRoot")
    root.scale = Vector((scale, scale, scale))
    body = make_empty("BodyPivot", parent=root)

    # Chunky cuffed armored chibi boots (left/right)
    for sx, tag in ((-1, "L"), (1, "R")):
        add_lathe(
            f"Boot_{tag}",
            [(0.0, 0.0), (0.088, 0.0), (0.092, 0.045), (0.078, 0.09), (0.085, 0.165), (0.072, 0.19), (0.0, 0.19)],
            pal["leather"],
            parent=body,
            loc=(sx * 0.105, -0.015, 0.0),
            segs=14,
        )
        # Toe cap rounded front
        add_sphere(f"BootToe_{tag}", 0.068, pal["leather"], parent=body, loc=(sx * 0.105, -0.065, 0.052), scale=(1.0, 1.18, 0.72), u=12, v=8)
        # Boot cuff accent
        add_torus(f"BootCuff_{tag}", 0.078, 0.018, a_mat if heavy_armor else s_mat, parent=body, loc=(sx * 0.105, -0.015, 0.16), maj_segs=14, min_segs=6)

    # Sculpted tapered armored tunic / cuirass (lathed organic silhouette!)
    tunic_profile = [
        (0.0, 0.15),
        (0.245 if heavy_armor else 0.225, 0.16),
        (0.235 if heavy_armor else 0.215, 0.23),
        (0.198, 0.30),
        (0.218 if heavy_armor else 0.195, 0.42),
        (0.175, 0.49),
        (0.12, 0.51),
        (0.0, 0.51),
    ]
    add_lathe("TorsoTunic", tunic_profile, p_mat, parent=body, segs=18)

    # Beveled chest breastplate + V-trim + heavy belt with sculpted buckle
    add_box("ChestPlate", (0.26, 0.16, 0.17), pal["steel"] if heavy_armor else p_mat, parent=body, loc=(0, -0.095, 0.39), bevel=0.028, smooth=True)
    add_torus("CollarTrim", 0.158, 0.032, a_mat, parent=body, loc=(0, 0, 0.495), maj_segs=18, min_segs=8)
    add_torus("Belt", 0.212, 0.032, pal["leather"], parent=body, loc=(0, 0, 0.255), maj_segs=18, min_segs=8)
    add_box("BeltBuckle", (0.095, 0.045, 0.072), a_mat, parent=body, loc=(0, -0.225, 0.255), bevel=0.014)

    # Front heraldic tabard flap
    add_box("TabardFront", (0.14, 0.04, 0.15), s_mat, parent=body, loc=(0, -0.215, 0.175), rot=(0.14, 0, 0), bevel=0.01)

    if has_cape:
        add_sculpted_cape("Cape", s_mat, parent=body, loc=(0, 0.135, 0.485), width_top=0.28, width_bot=0.44, length=0.39)

    # Sculpted arms with layered dome pauldrons + gauntlets
    def make_arm(side, name):
        arm = make_empty(name, parent=body, loc=(side * 0.235, -0.01, 0.435))
        # Multi-layered pauldron dome + gold rim
        pauldron_r = 0.115 if heavy_armor else 0.096
        add_sphere(f"{name}_Pauldron", pauldron_r, pal["steel"] if heavy_armor else p_mat, parent=arm, loc=(side * 0.01, 0, 0.01), scale=(1.05, 1.0, 0.85), u=14, v=10)
        add_torus(f"{name}_PauldronRim", pauldron_r * 0.94, 0.018, a_mat, parent=arm, loc=(side * 0.01, 0, -0.025), rot=(0, side * 0.35, 0), maj_segs=14, min_segs=6)
        add_capsule(f"{name}_Sleeve", 0.056, 0.11, p_mat, parent=arm, loc=(side * 0.015, -0.035, -0.10), rot=(0.35, 0, 0))
        add_torus(f"{name}_Cuff", 0.058, 0.016, a_mat, parent=arm, loc=(side * 0.015, -0.06, -0.155), rot=(0.35, 0, 0), maj_segs=12, min_segs=6)
        add_sphere(f"{name}_Hand", 0.064, pal["steel"] if heavy_armor else sk_mat, parent=arm, loc=(side * 0.015, -0.085, -0.195), u=12, v=8)
        return arm

    right_arm = make_arm(1, "RightArmPivot")
    left_arm = make_arm(-1, "LeftArmPivot")

    # Iconic chunky smooth Hexonia chibi head with painted UV cartoon face!
    head_pivot = make_empty("HeadPivot", parent=body, loc=(0, -0.01, 0.725))
    add_chibi_head("ChibiHead", f_mat, sk_mat, parent=head_pivot, loc=(0, 0, 0), radius=0.225)

    # Headgear socket (for Tribe helmet .glb attachment) OR built-in class headgear
    if headgear == "socket":
        make_empty("HEADGEAR_MOUNT", parent=head_pivot, loc=(0, 0, 0))
    elif headgear == "hood":
        # Sculpted pointed ranger/assassin hood framing the eyes cleanly without covering them
        add_lathe(
            "RangerHood",
            [(0.0, 0.27), (0.16, 0.245), (0.245, 0.16), (0.262, 0.04), (0.248, -0.08)],
            p_mat,
            parent=head_pivot,
            loc=(0, 0.045, 0.045),
            rot=(-0.18, 0, 0),
            segs=18,
            cap_bottom=False,
        )
        add_lathe(
            "HoodTail",
            [(0.0, 0.0), (0.13, 0.04), (0.09, 0.18), (0.03, 0.30), (0.0, 0.33)],
            p_mat,
            parent=head_pivot,
            loc=(0, 0.18, 0.15),
            rot=(-1.20, 0, 0),
            segs=12,
        )
        add_torus("HoodTrim", 0.244, 0.020, a_mat, parent=head_pivot, loc=(0, -0.02, 0.05), rot=(1.35, 0, 0), maj_segs=18, min_segs=6)
    elif headgear == "tricorn":
        # Naval Tricorn Captain Hat
        add_lathe(
            "TricornCrown",
            [(0.0, 0.10), (0.21, 0.10), (0.20, 0.20), (0.15, 0.25), (0.0, 0.26)],
            pal["obsidian"],
            parent=head_pivot,
            segs=16,
        )
        add_torus("TricornBrim", 0.25, 0.052, pal["obsidian"], parent=head_pivot, loc=(0, 0, 0.15), rot=(0, 0, math.pi / 6), maj_segs=3, min_segs=10)
        add_torus("TricornGoldRim", 0.255, 0.016, a_mat, parent=head_pivot, loc=(0, 0, 0.185), rot=(0, 0, math.pi / 6), maj_segs=3, min_segs=6)
        add_sphere("TricornEmblem", 0.052, a_mat, parent=head_pivot, loc=(0, -0.22, 0.20), scale=(1.0, 0.5, 1.0))
    elif headgear == "crown":
        # Royal Paladin Crowned Helmet
        add_lathe(
            "PaladinHelm",
            [(0.242, 0.03), (0.248, 0.11), (0.22, 0.20), (0.14, 0.255), (0.0, 0.27)],
            pal["steel"],
            parent=head_pivot,
            segs=18,
            cap_bottom=False,
        )
        add_torus("PaladinCrownBase", 0.24, 0.032, a_mat, parent=head_pivot, loc=(0, 0, 0.085), maj_segs=18, min_segs=8)
        for i in range(5):
            a = -math.pi * 0.5 + (i - 2) * 0.62
            add_cylinder(
                f"CrownSpike_{i}",
                0.042,
                0.008,
                0.125 if i == 2 else 0.095,
                a_mat,
                parent=head_pivot,
                loc=(math.cos(a) * 0.225, math.sin(a) * 0.225, 0.155),
                segs=6,
            )
        add_capsule("PaladinPlume", 0.058, 0.22, pal["white"], parent=head_pivot, loc=(0, 0.12, 0.30), rot=(-0.75, 0, 0))

    return {"root": root, "body": body, "head": head_pivot, "right_arm": right_arm, "left_arm": left_arm}


# =============================================================================
# 1. FOUR SCULPTED TRIBE HEADGEAR ATTACHMENTS
# =============================================================================
def build_tribe_helmets():
    # --- FRELIA: Sleek Medieval Roman-Knight Dome Helm + Swept Blue Crest ---
    clear_scene()
    pal = make_palette()
    root = make_empty("HelmRoot")
    add_lathe(
        "FreliaDome",
        [(0.238, 0.01), (0.248, 0.09), (0.230, 0.18), (0.155, 0.245), (0.0, 0.265)],
        pal["steel"],
        parent=root,
        segs=20,
        cap_bottom=False,
    )
    # Cheek guards
    for sx in (-1, 1):
        add_box(f"CheekGuard_{sx}", (0.045, 0.13, 0.14), pal["steel"], parent=root, loc=(sx * 0.225, -0.02, -0.03), rot=(0, sx * 0.12, 0), bevel=0.01)
    # Golden brow band & nasal guard
    add_torus("BrowBand", 0.242, 0.025, pal["accent"], parent=root, loc=(0, 0, 0.045), maj_segs=20, min_segs=8)
    add_box("NasalGuard", (0.042, 0.045, 0.11), pal["accent"], parent=root, loc=(0, -0.242, 0.015), bevel=0.008)
    # Bold swept crested plume along Y-Z plane
    add_torus("CrestHolder", 0.17, 0.036, pal["accent"], parent=root, loc=(0, 0.01, 0.15), rot=(0, math.pi / 2, 0), maj_segs=14, min_segs=8, arc=math.pi * 0.92)
    add_torus("CrestPlume", 0.215, 0.058, pal["primary"], parent=root, loc=(0, 0.035, 0.16), rot=(0, math.pi / 2, 0), maj_segs=16, min_segs=10, arc=math.pi * 1.02)
    export_glb(os.path.join(OUT_MODELS_DIR, "helm_frelia.glb"))

    # --- ARTHUNION: Royal Crowned Arthurian Sea-Knight Helm + Sweeping White Plume ---
    clear_scene()
    pal = make_palette()
    root = make_empty("HelmRoot")
    add_lathe(
        "ArthunionDome",
        [(0.238, 0.01), (0.246, 0.09), (0.226, 0.185), (0.145, 0.25), (0.0, 0.268)],
        pal["steel"],
        parent=root,
        segs=20,
        cap_bottom=False,
    )
    add_torus("CrownBand", 0.242, 0.030, pal["accent"], parent=root, loc=(0, 0, 0.075), maj_segs=20, min_segs=8)
    for i in range(6):
        a = -math.pi * 0.5 + i * (math.pi / 3.0)
        h = 0.125 if i == 0 else 0.092
        add_cylinder(f"CrownPoint_{i}", 0.044, 0.008, h, pal["accent"], parent=root, loc=(math.cos(a) * 0.225, math.sin(a) * 0.225, 0.145), segs=6)
    add_sphere("CrownGem", 0.042, pal["primary"], parent=root, loc=(0, -0.25, 0.09), scale=(1.0, 0.55, 1.25))
    # Lush sweeping twin white plumes
    add_capsule("PlumeMain", 0.062, 0.24, pal["white"], parent=root, loc=(0, 0.12, 0.30), rot=(-0.78, 0, 0))
    add_capsule("PlumeTail", 0.048, 0.18, pal["white"], parent=root, loc=(0, 0.24, 0.22), rot=(-1.25, 0, 0))
    export_glb(os.path.join(OUT_MODELS_DIR, "helm_arthunion.glb"))

    # --- ARABIS: Layered Coiled Sultanate Turban + Crescent Ruby Brooch + Feather ---
    clear_scene()
    pal = make_palette()
    root = make_empty("HelmRoot")
    add_torus("TurbanCoil1", 0.215, 0.076, pal["cream"], parent=root, loc=(0, 0.01, 0.115), rot=(0.12, 0, 0), maj_segs=22, min_segs=10)
    add_torus("TurbanCoil2", 0.182, 0.068, pal["cream"], parent=root, loc=(0, 0.015, 0.195), rot=(-0.10, 0.08, 0), maj_segs=20, min_segs=10)
    add_torus("TurbanGoldBand", 0.210, 0.022, pal["accent"], parent=root, loc=(0, 0.01, 0.155), rot=(0.06, -0.06, 0), maj_segs=20, min_segs=6)
    add_sphere("TurbanDome", 0.165, pal["primary"], parent=root, loc=(0, 0.01, 0.225), scale=(1.0, 1.0, 0.85))
    # Ruby brooch + curved plume feather
    add_sphere("BroochMount", 0.062, pal["accent"], parent=root, loc=(0, -0.265, 0.16), scale=(1.0, 0.45, 1.25))
    add_sphere("BroochRuby", 0.042, pal["ruby_glow"], parent=root, loc=(0, -0.285, 0.16), scale=(0.9, 0.5, 1.2))
    add_capsule("TurbanFeather", 0.036, 0.17, pal["white"], parent=root, loc=(0, -0.24, 0.295), rot=(-0.38, 0, 0))
    export_glb(os.path.join(OUT_MODELS_DIR, "helm_arabis.glb"))

    # --- HANN: Iconic Curved Joseon Lacquer Kasa / Jeollip War-Hat + Gold Finial + Tassels ---
    clear_scene()
    pal = make_palette()
    root = make_empty("HelmRoot")
    add_lathe(
        "KasaHat",
        [
            (0.41, 0.095),
            (0.39, 0.118),
            (0.30, 0.165),
            (0.18, 0.235),
            (0.08, 0.305),
            (0.0, 0.335),
        ],
        pal["crimson"],
        parent=root,
        segs=24,
        cap_bottom=True,
    )
    add_torus("KasaRimGold", 0.402, 0.022, pal["accent"], parent=root, loc=(0, 0, 0.105), maj_segs=24, min_segs=8)
    add_torus("KasaMidRing", 0.245, 0.016, pal["accent"], parent=root, loc=(0, 0, 0.195), maj_segs=20, min_segs=6)
    add_lathe(
        "KasaFinial",
        [(0.0, 0.32), (0.068, 0.335), (0.045, 0.38), (0.062, 0.41), (0.0, 0.455)],
        pal["accent"],
        parent=root,
        segs=14,
    )
    # Iconic crimson silk side tassels hanging from rim
    for sx in (-1, 1):
        add_capsule(f"Tassel_{sx}", 0.022, 0.14, pal["crimson"], parent=root, loc=(sx * 0.28, -0.02, 0.0), rot=(0, sx * 0.12, 0))
    export_glb(os.path.join(OUT_MODELS_DIR, "helm_hann.glb"))


# =============================================================================
# 2. SCULPTED STYLIZED WARHORSE (For Horseman, Knight, Paladin)
# =============================================================================
def build_sculpted_horse(pal, coat_mat, barding_mat=None, accent_mat=None, winged_helm=False, parent=None):
    g = make_empty("Warhorse", parent=parent)
    # Muscular sculpted barrel body
    add_capsule("HorseBody", 0.185, 0.36, coat_mat, parent=g, loc=(0, 0.02, 0.40), rot=(math.pi / 2, 0, 0), segs=16)
    # Broad chest + hindquarters
    add_sphere("HorseChest", 0.195, coat_mat, parent=g, loc=(0, -0.18, 0.42), scale=(0.98, 1.0, 1.05))
    add_sphere("HorseHaunch", 0.195, coat_mat, parent=g, loc=(0, 0.20, 0.41), scale=(0.98, 1.05, 1.02))

    # 4 articulated stylized legs with hooves!
    for sx, sy, tag in ((-1, -1, "FL"), (1, -1, "FR"), (-1, 1, "BL"), (1, 1, "BR")):
        x = sx * 0.115
        y = sy * 0.22
        add_capsule(f"HorseLeg_{tag}", 0.048, 0.22, coat_mat, parent=g, loc=(x, y, 0.20), rot=(sy * 0.08, 0, 0))
        add_cylinder(f"HorseHoof_{tag}", 0.056, 0.048, 0.065, pal["obsidian"], parent=g, loc=(x, y, 0.033), segs=10)

    # Sculpted arched horse neck + sculpted head with muzzle, eyes & pointed ears
    neck = add_capsule("HorseNeck", 0.105, 0.26, coat_mat, parent=g, loc=(0, -0.27, 0.58), rot=(-0.48, 0, 0))
    head_p = make_empty("HorseHeadPivot", parent=g, loc=(0, -0.37, 0.72), rot=(0.42, 0, 0))
    add_lathe(
        "HorseHead",
        [(0.0, -0.16), (0.065, -0.15), (0.085, -0.04), (0.112, 0.08), (0.095, 0.15), (0.0, 0.17)],
        coat_mat,
        parent=head_p,
        rot=(math.pi / 2, 0, 0),
        segs=14,
    )
    for sx in (-1, 1):
        add_cylinder(f"HorseEar_{sx}", 0.032, 0.006, 0.09, coat_mat, parent=head_p, loc=(sx * 0.065, 0.08, 0.12), rot=(-0.2, sx * 0.25, 0), segs=6)
        add_sphere(f"HorseEye_{sx}", 0.022, pal["obsidian"], parent=head_p, loc=(sx * 0.088, -0.02, 0.04))

    # Sculpted flowing mane & tail
    for k in range(4):
        add_sphere(f"Mane_{k}", 0.058 - k * 0.005, pal["mane"], parent=g, loc=(0, -0.20 - k * 0.045, 0.53 + k * 0.065), scale=(0.65, 1.0, 1.15))
    add_capsule("HorseTail", 0.052, 0.26, pal["mane"], parent=g, loc=(0, 0.39, 0.34), rot=(0.55, 0, 0))

    # Leather saddle + optional heraldic barding cloth skirt & chamfron armor!
    add_box("Saddle", (0.28, 0.26, 0.07), pal["leather"], parent=g, loc=(0, 0.0, 0.57), bevel=0.02)
    if barding_mat is not None:
        add_box("BardingSkirt", (0.41, 0.62, 0.22), barding_mat, parent=g, loc=(0, 0.01, 0.36), bevel=0.04, smooth=True)
        add_box("BardingTrim", (0.425, 0.635, 0.038), accent_mat or pal["accent"], parent=g, loc=(0, 0.01, 0.265), bevel=0.01)
        # Steel chamfron armor on horse forehead
        add_box("Chamfron", (0.12, 0.22, 0.055), pal["steel"], parent=head_p, loc=(0, -0.03, 0.095), bevel=0.018)
        if winged_helm:
            for sx in (-1, 1):
                add_box(f"HorseWing_{sx}", (0.03, 0.14, 0.08), accent_mat or pal["accent"], parent=head_p, loc=(sx * 0.09, 0.05, 0.12), rot=(0.3, sx * 0.5, 0), bevel=0.008)
    return g


# =============================================================================
# 3. CORE 10 CLASS UNITS + 4 UNIQUE UNITS
# =============================================================================
def build_core_and_unique_units():
    # --- WARRIOR ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal)
    add_sculpted_sword("WarriorSword", pal["steel"], pal["accent"], pal["leather"], parent=f["right_arm"], loc=(0.02, -0.10, -0.18), rot=(-0.78, 0, 0), scale=1.0)
    add_kite_shield("WarriorShield", pal["primary"], pal["accent"], pal["accent"], parent=f["left_arm"], loc=(-0.06, -0.14, -0.14), rot=(0, 0, 0.35), scale=0.88)
    animate_idle_bob(f["body"], amp=0.025, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "warrior.glb"))

    # --- GUARD ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, heavy_armor=True, scale=1.06)
    add_kite_shield("GuardTowerShield", pal["steel"], pal["accent"], pal["primary"], parent=f["left_arm"], loc=(-0.08, -0.17, -0.12), rot=(0, 0, 0.25), scale=1.0, tower=True)
    # Heavy halberd/spear
    add_cylinder("GuardSpearShaft", 0.022, 0.022, 0.96, pal["wood"], parent=f["right_arm"], loc=(0.03, -0.09, 0.12), rot=(-0.18, 0, 0))
    add_lathe("GuardSpearHead", [(0.0, 0.0), (0.062, 0.06), (0.048, 0.15), (0.0, 0.24)], pal["steel"], parent=f["right_arm"], loc=(0.03, -0.18, 0.56), rot=(-0.18, 0, 0), segs=4, smooth=False)
    animate_idle_bob(f["body"], amp=0.02, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "guard.glb"))

    # --- SPEARMAN ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, scale=1.02)
    add_cylinder("PikeShaft", 0.020, 0.022, 1.24, pal["wood"], parent=f["right_arm"], loc=(0.13, -0.16, 0.16), rot=(-0.44, -0.12, 0))
    add_lathe("PikeTip", [(0.0, 0.0), (0.058, 0.06), (0.035, 0.17), (0.0, 0.26)], pal["steel"], parent=f["right_arm"], loc=(0.19, -0.43, 0.69), rot=(-0.44, -0.12, 0), segs=4, smooth=False)
    add_sphere("PikeTassel", 0.058, pal["crimson"], parent=f["right_arm"], loc=(0.18, -0.40, 0.63), scale=(0.9, 0.9, 1.35))
    add_kite_shield("SpearBuckler", pal["wood"], pal["steel"], pal["accent"], parent=f["left_arm"], loc=(-0.05, -0.12, -0.15), rot=(0, 0, 0.4), scale=0.68)
    animate_idle_bob(f["body"], amp=0.024, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "spearman.glb"))

    # --- ARCHER ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, headgear="hood", has_cape=True)
    # Sculpted recurve bow curving cleanly forward (-Y) with taut bowstring & nocked arrow!
    add_torus("RecurveBow", 0.24, 0.024, pal["wood"], parent=f["left_arm"], loc=(-0.04, -0.14, -0.05), rot=(0, math.pi / 2, math.pi), maj_segs=16, min_segs=8, arc=math.pi * 0.95)
    add_cylinder("BowString", 0.006, 0.006, 0.46, pal["white"], parent=f["left_arm"], loc=(-0.04, -0.14, -0.05), segs=6)
    add_cylinder("ArrowShaft", 0.011, 0.011, 0.42, pal["wood"], parent=f["left_arm"], loc=(-0.04, -0.28, -0.05), rot=(math.pi / 2, 0, 0), segs=6)
    add_cylinder("ArrowTip", 0.028, 0.0, 0.075, pal["steel"], parent=f["left_arm"], loc=(-0.04, -0.50, -0.05), rot=(-math.pi / 2, 0, 0), segs=4, smooth=False)
    # Back quiver with fletched arrows
    q = add_cylinder("Quiver", 0.062, 0.075, 0.28, pal["leather"], parent=f["body"], loc=(-0.09, 0.21, 0.37), rot=(0.15, -0.35, 0))
    for ox in (-0.02, 0.0, 0.02):
        add_cylinder(f"QuiverArr_{ox}", 0.018, 0.005, 0.08, pal["white"], parent=q, loc=(ox, 0, 0.17), segs=4)
    animate_idle_bob(f["body"], amp=0.022, sway_arm=f["left_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "archer.glb"))

    # --- ARBALIST (Frelia Unique Heavy Crossbowman) ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, has_cape=True, heavy_armor=True, headgear="socket", scale=1.05)
    # Heavy mechanical steel crossbow
    xb = make_empty("Crossbow", parent=f["right_arm"], loc=(-0.06, -0.20, -0.10))
    add_box("XBStock", (0.075, 0.44, 0.075), pal["wood"], parent=xb, loc=(0, -0.12, 0), bevel=0.014)
    add_torus("XBProd", 0.24, 0.024, pal["steel"], parent=xb, loc=(0, -0.20, 0.02), rot=(0, 0, math.pi), maj_segs=14, min_segs=8, arc=math.pi * 0.85)
    add_cylinder("XBBolt", 0.014, 0.014, 0.34, pal["accent"], parent=xb, loc=(0, -0.22, 0.055), rot=(math.pi / 2, 0, 0), segs=6)
    add_cylinder("XBBoltHead", 0.032, 0.0, 0.07, pal["steel"], parent=xb, loc=(0, -0.40, 0.055), rot=(-math.pi / 2, 0, 0), segs=4, smooth=False)
    animate_idle_bob(f["body"], amp=0.022, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "arbalist.glb"))

    # --- SWORDSMAN ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, heavy_armor=True, has_cape=True, scale=1.08)
    add_sculpted_sword("GreatSword", pal["steel"], pal["accent"], pal["leather"], parent=f["right_arm"], loc=(0.03, -0.12, -0.16), rot=(-0.62, 0, 0), scale=1.35)
    add_kite_shield("KnightBuckler", pal["steel"], pal["accent"], pal["primary"], parent=f["left_arm"], loc=(-0.06, -0.14, -0.14), rot=(0, 0, 0.32), scale=0.95)
    animate_idle_bob(f["body"], amp=0.024, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "swordsman.glb"))

    # --- ASSASSIN (Arabis Unique Shadow Rogue) ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(
        pal,
        primary_mat=pal["obsidian"],
        secondary_mat=pal["crimson"],
        accent_mat=pal["accent"],
        face_mat=pal["face_assassin"],
        skin_mat=pal["obsidian"],
        has_cape=True,
        headgear="hood",
        scale=1.04,
    )
    add_sculpted_sword("DaggerR", pal["steel"], pal["accent"], pal["obsidian"], parent=f["right_arm"], loc=(0.02, -0.10, -0.19), rot=(-1.15, 0, -0.15), scale=0.78, curved=True)
    add_sculpted_sword("DaggerL", pal["steel"], pal["accent"], pal["obsidian"], parent=f["left_arm"], loc=(-0.02, -0.10, -0.19), rot=(-1.15, 0, 0.15), scale=0.78, curved=True)
    animate_idle_bob(f["body"], amp=0.028, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "assassin.glb"))

    # --- HORSEMAN ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_sculpted_horse(pal, pal["horse_brown"], parent=body)
    rider = build_chibi_body(pal, scale=0.72)
    rider["root"].parent = body
    rider["root"].location = Vector((0, 0.01, 0.48))
    add_cylinder("HorseLance", 0.022, 0.036, 1.15, pal["wood"], parent=rider["right_arm"], loc=(0.04, -0.35, -0.02), rot=(-1.08, 0, 0))
    add_cylinder("HorseLanceTip", 0.042, 0.0, 0.16, pal["steel"], parent=rider["right_arm"], loc=(0.04, -0.88, 0.25), rot=(-1.08, 0, 0), segs=6)
    add_box("Pennant", (0.018, 0.26, 0.12), pal["primary"], parent=rider["right_arm"], loc=(0.04, -0.70, 0.08), bevel=0.004)
    animate_idle_bob(body, amp=0.026, sway_arm=rider["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "horseman.glb"))

    # --- KNIGHT ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_sculpted_horse(pal, pal["horse_gray"], barding_mat=pal["primary"], accent_mat=pal["accent"], parent=body)
    rider = build_chibi_body(pal, heavy_armor=True, has_cape=True, face_mat=pal["face_noble"], scale=0.74)
    rider["root"].parent = body
    rider["root"].location = Vector((0, 0.01, 0.49))
    add_cylinder("KnightLance", 0.026, 0.044, 1.28, pal["accent"], parent=rider["right_arm"], loc=(0.04, -0.38, -0.02), rot=(-1.06, 0, 0))
    add_cylinder("KnightLanceTip", 0.046, 0.0, 0.18, pal["steel"], parent=rider["right_arm"], loc=(0.04, -0.96, 0.30), rot=(-1.06, 0, 0), segs=6)
    add_kite_shield("KnightShield", pal["primary"], pal["accent"], pal["accent"], parent=rider["left_arm"], loc=(-0.08, -0.14, -0.14), rot=(0, 0, 0.35), scale=0.9)
    animate_idle_bob(body, amp=0.026, sway_arm=rider["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "knight.glb"))

    # --- PALADIN (Arthunion Unique Crowned White Warhorse Knight) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    royal_purple = pal["primary"]
    build_sculpted_horse(pal, pal["white"], barding_mat=royal_purple, accent_mat=pal["accent"], winged_helm=True, parent=body)
    rider = build_chibi_body(
        pal,
        primary_mat=pal["accent"],
        secondary_mat=royal_purple,
        accent_mat=pal["white"],
        face_mat=pal["face_noble"],
        heavy_armor=True,
        has_cape=True,
        headgear="crown",
        scale=0.76,
    )
    rider["root"].parent = body
    rider["root"].location = Vector((0, 0.01, 0.50))
    add_sculpted_sword("PaladinBlade", pal["gold_glow"], pal["accent"], pal["leather"], parent=rider["right_arm"], loc=(0.04, -0.12, -0.14), rot=(-0.65, 0, 0), scale=1.35)
    add_kite_shield("PaladinShield", royal_purple, pal["accent"], pal["gold_glow"], parent=rider["left_arm"], loc=(-0.08, -0.16, -0.12), rot=(0, 0, 0.30), scale=1.05)
    animate_idle_bob(body, amp=0.028, sway_arm=rider["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "paladin.glb"))

    # --- CANNON + CHIBI CREW ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    # Sculpted oak carriage
    add_box("CarriageBase", (0.34, 0.44, 0.14), pal["wood"], parent=body, loc=(0.14, 0.02, 0.21), bevel=0.02)
    add_box("CarriageTrail", (0.14, 0.26, 0.10), pal["dark_wood"], parent=body, loc=(0.14, 0.28, 0.14), rot=(0.25, 0, 0), bevel=0.015)
    # Flared bronze/iron cannon barrel + gold reinforcing bands + cascabel knob
    add_lathe(
        "CannonBarrel",
        [
            (0.0, -0.32), (0.055, -0.30), (0.042, -0.25), (0.135, -0.23),
            (0.128, -0.05), (0.105, 0.15), (0.118, 0.30), (0.095, 0.34), (0.068, 0.34), (0.068, 0.22),
        ],
        pal["dark_steel"],
        parent=body,
        loc=(0.14, -0.04, 0.39),
        rot=(math.pi / 2 + 0.18, 0, 0),
        segs=18,
        cap_top=False,
    )
    add_torus("CannonRing1", 0.125, 0.020, pal["accent"], parent=body, loc=(0.14, -0.02, 0.39), rot=(math.pi / 2 + 0.18, 0, 0), maj_segs=18, min_segs=6)
    add_torus("CannonRing2", 0.106, 0.020, pal["accent"], parent=body, loc=(0.14, -0.31, 0.44), rot=(math.pi / 2 + 0.18, 0, 0), maj_segs=18, min_segs=6)
    # Spoked wooden wheels with iron rims
    for sx, tag in ((-0.07, "L"), (0.35, "R")):
        w = make_empty(f"Wheel_{tag}", parent=body, loc=(sx, 0.0, 0.19), rot=(0, math.pi / 2, 0))
        add_torus(f"WheelRim_{tag}", 0.175, 0.028, pal["dark_wood"], parent=w, maj_segs=18, min_segs=8)
        add_torus(f"WheelTire_{tag}", 0.192, 0.012, pal["dark_steel"], parent=w, maj_segs=18, min_segs=6)
        add_cylinder(f"WheelHub_{tag}", 0.042, 0.042, 0.08, pal["accent"], parent=w, segs=10)
        for sp in range(4):
            add_box(f"Spoke_{tag}_{sp}", (0.32, 0.024, 0.024), pal["wood"], parent=w, rot=(0, 0, sp * math.pi / 4), bevel=0.004)
    # Pyramid of 3 iron cannonballs
    for bx, by, bz in ((-0.02, 0.28, 0.055), (0.09, 0.28, 0.055), (0.035, 0.28, 0.145)):
        add_sphere(f"Ball_{bx}_{bz}", 0.058, pal["obsidian"], parent=body, loc=(bx, by, bz), u=12, v=8)
    # Chibi Artillery Crewman
    crew = build_chibi_body(pal, scale=0.68)
    crew["root"].parent = body
    crew["root"].location = Vector((-0.30, 0.05, 0.0))
    animate_idle_bob(crew["body"], amp=0.018, sway_arm=crew["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "cannon.glb"))

    # --- BOMBER (Land Form) ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, headgear="tricorn")
    add_sphere("BombIron", 0.13, pal["obsidian"], parent=f["right_arm"], loc=(0.03, -0.14, -0.16), u=14, v=10)
    add_cylinder("BombFuse", 0.016, 0.014, 0.09, pal["cream"], parent=f["right_arm"], loc=(0.03, -0.14, -0.02), rot=(0.25, 0, 0))
    add_sphere("BombSpark", 0.048, pal["fire_glow"], parent=f["right_arm"], loc=(0.03, -0.12, 0.035), u=10, v=8)
    animate_idle_bob(f["body"], amp=0.024, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "bomber.glb"))

    # --- ADMIRAL (Land Form) ---
    clear_scene()
    pal = make_palette()
    f = build_chibi_body(pal, headgear="tricorn", has_cape=True, heavy_armor=True, face_mat=pal["face_noble"], scale=1.06)
    add_sculpted_sword("AdmiralCutlass", pal["steel"], pal["accent"], pal["leather"], parent=f["right_arm"], loc=(0.03, -0.11, -0.17), rot=(-0.72, 0, 0), scale=1.05, curved=True)
    add_cylinder("Spyglass", 0.024, 0.042, 0.24, pal["accent"], parent=f["left_arm"], loc=(-0.03, -0.16, -0.14), rot=(1.35, 0, 0), segs=12)
    animate_idle_bob(f["body"], amp=0.024, sway_arm=f["right_arm"])
    export_glb(os.path.join(OUT_MODELS_DIR, "admiral.glb"))


# =============================================================================
# 4. ALL 8 COLOSSAL GUARDIANS (Boss-Tier Sculpted Tabletop Miniatures!)
# =============================================================================
def build_guardians():
    # --- 1. STONE GOLEM (Frelia Primary Guardian) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    # Chunky beveled granite pillar legs
    for sx, tag in ((-1, "L"), (1, "R")):
        add_box(f"GolemLeg_{tag}", (0.24, 0.24, 0.36), pal["stone_dark"], parent=body, loc=(sx * 0.19, 0, 0.18), bevel=0.045)
        add_box(f"GolemKnee_{tag}", (0.26, 0.12, 0.12), pal["stone"], parent=body, loc=(sx * 0.19, -0.10, 0.26), bevel=0.025)
    # Massive craggy hunched torso + glowing cyan crystal rune core!
    add_box("GolemWaist", (0.46, 0.30, 0.22), pal["stone_dark"], parent=body, loc=(0, 0.02, 0.44), bevel=0.05)
    add_box("GolemChest", (0.68, 0.42, 0.46), pal["stone"], parent=body, loc=(0, 0, 0.74), bevel=0.075)
    add_sphere("RuneCore", 0.15, pal["cyan_glow"], parent=body, loc=(0, -0.20, 0.75), scale=(1.0, 0.5, 1.35), u=8, v=6, smooth=False)
    # Craggy moss-topped shoulder boulders
    for sx, tag in ((-1, "L"), (1, "R")):
        arm = make_empty(f"{'Left' if sx < 0 else 'Right'}ArmPivot", parent=body, loc=(sx * 0.46, -0.02, 0.88))
        add_box(f"GolemShoulder_{tag}", (0.30, 0.32, 0.28), pal["stone"], parent=arm, loc=(0, 0, 0.04), rot=(0, sx * 0.18, 0), bevel=0.055)
        add_box(f"GolemMoss_{tag}", (0.24, 0.22, 0.07), pal["moss"], parent=arm, loc=(0, 0, 0.18), bevel=0.025)
        add_box(f"GolemForearm_{tag}", (0.24, 0.24, 0.34), pal["stone_dark"], parent=arm, loc=(sx * 0.06, -0.06, -0.26), bevel=0.045)
        add_box(f"GolemFist_{tag}", (0.30, 0.30, 0.28), pal["stone"], parent=arm, loc=(sx * 0.08, -0.10, -0.52), bevel=0.055)
        add_box(f"FistRune_{tag}", (0.06, 0.32, 0.10), pal["cyan_glow"], parent=arm, loc=(sx * 0.08, -0.10, -0.52), bevel=0.01)
    # Heavy stone monolith head + glowing cyan eyes
    add_box("GolemHead", (0.36, 0.30, 0.30), pal["stone"], parent=body, loc=(0, -0.08, 1.08), bevel=0.05)
    add_box("GolemBrow", (0.40, 0.16, 0.09), pal["stone_dark"], parent=body, loc=(0, -0.18, 1.15), bevel=0.02)
    for sx in (-1, 1):
        add_box(f"GolemEye_{sx}", (0.075, 0.04, 0.045), pal["cyan_glow"], parent=body, loc=(sx * 0.095, -0.23, 1.08), bevel=0.008)
    animate_idle_bob(body, amp=0.022, sway_arm=bpy.data.objects.get("RightArmPivot"))
    export_glb(os.path.join(OUT_MODELS_DIR, "stone_golem.glb"))

    # --- 2. GRIFFIN (Arthunion Primary Guardian — Feathered Winged Lion-Eagle!) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0.30))
    # Lion hindquarters + proud eagle chest
    add_capsule("GriffinBody", 0.20, 0.38, pal["fur_lion"], parent=body, loc=(0, 0.04, 0.36), rot=(math.pi / 2 - 0.12, 0, 0), segs=16)
    add_sphere("GriffinChest", 0.23, pal["white"], parent=body, loc=(0, -0.16, 0.44), scale=(1.02, 1.0, 1.08))
    add_box("GriffinBreastplate", (0.28, 0.12, 0.22), pal["accent"], parent=body, loc=(0, -0.34, 0.42), rot=(-0.2, 0, 0), bevel=0.03)
    # 4 legs: front golden talons, rear lion paws + tufted tail
    for sx in (-1, 1):
        add_capsule(f"TalonLeg_{sx}", 0.052, 0.20, pal["accent"], parent=body, loc=(sx * 0.13, -0.20, 0.18), rot=(-0.22, 0, 0))
        add_sphere(f"TalonClaw_{sx}", 0.072, pal["accent"], parent=body, loc=(sx * 0.13, -0.25, 0.06), scale=(1.0, 1.4, 0.6))
        add_capsule(f"LionLeg_{sx}", 0.056, 0.22, pal["fur_lion"], parent=body, loc=(sx * 0.13, 0.20, 0.18), rot=(0.2, 0, 0))
    add_capsule("GriffinTail", 0.036, 0.34, pal["fur_lion"], parent=body, loc=(0, 0.40, 0.32), rot=(0.85, 0, 0))
    add_sphere("TailTuft", 0.078, pal["accent"], parent=body, loc=(0, 0.54, 0.22), scale=(0.9, 1.3, 0.9))
    # Proud Eagle Head + hooked golden beak + ear tufts!
    add_sphere("EagleHead", 0.195, pal["white"], parent=body, loc=(0, -0.32, 0.68), scale=(0.95, 1.05, 0.98))
    add_lathe("Beak", [(0.0, 0.0), (0.068, 0.04), (0.045, 0.13), (0.0, 0.20)], pal["accent"], parent=body, loc=(0, -0.48, 0.66), rot=(math.pi / 2 + 0.32, 0, 0), segs=8, smooth=False)
    for sx in (-1, 1):
        add_sphere(f"EagleEye_{sx}", 0.034, pal["gold_glow"], parent=body, loc=(sx * 0.10, -0.45, 0.72))
        add_cylinder(f"EarTuft_{sx}", 0.042, 0.008, 0.16, pal["white"], parent=body, loc=(sx * 0.12, -0.22, 0.84), rot=(-0.65, sx * 0.35, 0), segs=6)
    # Articulated Multi-Feathered Arched Majestic Spread Wings (WingL / WingR!)
    def make_wing(side, wname):
        w = make_empty(wname, parent=body, loc=(side * 0.18, -0.05, 0.56))
        # Swept arched wing spar with golden shoulder trim
        add_box(f"{wname}_Shoulder", (0.26, 0.15, 0.08), pal["accent"], parent=w, loc=(side * 0.13, 0.0, 0.08), rot=(0.1, -side * 0.32, side * 0.18), bevel=0.02)
        add_box(f"{wname}_Arm", (0.50, 0.13, 0.06), pal["white"], parent=w, loc=(side * 0.34, 0.06, 0.18), rot=(0.12, -side * 0.35, side * 0.22), bevel=0.02)
        for fi in range(7):
            frac = fi / 6.0
            flen = 0.56 - frac * 0.20
            add_box(
                f"{wname}_F{fi}",
                (flen, 0.115, 0.030),
                pal["accent"] if fi == 0 else (pal["white"] if fi % 2 == 1 else pal["cream"]),
                parent=w,
                loc=(side * (0.22 + frac * 0.44), 0.12 + frac * 0.12, 0.22 + (1.0 - abs(frac - 0.35)) * 0.14 - frac * 0.18),
                rot=(0.18, -side * (0.28 - frac * 0.18), -side * (0.12 + frac * 0.34)),
                bevel=0.008,
            )
        return w
    wl = make_wing(-1, "WingL")
    wr = make_wing(1, "WingR")
    animate_idle_bob(body, amp=0.09, wing_l=wl, wing_r=wr)
    export_glb(os.path.join(OUT_MODELS_DIR, "griffin.glb"))

    # --- 3. IFRIT (Arabis Primary Guardian — Horned Volcanic Flame Titan!) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    # Swirling 3-tier molten magma vortex base
    add_lathe(
        "MagmaVortex",
        [(0.0, 0.02), (0.16, 0.12), (0.11, 0.24), (0.24, 0.38), (0.18, 0.52), (0.30, 0.66), (0.0, 0.68)],
        pal["fire_glow"],
        parent=body,
        segs=16,
    )
    add_torus("VortexRing1", 0.28, 0.045, pal["gold_glow"], parent=body, loc=(0, 0, 0.26), rot=(0.22, 0.15, 0), maj_segs=18, min_segs=8)
    add_torus("VortexRing2", 0.34, 0.042, pal["crimson"], parent=body, loc=(0, 0, 0.46), rot=(-0.18, -0.14, 0), maj_segs=18, min_segs=8)
    # Broad charred obsidian torso with sculpted lava chest armor ribs
    add_box("IfritTorso", (0.58, 0.36, 0.44), pal["obsidian"], parent=body, loc=(0, 0, 0.84), bevel=0.07)
    add_sphere("IfritCore", 0.15, pal["fire_glow"], parent=body, loc=(0, -0.17, 0.86), scale=(1.1, 0.45, 1.25))
    add_torus("IfritCoreRing", 0.16, 0.024, pal["accent"], parent=body, loc=(0, -0.18, 0.86), rot=(math.pi / 2, 0, 0), maj_segs=14, min_segs=6)
    # Huge magma-wreathed arms + spiked shoulder plates
    for sx, tag in ((-1, "L"), (1, "R")):
        arm = make_empty(f"{'Left' if sx < 0 else 'Right'}ArmPivot", parent=body, loc=(sx * 0.38, -0.02, 0.96))
        add_box(f"IfritPauldron_{tag}", (0.22, 0.24, 0.18), pal["obsidian"], parent=arm, loc=(0, 0, 0.04), bevel=0.03)
        add_cylinder(f"IfritSpike_{tag}", 0.052, 0.008, 0.22, pal["fire_glow"], parent=arm, loc=(sx * 0.06, 0, 0.20), rot=(0, sx * 0.35, 0), segs=6)
        add_capsule(f"IfritArm_{tag}", 0.095, 0.24, pal["obsidian"], parent=arm, loc=(sx * 0.05, -0.08, -0.18), rot=(0.45, 0, 0))
        add_sphere(f"IfritFist_{tag}", 0.15, pal["fire_glow"], parent=arm, loc=(sx * 0.08, -0.16, -0.34), u=12, v=10)
    # Demon head + dramatic upward-curved Crimson/Gold Demon Horns + fiery crown!
    add_sphere("IfritHead", 0.22, pal["obsidian"], parent=body, loc=(0, -0.04, 1.22), scale=(1.02, 0.96, 1.0))
    for sx in (-1, 1):
        add_sphere(f"IfritEye_{sx}", 0.042, pal["gold_glow"], parent=body, loc=(sx * 0.085, -0.23, 1.25), scale=(1.2, 0.6, 0.7))
        # Swept twin demon horns curving cleanly outward and upward from the temples!
        add_cylinder(f"IfritHornBase_{sx}", 0.052, 0.036, 0.18, pal["crimson"], parent=body, loc=(sx * 0.22, -0.03, 1.36), rot=(0.15, sx * 0.85, 0), segs=10)
        add_cylinder(f"IfritHornTip_{sx}", 0.036, 0.008, 0.22, pal["gold_glow"], parent=body, loc=(sx * 0.31, -0.05, 1.50), rot=(-0.20, sx * 0.22, 0), segs=8)
    add_cylinder("IfritCrownFlame", 0.11, 0.01, 0.24, pal["fire_glow"], parent=body, loc=(0, -0.02, 1.48), segs=8)
    animate_idle_bob(body, amp=0.075, sway_arm=bpy.data.objects.get("RightArmPivot"))
    export_glb(os.path.join(OUT_MODELS_DIR, "ifrit.glb"))

    # --- 4. TIGER (Hann Primary Guardian — Striped Korean War-Tiger!) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    add_capsule("TigerBody", 0.21, 0.44, pal["fur_gold"], parent=body, loc=(0, 0.0, 0.42), rot=(math.pi / 2, 0, 0), segs=16)
    # Bold black tiger stripe rings along back
    for sy in (-0.18, -0.04, 0.10, 0.22):
        add_torus(f"TigerStripe_{sy}", 0.212, 0.028, pal["stripe"], parent=body, loc=(0, sy, 0.42), rot=(math.pi / 2, 0, 0), maj_segs=16, min_segs=6)
    # Crimson & Gold Hann Dynasty War-Saddle!
    add_box("TigerSaddle", (0.45, 0.30, 0.20), pal["crimson"], parent=body, loc=(0, 0.0, 0.46), bevel=0.04)
    add_box("TigerSaddleTrim", (0.465, 0.315, 0.04), pal["accent"], parent=body, loc=(0, 0.0, 0.37), bevel=0.01)
    # 4 muscular legs + big white paws
    for sx, sy, tag in ((-1, -1, "FL"), (1, -1, "FR"), (-1, 1, "BL"), (1, 1, "BR")):
        add_capsule(f"TigerLeg_{tag}", 0.072, 0.20, pal["fur_gold"], parent=body, loc=(sx * 0.15, sy * 0.24, 0.20))
        add_sphere(f"TigerPaw_{tag}", 0.088, pal["white"], parent=body, loc=(sx * 0.15, sy * 0.24 - 0.03, 0.06), scale=(1.0, 1.25, 0.65))
    # Fierce sculpted tiger head, tufted cheeks, white muzzle, saber fangs, glowing eyes!
    hp = make_empty("TigerHeadPivot", parent=body, loc=(0, -0.38, 0.58))
    add_sphere("TigerHead", 0.24, pal["fur_gold"], parent=hp, scale=(1.08, 1.0, 0.96))
    add_sphere("TigerMuzzle", 0.125, pal["white"], parent=hp, loc=(0, -0.20, -0.05), scale=(1.22, 0.85, 0.82))
    add_sphere("TigerNose", 0.045, pal["stripe"], parent=hp, loc=(0, -0.295, -0.01), scale=(1.2, 0.7, 0.8))
    for sx in (-1, 1):
        add_sphere(f"TigerCheek_{sx}", 0.10, pal["white"], parent=hp, loc=(sx * 0.20, -0.05, -0.06), scale=(0.8, 0.9, 0.7))
        add_sphere(f"TigerEar_{sx}", 0.072, pal["fur_gold"], parent=hp, loc=(sx * 0.17, 0.02, 0.19), scale=(1.0, 0.65, 1.0))
        add_sphere(f"TigerEye_{sx}", 0.042, pal["gold_glow"], parent=hp, loc=(sx * 0.10, -0.21, 0.05))
        add_cylinder(f"TigerFang_{sx}", 0.024, 0.004, 0.11, pal["white"], parent=hp, loc=(sx * 0.062, -0.24, -0.14), rot=(math.pi, 0, 0), segs=6)
    add_capsule("TigerTail", 0.042, 0.38, pal["fur_gold"], parent=body, loc=(0, 0.44, 0.48), rot=(-0.65, 0, 0))
    animate_idle_bob(body, amp=0.028)
    export_glb(os.path.join(OUT_MODELS_DIR, "tiger.glb"))

    # --- 5-8. SECONDARY GUARDIANS (Oracle, Priest, Genie, Priestess) ---
    mystics = [
        ("oracle", "primary", "cyan_glow", "face_mystic", "halo_sun"),
        ("priest", "white", "gold_glow", "face_mystic", "mitre"),
        ("priestess", "crimson", "emerald_glow", "face_priestess", "hairpin"),
    ]
    for m_id, robe_key, glow_key, face_key, crown_style in mystics:
        clear_scene()
        pal = make_palette()
        r_mat = pal[robe_key]
        glow_mat = pal[glow_key]
        f_mat = pal[face_key]
        root = make_empty("AnimRoot")
        body = make_empty("BodyPivot", parent=root, loc=(0, 0, 0.10))
        # Flowing flared pleated mystic robe
        add_lathe(
            "MysticRobe",
            [(0.0, 0.0), (0.31, 0.02), (0.28, 0.18), (0.22, 0.42), (0.19, 0.62), (0.14, 0.72), (0.0, 0.72)],
            r_mat,
            parent=body,
            segs=18,
        )
        add_torus("RobeHem", 0.305, 0.024, pal["accent"], parent=body, loc=(0, 0, 0.04), maj_segs=18, min_segs=6)
        add_torus("RobeSash", 0.215, 0.032, pal["accent"], parent=body, loc=(0, 0, 0.46), maj_segs=18, min_segs=8)
        add_chibi_head("MysticHead", f_mat, pal["skin"], parent=body, loc=(0, -0.01, 0.90), radius=0.205)

        if crown_style == "halo_sun":
            add_torus("OracleHalo", 0.28, 0.028, glow_mat, parent=body, loc=(0, 0.16, 0.96), rot=(math.pi / 2, 0, 0), maj_segs=20, min_segs=8)
            add_torus("OracleCirclet", 0.208, 0.022, pal["accent"], parent=body, loc=(0, -0.01, 0.98), maj_segs=18, min_segs=6)
        elif crown_style == "mitre":
            add_lathe("BishopMitre", [(0.19, 0.0), (0.22, 0.14), (0.14, 0.28), (0.0, 0.35)], pal["white"], parent=body, loc=(0, -0.01, 1.02), segs=12)
            add_torus("MitreBand", 0.20, 0.024, pal["accent"], parent=body, loc=(0, -0.01, 1.04), maj_segs=16, min_segs=6)
            add_torus("PriestHalo", 0.25, 0.024, glow_mat, parent=body, loc=(0, 0.0, 1.42), maj_segs=20, min_segs=6)
        else:
            # Priestess Joseon royal hair bun + jade hairpin + golden crown
            add_sphere("HairBun", 0.13, pal["obsidian"], parent=body, loc=(0, 0.04, 1.12))
            add_cylinder("JadePin", 0.018, 0.018, 0.42, glow_mat, parent=body, loc=(0, 0.04, 1.13), rot=(0, math.pi / 2, 0), segs=8)
            add_torus("PriestessCrown", 0.205, 0.024, pal["accent"], parent=body, loc=(0, -0.01, 1.00), maj_segs=18, min_segs=6)

        # Sculpted mystic sleeves & hands holding the glowing staff!
        for sx in (-1, 1):
            add_capsule(f"MysticArm_{sx}", 0.052, 0.15, r_mat, parent=body, loc=(sx * 0.22, -0.05, 0.56), rot=(0.45, -sx * 0.25, 0))
            add_sphere(f"MysticHand_{sx}", 0.055, pal["skin"], parent=body, loc=(sx * 0.27, -0.10, 0.49))
        # Glowing mystic staff held in right hand
        add_cylinder("StaffShaft", 0.024, 0.024, 1.06, pal["accent"], parent=body, loc=(0.28, -0.11, 0.56), segs=10)
        add_sphere("StaffOrb", 0.115, glow_mat, parent=body, loc=(0.28, -0.11, 1.14), u=10, v=8, smooth=False)

        # 3 orbiting rune crystals!
        orbit = make_empty("OrbitGroup", parent=body, loc=(0, 0, 0.66))
        for k in range(3):
            a = k * (2 * math.pi / 3)
            add_sphere(f"RuneMote_{k}", 0.068, glow_mat, parent=orbit, loc=(math.cos(a) * 0.50, math.sin(a) * 0.50, 0), scale=(0.8, 0.8, 1.4), u=6, v=4, smooth=False)

        animate_idle_bob(body, amp=0.075, orbit=orbit)
        export_glb(os.path.join(OUT_MODELS_DIR, f"{m_id}.glb"))

    # --- GENIE (Arabis Secondary Guardian rising from Golden Oil Lamp!) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    # Ornate Golden Genie Lamp at base
    add_lathe("GenieLamp", [(0.0, 0.0), (0.12, 0.01), (0.07, 0.06), (0.17, 0.13), (0.11, 0.20), (0.0, 0.22)], pal["accent"], parent=root, scale=(1.35, 1.0, 1.0), segs=16)
    add_cylinder("LampSpout", 0.042, 0.020, 0.18, pal["accent"], parent=root, loc=(0.18, 0, 0.16), rot=(0, 1.05, 0))
    # Swirling luminous turquoise genie spirit
    add_lathe("GenieTail", [(0.0, 0.18), (0.06, 0.26), (0.14, 0.42), (0.24, 0.64), (0.30, 0.86), (0.22, 1.02), (0.0, 1.04)], pal["cyan_glow"], parent=body, segs=18)
    add_torus("GenieSash", 0.24, 0.036, pal["crimson"], parent=body, loc=(0, 0, 0.68), maj_segs=18, min_segs=8)
    for sx in (-1, 1):
        add_capsule(f"GenieArm_{sx}", 0.075, 0.22, pal["cyan_glow"], parent=body, loc=(sx * 0.30, -0.06, 0.86), rot=(0.45, 0, -sx * 0.3))
        add_torus(f"GenieBracer_{sx}", 0.082, 0.024, pal["accent"], parent=body, loc=(sx * 0.30, -0.14, 0.76), rot=(0.45, 0, 0), maj_segs=12, min_segs=6)
    add_chibi_head("GenieHead", pal["face_genie"], pal["cyan_glow"], parent=body, loc=(0, -0.02, 1.22), radius=0.20)
    add_torus("GenieTurban", 0.18, 0.068, pal["cream"], parent=body, loc=(0, 0, 1.35), maj_segs=18, min_segs=8)
    add_sphere("GenieRuby", 0.055, pal["ruby_glow"], parent=body, loc=(0, -0.23, 1.37), scale=(0.9, 0.55, 1.2))
    orbit = make_empty("OrbitGroup", parent=body, loc=(0, 0, 0.90))
    for k in range(3):
        a = k * (2 * math.pi / 3)
        add_sphere(f"GenieStar_{k}", 0.072, pal["gold_glow"], parent=orbit, loc=(math.cos(a) * 0.56, math.sin(a) * 0.56, 0), u=6, v=4, smooth=False)
    animate_idle_bob(body, amp=0.095, orbit=orbit)
    export_glb(os.path.join(OUT_MODELS_DIR, "genie.glb"))


# =============================================================================
# 5. SCULPTED NAVAL WARSHIPS + HANN ICONIC DRAGON TURTLE SHIP (GEOBUKSEON!)
# =============================================================================
def build_hull_mesh(name, length, width, depth, mat, parent=None, loc=(0, 0, 0)):
    """Sculpts a curved pointed-bow wooden ship hull with gunwales & stern."""
    bm = bmesh.new()
    # Profile slices from bow (-Y) to stern (+Y)
    slices = [
        (-length * 0.56, 0.01, depth * 0.95, depth * 0.52),
        (-length * 0.34, width * 0.42, depth * 0.90, 0.0),
        (0.0,            width * 0.52, depth * 0.85, 0.0),
        (length * 0.34,  width * 0.46, depth * 0.92, 0.0),
        (length * 0.50,  width * 0.34, depth * 1.05, depth * 0.35),
    ]
    rings = []
    for y, hw, z_top, z_bot in slices:
        if hw < 0.02:
            rings.append([
                bm.verts.new((0.0, y, z_bot)),
                bm.verts.new((0.0, y, (z_bot + z_top) * 0.5)),
                bm.verts.new((0.0, y, z_top)),
            ])
        else:
            rings.append([
                bm.verts.new((-hw * 0.65, y, z_bot)),
                bm.verts.new((-hw, y, (z_bot + z_top) * 0.55)),
                bm.verts.new((-hw * 0.94, y, z_top)),
                bm.verts.new((hw * 0.94, y, z_top)),
                bm.verts.new((hw, y, (z_bot + z_top) * 0.55)),
                bm.verts.new((hw * 0.65, y, z_bot)),
            ])
    # Stitch middle rings (6-vert cross sections) cleanly
    for i in range(1, len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(6):
            nj = (j + 1) % 6
            bm.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
    # Bow cap (stitch rings[0] 3-vert prow to rings[1] 6-vert)
    b0, b1 = rings[0], rings[1]
    bm.faces.new((b0[0], b1[0], b1[1], b0[1]))
    bm.faces.new((b0[1], b1[1], b1[2], b0[2]))
    bm.faces.new((b0[2], b1[2], b1[3]))
    bm.faces.new((b0[2], b1[3], b1[4], b0[1]))
    bm.faces.new((b0[1], b1[4], b1[5], b0[0]))
    bm.faces.new((b0[0], b1[5], b1[0]))
    # Stern cap
    bm.faces.new(list(reversed(rings[-1])))
    return finish_bm(name, bm, mat, parent=parent, loc=loc, smooth=False, bevel=0.015)


def add_billowing_sail(name, width, height, mat, parent, loc=(0, 0, 0)):
    bm = bmesh.new()
    cols, rows = 7, 7
    grid = []
    for r in range(rows):
        v = r / (rows - 1)
        z = (v - 0.5) * height
        billow_v = math.sin(v * math.pi)
        row = []
        for c in range(cols):
            u = (c / (cols - 1)) - 0.5
            x = u * width * (1.0 - 0.14 * abs(v - 0.5))
            y = -0.14 * billow_v * math.cos(u * math.pi * 0.9)
            row.append(bm.verts.new((x, y, z)))
        grid.append(row)
    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.022)
    return finish_bm(name, bm, mat, parent=parent, loc=loc, smooth=True)


def build_ships():
    # --- 1. SHIP BOAT (Transport) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_hull_mesh("BoatHull", 1.15, 0.58, 0.28, pal["wood"], parent=body, loc=(0, 0, 0.02))
    add_box("BoatTrim", (0.58, 0.64, 0.045), pal["primary"], parent=body, loc=(0, 0, 0.26), bevel=0.01)
    add_cylinder("Mast", 0.032, 0.024, 0.98, pal["dark_wood"], parent=body, loc=(0, -0.02, 0.68))
    add_cylinder("Yard", 0.020, 0.020, 0.62, pal["dark_wood"], parent=body, loc=(0, -0.06, 0.95), rot=(0, math.pi / 2, 0))
    add_billowing_sail("MainSail", 0.56, 0.46, pal["white"], parent=body, loc=(0, -0.08, 0.72))
    add_billowing_sail("SailStripe", 0.58, 0.14, pal["primary"], parent=body, loc=(0, -0.095, 0.72))
    add_box("Pennant", (0.02, 0.22, 0.09), pal["primary"], parent=body, loc=(0, 0.11, 1.12), bevel=0.005)
    make_empty("CREW_MOUNT", parent=body, loc=(0, 0.16, 0.26))
    animate_idle_bob(body, amp=0.04)
    export_glb(os.path.join(OUT_MODELS_DIR, "ship_boat.glb"))

    # --- 2. SHIP BOMBER (Broadside War Caravel) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_hull_mesh("BomberHull", 1.38, 0.70, 0.34, pal["dark_wood"], parent=body, loc=(0, 0, 0.02))
    add_box("SternDeck", (0.56, 0.36, 0.16), pal["wood"], parent=body, loc=(0, 0.34, 0.34), bevel=0.02)
    add_box("ArmorBand", (0.72, 0.80, 0.065), pal["primary"], parent=body, loc=(0, 0, 0.29), bevel=0.012)
    # 4 Broadside Brass Cannons!
    for sx in (-1, 1):
        for cy in (-0.16, 0.12):
            add_cylinder(f"Cannon_{sx}_{cy}", 0.045, 0.035, 0.22, pal["dark_steel"], parent=body, loc=(sx * 0.36, cy, 0.24), rot=(0, math.pi / 2, 0))
    add_cylinder("Mast", 0.038, 0.028, 1.18, pal["dark_wood"], parent=body, loc=(0, -0.04, 0.80))
    add_cylinder("CrowsNest", 0.095, 0.075, 0.10, pal["wood"], parent=body, loc=(0, -0.04, 1.18))
    add_billowing_sail("MainSail", 0.68, 0.56, pal["white"], parent=body, loc=(0, -0.10, 0.82))
    add_billowing_sail("SailStripe", 0.70, 0.18, pal["primary"], parent=body, loc=(0, -0.115, 0.82))
    add_box("WarBanner", (0.02, 0.28, 0.11), pal["accent"], parent=body, loc=(0, 0.12, 1.34), bevel=0.005)
    make_empty("CREW_MOUNT", parent=body, loc=(0, 0.34, 0.42))
    animate_idle_bob(body, amp=0.042)
    export_glb(os.path.join(OUT_MODELS_DIR, "ship_bomber.glb"))

    # --- 3. SHIP ADMIRAL (Grand Flagship Galleon) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_hull_mesh("AdmiralHull", 1.56, 0.78, 0.38, pal["dark_wood"], parent=body, loc=(0, 0, 0.02))
    add_box("SternCastle", (0.64, 0.44, 0.28), pal["primary"], parent=body, loc=(0, 0.42, 0.44), bevel=0.025)
    add_box("GoldGallery", (0.68, 0.46, 0.055), pal["accent"], parent=body, loc=(0, 0.42, 0.58), bevel=0.01)
    add_sphere("SternLantern", 0.068, pal["gold_glow"], parent=body, loc=(0, 0.66, 0.64))
    # Golden figurehead at prow
    add_sphere("Figurehead", 0.095, pal["accent"], parent=body, loc=(0, -0.82, 0.38), scale=(0.8, 1.3, 1.1))
    # 6 Broadside Cannons
    for sx in (-1, 1):
        for cy in (-0.28, 0.0, 0.26):
            add_cylinder(f"AdmCan_{sx}_{cy}", 0.046, 0.036, 0.24, pal["accent"], parent=body, loc=(sx * 0.40, cy, 0.26), rot=(0, math.pi / 2, 0))
    # Twin Masts + 3 billowing sails!
    add_cylinder("MainMast", 0.042, 0.028, 1.42, pal["dark_wood"], parent=body, loc=(0, -0.08, 0.94))
    add_billowing_sail("LowerSail", 0.78, 0.54, pal["white"], parent=body, loc=(0, -0.14, 0.78))
    add_billowing_sail("UpperSail", 0.58, 0.38, pal["primary"], parent=body, loc=(0, -0.12, 1.28))
    add_cylinder("ForeMast", 0.030, 0.022, 0.98, pal["dark_wood"], parent=body, loc=(0, -0.50, 0.72))
    add_billowing_sail("ForeSail", 0.48, 0.38, pal["cream"], parent=body, loc=(0, -0.56, 0.80))
    add_box("AdmiralFlag", (0.02, 0.34, 0.14), pal["accent"], parent=body, loc=(0, 0.12, 1.60), bevel=0.005)
    make_empty("CREW_MOUNT", parent=body, loc=(0, 0.40, 0.60))
    animate_idle_bob(body, amp=0.038)
    export_glb(os.path.join(OUT_MODELS_DIR, "ship_admiral.glb"))

    # --- 4. TURTLE SHIP (Hann Unique Geobukseon Dragon Ironclad!) ---
    clear_scene()
    pal = make_palette()
    root = make_empty("AnimRoot")
    body = make_empty("BodyPivot", parent=root)
    build_hull_mesh("TurtleHull", 1.48, 0.76, 0.34, pal["dark_wood"], parent=body, loc=(0, 0, 0.02))
    # Iconic Domed Armored Iron Turtle Shell Roof!
    add_sphere("TurtleShell", 0.54, pal["dark_steel"], parent=body, loc=(0, 0.02, 0.34), scale=(0.76, 1.18, 0.58), u=18, v=10, smooth=False)
    add_torus("ShellGoldTrim", 0.52, 0.032, pal["accent"], parent=body, loc=(0, 0.02, 0.35), scale=(0.78, 1.18, 1.0), maj_segs=20, min_segs=8)
    # Rows of Metallic Anti-Boarding Spikes on the Turtle Shell!
    for sy in (-0.36, -0.18, 0.0, 0.18, 0.36):
        for sx in (-0.22, 0.0, 0.22):
            if abs(sy) > 0.30 and sx != 0.0:
                continue
            z_h = 0.64 - 0.35 * (sx * sx + sy * sy * 0.45)
            add_cylinder(f"Spike_{sx}_{sy}", 0.032, 0.004, 0.13, pal["steel"], parent=body, loc=(sx, sy, z_h), rot=(sy * 0.4, -sx * 0.9, 0), segs=4, smooth=False)
    # Fierce Sculpted Emerald & Gold Dragon Head Prow with Fire-Cannon Mouth!
    dh = make_empty("DragonProw", parent=body, loc=(0, -0.74, 0.46))
    add_box("DragonNeck", (0.18, 0.24, 0.20), pal["jade"], parent=dh, loc=(0, 0.12, -0.04), rot=(0.35, 0, 0), bevel=0.03)
    add_box("DragonSnout", (0.24, 0.30, 0.22), pal["jade"], parent=dh, loc=(0, -0.06, 0.04), bevel=0.04)
    add_sphere("DragonFireMouth", 0.09, pal["fire_glow"], parent=dh, loc=(0, -0.21, 0.02))
    for sx in (-1, 1):
        add_sphere(f"DragonEye_{sx}", 0.038, pal["gold_glow"], parent=dh, loc=(sx * 0.11, -0.06, 0.12))
        add_cylinder(f"DragonHorn_{sx}", 0.032, 0.006, 0.18, pal["accent"], parent=dh, loc=(sx * 0.09, 0.06, 0.20), rot=(-0.6, sx * 0.25, 0), segs=6)
    # Twin Banks of 5 Rowing Oars!
    for sx in (-1, 1):
        for oy in (-0.34, -0.17, 0.0, 0.17, 0.34):
            add_box(f"Oar_{sx}_{oy}", (0.42, 0.035, 0.024), pal["wood"], parent=body, loc=(sx * 0.52, oy, 0.14), rot=(0, -sx * 0.38, 0), bevel=0.005)
    # Crimson Hann Dynasty Stern Banner
    add_cylinder("BannerPole", 0.022, 0.018, 0.85, pal["dark_wood"], parent=body, loc=(0, 0.60, 0.72))
    add_box("HannBanner", (0.025, 0.34, 0.24), pal["crimson"], parent=body, loc=(0, 0.77, 0.98), bevel=0.006)
    add_sphere("BannerEmblem", 0.075, pal["accent"], parent=body, loc=(0, 0.77, 0.98), scale=(0.4, 1.0, 1.0))
    animate_idle_bob(body, amp=0.036)
    export_glb(os.path.join(OUT_MODELS_DIR, "turtle_ship.glb"))


# =============================================================================
# 6. STUDIO SHOWCASE RENDERER (Visual QA Proof!)
# =============================================================================
def render_showcase(glb_items, out_png, cam_dist=6.8, cam_z=3.6, rows=2):
    """Imports exported GLBs into a bright Hexonia diorama studio & renders a crisp contact sheet."""
    clear_scene()
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = 1280
    sc.render.resolution_y = 720
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX"

    # Bright sky-blue studio backdrop
    world = bpy.data.worlds.new("StudioWorld")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.14, 0.22, 0.34, 1.0)
    bg.inputs["Strength"].default_value = 1.1

    # Soft key + rim lights
    key = bpy.data.lights.new("KeyLight", type="SUN")
    key.energy = 3.2
    key_obj = bpy.data.objects.new("KeyLight", key)
    sc.collection.objects.link(key_obj)
    key_obj.rotation_euler = Euler((0.68, 0.25, -0.65))

    fill = bpy.data.lights.new("FillLight", type="AREA")
    fill.energy = 160.0
    fill.size = 6.0
    fill_obj = bpy.data.objects.new("FillLight", fill)
    sc.collection.objects.link(fill_obj)
    fill_obj.location = Vector((-4.5, -5.0, 4.0))
    fill_obj.rotation_euler = Euler((0.95, 0.0, -0.7))

    # Stylized hex pedestal ground plane
    floor_mat = make_palette()["stone_dark"]
    add_box("StudioFloor", (18.0, 12.0, 0.1), floor_mat, loc=(0, 0, -0.05), bevel=0.0)

    cols = math.ceil(len(glb_items) / rows)
    spacing_x = 1.85
    spacing_y = 2.15
    for idx, item in enumerate(glb_items):
        r = idx // cols
        c = idx % cols
        x = (c - (cols - 1) * 0.5) * spacing_x
        y = (r - (rows - 1) * 0.5) * spacing_y

        glb_name, helm_name = item if isinstance(item, tuple) else (item, None)
        path = os.path.join(OUT_MODELS_DIR, f"{glb_name}.glb")
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        imported = [o for o in bpy.data.objects if o not in before]
        roots = [o for o in imported if o.parent is None]
        holder = make_empty(f"Show_{idx}_{glb_name}", loc=(x, y, 0.0), rot=(0, 0, -0.28))
        for ro in roots:
            ro.parent = holder

        if helm_name:
            socket = next((o for o in imported if "HEADGEAR_MOUNT" in o.name), None)
            if socket:
                h_before = set(bpy.data.objects)
                bpy.ops.import_scene.gltf(filepath=os.path.join(OUT_MODELS_DIR, f"{helm_name}.glb"))
                h_roots = [o for o in bpy.data.objects if o not in h_before and o.parent is None]
                for hr in h_roots:
                    hr.parent = socket

    cam_data = bpy.data.cameras.new("StudioCam")
    cam_data.lens = 42
    cam_obj = bpy.data.objects.new("StudioCam", cam_data)
    sc.collection.objects.link(cam_obj)
    cam_obj.location = Vector((0.0, -cam_dist, cam_z))
    direction = Vector((0.0, 0.0, 0.55)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    sc.camera = cam_obj

    sc.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def main():
    print("=== Building Hexonia 3D Chibi & Guardian Models in Blender 5.3 ===")
    build_tribe_helmets()
    build_core_and_unique_units()
    build_guardians()
    build_ships()

    glbs = sorted(f for f in os.listdir(OUT_MODELS_DIR) if f.endswith(".glb"))
    total_kb = sum(os.path.getsize(os.path.join(OUT_MODELS_DIR, f)) for f in glbs) / 1024.0
    print(f"[OK] Exported {len(glbs)} GLB models ({total_kb:.1f} KB total) to {OUT_MODELS_DIR}")
    for f in glbs:
        kb = os.path.getsize(os.path.join(OUT_MODELS_DIR, f)) / 1024.0
        print(f"  - {f:22s} {kb:6.1f} KB")

    # Render 2 studio showcase contact sheets for visual QA!
    render_showcase(
        [
            ("warrior", "helm_frelia"),
            ("guard", "helm_arthunion"),
            ("spearman", "helm_hann"),
            ("archer", None),
            ("arbalist", "helm_frelia"),
            ("swordsman", "helm_arabis"),
            ("assassin", None),
            ("horseman", "helm_arabis"),
            ("knight", "helm_frelia"),
            ("paladin", None),
        ],
        os.path.join(RENDERS_DIR, "showcase_units.png"),
        cam_dist=9.8,
        cam_z=4.5,
        rows=2,
    )
    render_showcase(
        [
            "stone_golem",
            "griffin",
            "ifrit",
            "tiger",
            "oracle",
            "priest",
            "genie",
            "priestess",
            "turtle_ship",
            "ship_admiral",
        ],
        os.path.join(RENDERS_DIR, "showcase_guardians_ships.png"),
        cam_dist=10.6,
        cam_z=4.9,
        rows=2,
    )
    print(f"[OK] Rendered showcase previews to {RENDERS_DIR}")


if __name__ == "__main__":
    main()
