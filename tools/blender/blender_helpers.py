"""
Shared Blender 5.3 bmesh sculpting, PBR material, UV face projection,
animation, and studio rendering helpers for HEXONIA: Reborn 3D models.

Coordinate convention:
  Blender +X = Right, -Y = Forward (-> glTF/Three.js +Z), +Z = Up (-> glTF/Three.js +Y).
"""
import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
TEX_DIR = os.path.join(SCRIPT_DIR, "textures")


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_to_rgba(hex_str, alpha=1.0):
    s = hex_str.lstrip("#")
    r = int(s[0:2], 16) / 255.0
    g = int(s[2:4], 16) / 255.0
    b = int(s[4:6], 16) / 255.0
    # sRGB -> linear
    def to_lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (to_lin(r), to_lin(g), to_lin(b), alpha)


def make_mat(name, color_hex, rough=0.45, metal=0.05, emissive_hex=None, emissive_str=0.0):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = hex_to_rgba(color_hex)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emissive_hex and "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = hex_to_rgba(emissive_hex)
        bsdf.inputs["Emission Strength"].default_value = emissive_str
    return mat


def make_face_mat(name, tex_filename, rough=0.48):
    if name in bpy.data.materials:
        return bpy.data.materials[name]
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = 0.02

    tex_path = os.path.join(TEX_DIR, tex_filename)
    img = bpy.data.images.load(tex_path, check_existing=True)
    img.pack()
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.image = img
    tex_node.extension = "EXTEND"
    nt.links.new(tex_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def make_palette():
    return {
        "primary": make_mat("TribePrimary", "#2d7ff9", rough=0.42, metal=0.10),
        "secondary": make_mat("TribeSecondary", "#1e4e9b", rough=0.52, metal=0.05),
        "accent": make_mat("TribeAccent", "#f5c842", rough=0.26, metal=0.72),
        "skin": make_mat("TribeSkin", "#fbd7b7", rough=0.55, metal=0.02),
        "steel": make_mat("MatSteel", "#d8e2ee", rough=0.25, metal=0.78),
        "dark_steel": make_mat("MatDarkSteel", "#475569", rough=0.35, metal=0.68),
        "wood": make_mat("MatWood", "#8b5a2b", rough=0.68, metal=0.02),
        "dark_wood": make_mat("MatDarkWood", "#5c3a1e", rough=0.72, metal=0.02),
        "leather": make_mat("MatLeather", "#4a2e1d", rough=0.68, metal=0.04),
        "white": make_mat("MatWhite", "#f8fafc", rough=0.45, metal=0.04),
        "cream": make_mat("MatCream", "#fef3c7", rough=0.58, metal=0.02),
        "obsidian": make_mat("MatObsidian", "#1e293b", rough=0.42, metal=0.25),
        "crimson": make_mat("MatCrimson", "#dc2626", rough=0.38, metal=0.12),
        "jade": make_mat("MatJade", "#10b981", rough=0.30, metal=0.15, emissive_hex="#10b981", emissive_str=0.45),
        "cyan_glow": make_mat("MatCyanGlow", "#38bdf8", rough=0.22, metal=0.1, emissive_hex="#0ea5e9", emissive_str=1.6),
        "fire_glow": make_mat("MatFireGlow", "#ff6b1a", rough=0.25, metal=0.05, emissive_hex="#f97316", emissive_str=2.0),
        "gold_glow": make_mat("MatGoldGlow", "#fde047", rough=0.22, metal=0.2, emissive_hex="#facc15", emissive_str=1.5),
        "emerald_glow": make_mat("MatEmeraldGlow", "#34d399", rough=0.22, metal=0.1, emissive_hex="#10b981", emissive_str=1.6),
        "ruby_glow": make_mat("MatRubyGlow", "#f43f5e", rough=0.20, metal=0.15, emissive_hex="#e11d48", emissive_str=1.1),
        "stone": make_mat("MatStone", "#64748b", rough=0.84, metal=0.05),
        "stone_dark": make_mat("MatStoneDark", "#475569", rough=0.88, metal=0.06),
        "moss": make_mat("MatMoss", "#4d7c3f", rough=0.80, metal=0.0),
        "fur_gold": make_mat("MatFurGold", "#f59e0b", rough=0.62, metal=0.0),
        "fur_lion": make_mat("MatFurLion", "#d99b43", rough=0.60, metal=0.0),
        "stripe": make_mat("MatStripe", "#171c26", rough=0.72, metal=0.0),
        "horse_brown": make_mat("MatHorseBrown", "#8f4e27", rough=0.58, metal=0.02),
        "horse_gray": make_mat("MatHorseGray", "#dce4ee", rough=0.52, metal=0.04),
        "mane": make_mat("MatMane", "#3b2314", rough=0.72, metal=0.0),
        "face_hero": make_face_mat("FaceHero", "face_hero.png"),
        "face_arabis": make_face_mat("FaceArabis", "face_arabis.png"),
        "face_katumba": make_face_mat("FaceKatumba", "face_katumba.png"),
        "face_ragnar": make_face_mat("FaceRagnar", "face_ragnar.png"),
        "face_noble": make_face_mat("FaceNoble", "face_noble.png"),
        "face_assassin": make_face_mat("FaceAssassin", "face_assassin.png"),
        "face_mystic": make_face_mat("FaceMystic", "face_mystic.png"),
        "face_priestess": make_face_mat("FacePriestess", "face_priestess.png"),
        "face_genie": make_face_mat("FaceGenie", "face_genie.png"),
    }


def make_empty(name, parent=None, loc=(0, 0, 0), rot=(0, 0, 0)):
    obj = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot)
    if parent is not None:
        obj.parent = parent
    return obj


def set_smooth(mesh, smooth=True):
    mesh.polygons.foreach_set("use_smooth", [smooth] * len(mesh.polygons))
    mesh.update()


def finish_bm(name, bm, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True, bevel=0.0, subsurf=0):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot)
    obj.scale = Vector(scale)
    if mat is not None:
        obj.data.materials.append(mat)
    if parent is not None:
        obj.parent = parent

    if bevel > 0.0:
        mod = obj.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(32)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf

    if bevel > 0.0 or subsurf > 0:
        deps = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(deps)
        new_mesh = bpy.data.meshes.new_from_object(eval_obj)
        old_mesh = obj.data
        obj.modifiers.clear()
        obj.data = new_mesh
        bpy.data.meshes.remove(old_mesh)

    set_smooth(obj.data, smooth)
    return obj


def add_lathe(name, profile_rz, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), segs=18, smooth=True, cap_bottom=True, cap_top=True, scale=(1, 1, 1)):
    """Revolves a list of (radius, z) profile points around Z axis to sculpt organic helmets, tunics, vases, hats."""
    bm = bmesh.new()
    rings = []
    for r, z in profile_rz:
        if r <= 1e-4:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            rings.append(ring)

    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r0) == 1 and len(r1) > 1:
            for i in range(segs):
                bm.faces.new((r0[0], r1[(i + 1) % segs], r1[i]))
        elif len(r0) > 1 and len(r1) == 1:
            for i in range(segs):
                bm.faces.new((r0[i], r0[(i + 1) % segs], r1[0]))
        elif len(r0) > 1 and len(r1) > 1:
            for i in range(segs):
                ni = (i + 1) % segs
                bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    if cap_bottom and len(rings[0]) > 2:
        bm.faces.new(list(reversed(rings[0])))
    if cap_top and len(rings[-1]) > 2:
        bm.faces.new(rings[-1])

    return finish_bm(name, bm, mat, parent=parent, loc=loc, rot=rot, scale=scale, smooth=smooth)


def add_box(name, size, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), bevel=0.015, smooth=False, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    sx, sy, sz = size
    for v in bm.verts:
        v.co.x *= sx
        v.co.y *= sy
        v.co.z *= sz
    return finish_bm(name, bm, mat, parent=parent, loc=loc, rot=rot, scale=scale, smooth=smooth, bevel=bevel)


def add_sphere(name, radius, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), u=16, v=12, smooth=True):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=v, radius=radius)
    return finish_bm(name, bm, mat, parent=parent, loc=loc, rot=rot, scale=scale, smooth=smooth)


def add_cylinder(name, r1, r2, height, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), segs=14, smooth=True, scale=(1, 1, 1)):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=height)
    return finish_bm(name, bm, mat, parent=parent, loc=loc, rot=rot, scale=scale, smooth=smooth)


def add_capsule(name, radius, height, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), segs=12, smooth=True):
    """Smooth rounded capsule along Z axis (total height = height + 2*radius)."""
    half = height * 0.5
    profile = []
    for i in range(5):
        a = -math.pi * 0.5 + (math.pi * 0.5) * (i / 4.0)
        profile.append((max(0.0, radius * math.cos(a)), -half + radius * math.sin(a)))
    for i in range(5):
        a = (math.pi * 0.5) * (i / 4.0)
        profile.append((max(0.0, radius * math.cos(a)), half + radius * math.sin(a)))
    return add_lathe(name, profile, mat, parent=parent, loc=loc, rot=rot, segs=segs, smooth=smooth, cap_bottom=False, cap_top=False)


def add_torus(name, major_r, minor_r, mat, parent=None, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), maj_segs=20, min_segs=10, arc=2 * math.pi, smooth=True):
    bm = bmesh.new()
    rings = []
    closed = arc >= 2 * math.pi - 1e-4
    steps = maj_segs if closed else maj_segs + 1
    for i in range(steps):
        theta = (arc * i) / maj_segs
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(min_segs):
            phi = 2 * math.pi * j / min_segs
            r = major_r + minor_r * math.cos(phi)
            z = minor_r * math.sin(phi)
            ring.append(bm.verts.new((r * ct, r * st, z)))
        rings.append(ring)
    limit = maj_segs if closed else maj_segs
    for i in range(limit):
        r0 = rings[i]
        r1 = rings[(i + 1) % len(rings)]
        for j in range(min_segs):
            nj = (j + 1) % min_segs
            bm.faces.new((r0[j], r1[j], r1[nj], r0[nj]))
    if not closed:
        bm.faces.new(list(reversed(rings[0])))
        bm.faces.new(rings[-1])
    return finish_bm(name, bm, mat, parent=parent, loc=loc, rot=rot, scale=scale, smooth=smooth)


def add_chibi_head(name, face_mat, skin_mat, parent, loc=(0, 0, 0.72), radius=0.225):
    """
    Sculpts an authentic Hexonia-style chunky rounded chibi head:
    - Slightly fuller lower cheeks, tapered crown, smooth chin
    - Planar-front UV projection from -Y so the painted cartoon face sits razor-sharp
      on the front hemisphere while the back maps cleanly to uniform skin corner (0.02, 0.98).
    - Adds two cute sculpted side ears.
    """
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=22, v_segments=16, radius=radius)
    for v in bm.verts:
        x, y, z = v.co.x, v.co.y, v.co.z
        # Chubby Hexonia cheek shaping: slightly wider below equator, softer chin, compact depth
        cheek_boost = 1.0 + 0.08 * math.exp(-((z + radius * 0.25) / (radius * 0.45)) ** 2)
        v.co.x = x * 1.04 * cheek_boost
        v.co.y = y * 0.96
        v.co.z = z * 0.95
        if z < -radius * 0.45:
            # Gentle rounded chin tuck
            v.co.z *= 0.94

    uv_layer = bm.loops.layers.uv.new("UVMap")
    # Planar projection onto front (-Y) hemisphere; back faces sample uniform skin corner
    span = radius * 1.24
    for f in bm.faces:
        center = f.calc_center_median()
        is_front = center.y < -0.015
        for loop in f.loops:
            if is_front:
                co = loop.vert.co
                u = 0.5 + (co.x / (2.0 * span))
                v_coord = 0.5 + (co.z / (2.0 * span))
                u = max(0.06, min(0.94, u))
                v_coord = max(0.06, min(0.94, v_coord))
                loop[uv_layer].uv = (u, v_coord)
            else:
                # Top-left pure base skin corner of the PNG (v=0.98 in Blender UV is top!)
                loop[uv_layer].uv = (0.02, 0.98)

    head_mesh = finish_bm(name, bm, face_mat, parent=parent, loc=loc, smooth=True)

    # Cute sculpted chibi ears poking softly under headgear
    for sx in (-1, 1):
        ear = add_sphere(
            f"{name}_Ear_{'L' if sx < 0 else 'R'}",
            0.048,
            skin_mat,
            parent=head_mesh,
            loc=(sx * radius * 0.98, 0.01, -0.025),
            scale=(0.55, 0.85, 1.05),
            u=10,
            v=8,
        )
    return head_mesh


def add_sculpted_cape(name, mat, parent, loc=(0, 0.14, 0.47), width_top=0.22, width_bot=0.38, length=0.38):
    """Creates a pleated, gracefully curved cloth cape hanging behind the chibi figure (+Y is back)."""
    bm = bmesh.new()
    cols, rows = 9, 6
    grid = []
    for r in range(rows):
        t = r / (rows - 1)
        w = width_top + (width_bot - width_top) * (t ** 0.9)
        z = -t * length
        y_base = 0.04 * t + 0.07 * (t ** 1.6)
        row_verts = []
        for c in range(cols):
            s = (c / (cols - 1)) * 2.0 - 1.0  # -1..1
            x = s * w * 0.5
            curve_y = -0.06 * (s * s) * (1.0 - 0.35 * t)
            pleat = 0.016 * math.sin(s * math.pi * 2.5) * t
            row_verts.append(bm.verts.new((x, y_base + curve_y + pleat, z)))
        grid.append(row_verts)

    for r in range(rows - 1):
        for c in range(cols - 1):
            bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))

    # Solidify cleanly in bmesh for watertight double-sided thickness
    res = bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.022)
    return finish_bm(name, bm, mat, parent=parent, loc=loc, smooth=True)


def add_kite_shield(name, body_mat, rim_mat, boss_mat, parent, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, tower=False):
    """Sculpts a crisp beveled medieval kite or curved Roman tower shield facing -Y."""
    g = make_empty(name, parent=parent, loc=loc, rot=rot)
    g.scale = Vector((scale, scale, scale))
    if tower:
        # Curved rectangular Roman tower shield
        bm = bmesh.new()
        cols, rows = 9, 5
        w, h, rad = 0.36, 0.48, 0.32
        grid = []
        for r in range(rows):
            z = ((r / (rows - 1)) - 0.5) * h
            row = []
            for c in range(cols):
                a = ((c / (cols - 1)) - 0.5) * 1.15
                x = math.sin(a) * rad
                y = -(math.cos(a) * rad - rad * 0.78)
                row.append(bm.verts.new((x, y, z)))
            grid.append(row)
        for r in range(rows - 1):
            for c in range(cols - 1):
                bm.faces.new((grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]))
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.032)
        finish_bm(name + "_Plate", bm, body_mat, parent=g, smooth=True)
        # Raised gold cross emblem + central boss
        add_box(name + "_BarV", (0.045, 0.035, 0.42), rim_mat, parent=g, loc=(0, -0.085, 0), bevel=0.008)
        add_box(name + "_BarH", (0.30, 0.035, 0.045), rim_mat, parent=g, loc=(0, -0.075, 0.04), bevel=0.008)
        add_sphere(name + "_Boss", 0.075, boss_mat, parent=g, loc=(0, -0.10, 0.03), scale=(1.0, 0.55, 1.0))
    else:
        # Sculpted faceted heater/kite shield
        pts = [
            (-0.17, 0.19),
            (0.17, 0.19),
            (0.18, 0.04),
            (0.13, -0.10),
            (0.0, -0.23),
            (-0.13, -0.10),
            (-0.18, 0.04),
        ]
        bm = bmesh.new()
        front = [bm.verts.new((x, -0.025, z)) for x, z in pts]
        back = [bm.verts.new((x * 0.96, 0.025, z * 0.96)) for x, z in pts]
        c_front = bm.verts.new((0.0, -0.052, 0.0))
        n = len(pts)
        for i in range(n):
            ni = (i + 1) % n
            bm.faces.new((c_front, front[ni], front[i]))
            bm.faces.new((front[i], front[ni], back[ni], back[i]))
        bm.faces.new(back)
        finish_bm(name + "_Body", bm, body_mat, parent=g, smooth=False, bevel=0.012)
        add_sphere(name + "_Boss", 0.058, boss_mat, parent=g, loc=(0, -0.06, 0.02), scale=(1.0, 0.55, 1.0))
        add_box(name + "_TrimV", (0.03, 0.025, 0.34), rim_mat, parent=g, loc=(0, -0.048, -0.01), bevel=0.005)
    return g


def add_sculpted_sword(name, blade_mat, hilt_mat, grip_mat, parent, loc=(0, 0, 0), rot=(0, 0, 0), scale=1.0, curved=False):
    g = make_empty(name, parent=parent, loc=loc, rot=rot)
    g.scale = Vector((scale, scale, scale))
    add_cylinder(name + "_Grip", 0.022, 0.024, 0.14, grip_mat, parent=g, loc=(0, 0, 0.05))
    add_sphere(name + "_Pommel", 0.036, hilt_mat, parent=g, loc=(0, 0, -0.025))
    add_box(name + "_Guard", (0.17, 0.042, 0.034), hilt_mat, parent=g, loc=(0, 0, 0.125), bevel=0.009)
    # Diamond cross-section sculpted blade!
    bm = bmesh.new()
    segs = 6
    rings = []
    for i in range(segs + 1):
        t = i / segs
        z = 0.14 + t * 0.44
        w = (0.048 if not curved else 0.052) * (1.0 - 0.18 * t) if i < segs else 0.0
        th = 0.018 * (1.0 - 0.35 * t) if i < segs else 0.0
        y_off = -0.095 * (t ** 2) if curved else 0.0
        if i == segs:
            rings.append([bm.verts.new((0.0, y_off, z + 0.06))])
        else:
            rings.append([
                bm.verts.new((-w, y_off, z)),
                bm.verts.new((0.0, y_off - th, z)),
                bm.verts.new((w, y_off, z)),
                bm.verts.new((0.0, y_off + th, z)),
            ])
    for i in range(segs):
        r0, r1 = rings[i], rings[i + 1]
        if len(r1) == 1:
            for j in range(4):
                bm.faces.new((r0[j], r0[(j + 1) % 4], r1[0]))
        else:
            for j in range(4):
                nj = (j + 1) % 4
                bm.faces.new((r0[j], r0[nj], r1[nj], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    finish_bm(name + "_Blade", bm, blade_mat, parent=g, smooth=False)
    return g


def animate_idle_bob(obj, amp=0.03, period=60, phase=0.0, sway_arm=None, wing_l=None, wing_r=None, orbit=None):
    """Bakes a smooth 60-frame looping Idle animation clip directly into the glTF export."""
    sc = bpy.context.scene
    sc.frame_start = 0
    sc.frame_end = period
    sc.render.fps = 30

    steps = 12
    base_z = obj.location.z
    arm_base_x = sway_arm.rotation_euler.x if sway_arm else 0.0
    for k in range(steps + 1):
        frame = int(round(k * period / steps))
        t = (2.0 * math.pi * k) / steps + phase
        obj.location.z = base_z + math.sin(t) * amp
        obj.keyframe_insert(data_path="location", index=2, frame=frame)
        if sway_arm is not None:
            sway_arm.rotation_euler.x = arm_base_x + math.sin(t) * 0.14
            sway_arm.keyframe_insert(data_path="rotation_euler", index=0, frame=frame)
        if wing_l is not None and wing_r is not None:
            flap = math.sin(t * 2.0) * 0.32
            wing_l.rotation_euler.y = -0.18 + flap
            wing_r.rotation_euler.y = 0.18 - flap
            wing_l.keyframe_insert(data_path="rotation_euler", index=1, frame=frame)
            wing_r.keyframe_insert(data_path="rotation_euler", index=1, frame=frame)
        if orbit is not None:
            orbit.rotation_euler.z = (2.0 * math.pi * k) / steps
            orbit.keyframe_insert(data_path="rotation_euler", index=2, frame=frame)


def export_glb(filepath):
    os.makedirs(os.path.dirname(filepath), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_materials="EXPORT",
        export_animations=True,
        export_optimize_animation_size=True,
    )
