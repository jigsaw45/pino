"""Build the Neon Rain model kit with Blender (bpy, headless).

  blender.exe --background --factory-startup --python scripts/blender/build_neon_kit.py -- \
      --tex <facade/sign textures dir> --out assets/world/neon

Models are authored Z-up in Blender with the front facing -Y (glTF +Z after
export, matching rotY=0 in world.json). Every object is applied to world space
so the exported origin is the base centre of the prop. Textures are embedded
into the GLB as JPEG by the glTF exporter.
"""
import argparse
import math
import os
import random
import sys

import bpy

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--tex", default=r"C:\Users\miloh\AppData\Local\Temp\opencode\neon-tex")
ap.add_argument("--tile", default=os.path.join(ROOT, "assets", "world", "textures", "neon"))
ap.add_argument("--out", default=os.path.join(ROOT, "assets", "world", "neon"))
ap.add_argument("--only", default="")
args = ap.parse_args(argv)
TEX, TILE, OUT = args.tex, args.tile, args.out
ONLY = [s for s in args.only.split(",") if s]
os.makedirs(OUT, exist_ok=True)
if ONLY:
    print("ONLY", ONLY)


def wanted(name):
    return not ONLY or name in ONLY


def hexc(h):
    return (((h >> 16) & 255) / 255.0, ((h >> 8) & 255) / 255.0, (h & 255) / 255.0, 1.0)


MATS = {}
IMAGES = {}


def load_image(path, non_color=False):
    key = (path, non_color)
    if key not in IMAGES:
        img = bpy.data.images.load(path)
        if non_color:
            img.colorspace_settings.name = "Non-Color"
        IMAGES[key] = img
    return IMAGES[key]


def mat_solid(name, color, rough=0.8, metal=0.0, emit=None, emit_strength=0.0):
    key = "s:" + name
    if key in MATS:
        return MATS[key]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = hexc(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit is not None:
        b.inputs["Emission Color"].default_value = hexc(emit)
        b.inputs["Emission Strength"].default_value = emit_strength
    MATS[key] = mat
    return mat


def mat_tex(name, base, emit=None, emit_strength=2.4, rough=0.85, metal=0.0, normal=None, tint=None):
    key = "t:" + name
    if key in MATS:
        return MATS[key]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if base:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = load_image(base)
        nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    elif tint is not None:
        b.inputs["Base Color"].default_value = hexc(tint)
    if normal:
        ntex = nt.nodes.new("ShaderNodeTexImage")
        ntex.image = load_image(normal, True)
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nm.inputs["Strength"].default_value = 1.0
        nt.links.new(ntex.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], b.inputs["Normal"])
    if emit:
        etex = nt.nodes.new("ShaderNodeTexImage")
        etex.image = load_image(emit)
        nt.links.new(etex.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = emit_strength
    MATS[key] = mat
    return mat


def mat_emit(name, tex_path, strength=2.8, base=False):
    key = "e:" + name
    if key in MATS:
        return MATS[key]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes.get("Principled BSDF")
    b.inputs["Roughness"].default_value = 0.45
    img = load_image(tex_path)
    et = nt.nodes.new("ShaderNodeTexImage")
    et.image = img
    nt.links.new(et.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = strength
    if base:
        bt = nt.nodes.new("ShaderNodeTexImage")
        bt.image = img
        nt.links.new(bt.outputs["Color"], b.inputs["Base Color"])
    else:
        b.inputs["Base Color"].default_value = (0.02, 0.02, 0.03, 1)
    MATS[key] = mat
    return mat


def tile_mat(kind):
    files = {
        "brick": ("brick-base.png", "brick-normal.png", 0.9, 0.0),
        "concrete": ("concrete-base.png", "concrete-normal.png", 0.92, 0.0),
        "metal": ("metal-base.png", "metal-normal.png", 0.5, 0.55),
    }[kind]
    return mat_tex("tile-" + kind, os.path.join(TILE, files[0]), rough=files[2], metal=files[3], normal=os.path.join(TILE, files[1]))


def scale_uv(obj, period):
    if period == 1:
        return
    uv = obj.data.uv_layers.active
    if not uv:
        return
    for d in uv.data:
        d.uv = (d.uv[0] * period, d.uv[1] * period)


def add_box(name, w, d, h, loc, material, bevel=0.03, rot=(0, 0, 0), uv_period=1):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, d, h)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bevel > 0:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = bevel
        m.segments = 2
        m.limit_method = "ANGLE"
        m.angle_limit = math.radians(45)
    o.data.materials.append(material)
    scale_uv(o, uv_period)
    return o


def add_cyl(name, r, h, loc, material, rot=(0, 0, 0), verts=12, bevel=0.0, r2=None):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=h, location=loc, rotation=rot)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=h, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if bevel > 0:
        m = o.modifiers.new("bevel", "BEVEL")
        m.width = bevel
        m.segments = 2
        m.limit_method = "ANGLE"
        m.angle_limit = math.radians(45)
    o.data.materials.append(material)
    return o


def add_sphere(name, r, loc, material, seg=12, rings=8):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=rings, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.append(material)
    return o


def add_plane(name, w, h, loc, material, rot=(math.pi / 2, 0, 0), rot_z=0.0):
    # Build/rotate the quad around its own centre first, then move it to loc.
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, 0), rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = (w, h, 1)
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if rot_z:
        o.rotation_euler = (0, 0, rot_z)
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.location = loc
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.append(material)
    return o


def add_torus(name, major, minor, loc, material, rot=(0, 0, 0), seg=24, ring=8):
    bpy.ops.mesh.primitive_torus_add(major_radius=major, minor_radius=minor, major_segments=seg, minor_segments=ring, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.append(material)
    return o


def export_glb(name, objs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # Apply bevel modifiers on every part before joining (join keeps only the
    # active object's modifier stack).
    if len(objs) > 1:
        bpy.ops.object.convert(target="MESH")
        bpy.ops.object.join()
    merged = bpy.context.active_object
    merged.name = name
    bpy.ops.object.select_all(action="DESELECT")
    merged.select_set(True)
    bpy.context.view_layer.objects.active = merged
    path = os.path.join(OUT, name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=True,
        export_apply=True,
        export_yup=True,
        export_image_format="JPEG",
        export_image_quality=84,
        export_materials="EXPORT",
    )
    tris = sum(len(p.vertices) - 2 for p in merged.data.polygons)
    print(f"EXPORTED {name}.glb  tris~{tris}  bytes={os.path.getsize(path)}")
    bpy.data.objects.remove(merged, do_unlink=True)


def clean():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for m in list(bpy.data.meshes):
        if m.users == 0:
            bpy.data.meshes.remove(m)


# shared solid materials
M_DARK = lambda: mat_solid("m-dark", 0x12161f, rough=0.7, metal=0.4)
M_TRIM = lambda: mat_solid("m-trim", 0x2a3140, rough=0.65, metal=0.3)
M_METAL = lambda: mat_solid("m-metal", 0x5a6578, rough=0.45, metal=0.7)
M_PIPE = lambda: mat_solid("m-pipe", 0x3a4252, rough=0.55, metal=0.5)
M_CYAN = lambda: mat_solid("m-cyan", 0x59e6ff, rough=0.35, emit=0x38d8ff, emit_strength=3.0)
M_MAGENTA = lambda: mat_solid("m-magenta", 0xff5fd6, rough=0.35, emit=0xff2fbf, emit_strength=3.0)
M_WARM = lambda: mat_solid("m-warm", 0xffcf8a, rough=0.4, emit=0xffb347, emit_strength=2.8)
M_RED = lambda: mat_solid("m-red", 0xff4a55, rough=0.4, emit=0xff2030, emit_strength=3.0)
M_WOOD = lambda: mat_solid("m-wood", 0x6e4e32, rough=0.85)
M_LEAF = lambda: mat_solid("m-leaf", 0x1d5a4c, rough=0.85, emit=0x0a3a30, emit_strength=0.4)
M_SOIL = lambda: mat_solid("m-soil", 0x2a221c, rough=1.0)
M_BLUE = lambda: mat_solid("m-blue", 0x2f6f9a, rough=0.55, metal=0.3)
M_WHITE = lambda: mat_solid("m-white", 0xd8e0ea, rough=0.6)
M_YELLOW = lambda: mat_solid("m-yellow", 0xffc93d, rough=0.5, metal=0.2)


def sign_obj(name, tex_file, w, h, loc, rot_z=0.0, strength=2.8, frame=True):
    """Front-facing sign panel at loc (x, y, z). Faces -Y before rot_z."""
    objs = []
    mat = mat_emit("emit:" + tex_file, os.path.join(TEX, tex_file), strength, base=True)
    if frame:
        objs.append(add_box(name + "-frame", w + 0.14, 0.12, h + 0.14, loc, M_DARK(), bevel=0.03, rot=(0, 0, rot_z)))
    # plane facing -Y, pushed 0.07 along its rotated normal
    dx = math.sin(rot_z) * 0.07
    dy = -math.cos(rot_z) * 0.07
    plane_loc = (loc[0] + dx, loc[1] + dy, loc[2])
    objs.append(add_plane(name + "-face", w, h, plane_loc, mat, rot_z=rot_z))
    return objs


def roof_kit(objs, w, d, h, rng, tank=True, antenna=True, ac=2, dish=False, beacons=True):
    if tank:
        tx, ty = w * 0.26, d * 0.1
        objs.append(add_cyl("tank", 0.62, 1.25, (tx, ty, h + 0.95), M_METAL(), verts=14, bevel=0.03))
        for lx, ly in ((tx - 0.42, ty - 0.42), (tx + 0.42, ty - 0.42), (tx - 0.42, ty + 0.42), (tx + 0.42, ty + 0.42)):
            objs.append(add_box("tank-leg", 0.08, 0.08, 0.42, (lx, ly, h + 0.33), M_TRIM(), bevel=0))
    if antenna:
        ax, ay = -w * 0.3, d * 0.18
        objs.append(add_cyl("antenna", 0.035, 2.8, (ax, ay, h + 1.6), M_PIPE(), verts=8))
        objs.append(add_box("antenna-bar", 0.8, 0.03, 0.03, (ax, ay, h + 2.4), M_PIPE(), bevel=0))
        if beacons:
            objs.append(add_sphere("beacon", 0.09, (ax, ay, h + 3.05), M_RED(), seg=8, rings=6))
    for i in range(ac):
        ax = rng.uniform(-w * 0.36, -w * 0.05)
        ay = rng.uniform(-d * 0.25, d * 0.25)
        objs.append(add_box("roof-ac", 0.95, 0.7, 0.55, (ax, ay, h + 0.5), M_METAL(), bevel=0.04))
        objs.append(add_box("roof-ac-grill", 0.72, 0.04, 0.36, (ax, ay - 0.37, h + 0.5), M_DARK(), bevel=0))
    if dish:
        objs.append(add_cyl("dish", 0.55, 0.18, (w * 0.05, d * 0.3, h + 1.0), M_WHITE(), rot=(math.radians(65), 0, 0.4), verts=16))
        objs.append(add_cyl("dish-pole", 0.05, 0.9, (w * 0.05, d * 0.3, h + 0.45), M_PIPE(), verts=8))


def front_dressing(objs, w, d, h, rng, ac=2, pipes=True, ground_h=3.0):
    # AC boxes and pipes on the facade, slightly in front of the texture plane
    for _ in range(ac):
        x = rng.uniform(-w * 0.38, w * 0.38)
        z = rng.uniform(ground_h + 1.2, max(ground_h + 1.4, h - 1.0))
        objs.append(add_box("ac-unit", 0.72, 0.42, 0.48, (x, -d / 2 - 0.24, z), M_METAL(), bevel=0.04))
        objs.append(add_box("ac-grill", 0.56, 0.04, 0.3, (x, -d / 2 - 0.47, z), M_DARK(), bevel=0))
    if pipes:
        for px in (-w / 2 + 0.32, w / 2 - 0.32):
            objs.append(add_cyl("pipe", 0.075, h + 0.1, (px, -d / 2 - 0.12, (h + 0.1) / 2), M_PIPE(), verts=8))
            objs.append(add_box("pipe-clamp", 0.22, 0.08, 0.08, (px, -d / 2 - 0.1, h * 0.55), M_DARK(), bevel=0))


def awning(objs, w, d, z, color, width=None, depth=1.35, tilt=0.24):
    width = width or w * 0.55
    mat = mat_solid("awn-%d" % color, color, rough=0.8)
    objs.append(add_box("awning", width, depth, 0.07, (0, -d / 2 - depth * 0.42, z), mat, bevel=0.02, rot=(tilt, 0, 0)))
    objs.append(add_box("awning-lip", width, 0.07, 0.24, (0, -d / 2 - depth * 0.86, z - depth * math.sin(tilt) - 0.06), mat, bevel=0.01))
    for sx in (-width * 0.42, width * 0.42):
        objs.append(add_cyl("awn-rod", 0.025, 0.9, (sx, -d / 2 - depth * 0.5, z - 0.28), M_PIPE(), rot=(0.9, 0, 0), verts=6))


def balconies(objs, w, d, h, rng, count=3, ground_h=3.4):
    zs = [ground_h + 1.6 + i * ((h - ground_h - 1.9) / max(1, count)) for i in range(count)] if count else []
    for z in zs:
        for _ in range(2):
            x = rng.choice((-1, 1)) * rng.uniform(w * 0.18, w * 0.34)
            objs.append(add_box("balcony", 1.7, 0.75, 0.08, (x, -d / 2 - 0.42, z), M_TRIM(), bevel=0.02))
            for rx in (-0.78, 0.78):
                objs.append(add_box("balcony-post", 0.05, 0.05, 0.55, (x + rx, -d / 2 - 0.76, z + 0.3), M_PIPE(), bevel=0))
            objs.append(add_box("balcony-rail", 1.65, 0.05, 0.05, (x, -d / 2 - 0.78, z + 0.58), M_PIPE(), bevel=0))
            if rng.random() < 0.5:
                objs.append(add_box("balcony-ac", 0.5, 0.32, 0.34, (x + rng.uniform(-0.4, 0.4), -d / 2 - 0.34, z + 0.25), M_METAL(), bevel=0.02))


def billboard(objs, tex_file, bw, bh, x, z, y=0.0, posts=2):
    mat = mat_emit("emit:" + tex_file, os.path.join(TEX, tex_file), 3.0, base=True)
    objs.append(add_box("bb-frame", bw + 0.25, 0.22, bh + 0.25, (x, y, z), M_DARK(), bevel=0.05))
    objs.append(add_plane("bb-face", bw, bh, (x, y - 0.13, z), mat))
    for px in (-bw * 0.3, bw * 0.3):
        objs.append(add_box("bb-post", 0.16, 0.16, z - bh / 2 + 0.4, (x + px, y + 0.1, (z - bh / 2) / 2), M_PIPE(), bevel=0.02))


def building(name, w, d, h, wall="brick", extras=None):
    if not wanted(name):
        return
    extras = extras or {}
    rng = random.Random(extras.get("seed", sum(ord(c) for c in name)))
    objs = []
    tile_period = max(1, round(h / {"brick": 1.6, "concrete": 3.0, "metal": 2.4}.get(wall, 3.0)))
    objs.append(add_box("body", w, d, h, (0, 0, h / 2), tile_mat(wall), bevel=0.06, uv_period=tile_period))
    fmat = mat_tex(
        name + "-facade",
        os.path.join(TEX, name + "-base.jpg"),
        emit=os.path.join(TEX, name + "-emit.jpg"),
        emit_strength=1.75,
        rough=0.82,
    )
    objs.append(add_plane("facade", w * 0.995, h * 0.995, (0, -d / 2 - 0.03, h / 2), fmat))
    # Side and back facades reuse the same base+emissive material so blocks
    # never read as blank concrete monoliths from the plaza or the rail deck.
    objs.append(add_plane("facade-l", d * 0.995, h * 0.985, (-w / 2 - 0.03, 0, h / 2), fmat, rot_z=-math.pi / 2))
    objs.append(add_plane("facade-r", d * 0.995, h * 0.985, (w / 2 + 0.03, 0, h / 2), fmat, rot_z=math.pi / 2))
    objs.append(add_plane("facade-b", w * 0.995, h * 0.985, (0, d / 2 + 0.03, h / 2), fmat, rot_z=math.pi))
    objs.append(add_box("roof-cap", w + 0.3, d + 0.3, 0.28, (0, 0, h + 0.1), M_TRIM(), bevel=0.05))
    gh = extras.get("ground_h", h * 0.3)
    roof_kit(
        objs, w, d, h + 0.24, rng,
        tank=extras.get("tank", True), antenna=extras.get("antenna", True),
        ac=extras.get("roof_ac", 2), dish=extras.get("dish", False),
    )
    front_dressing(objs, w, d, h, rng, ac=extras.get("front_ac", 2), pipes=extras.get("pipes", True), ground_h=gh)
    if extras.get("awning"):
        ac_col, a_frac = extras["awning"]
        awning(objs, w, d, gh + 0.55, ac_col, width=w * a_frac)
    for z, sgn in enumerate(extras.get("signs", [])):
        tex, sx, sz, sw, sh = sgn
        ty = -d / 2 - 0.2
        if abs(sx) <= w / 2 - sw / 2 + 0.01:
            objs.extend(sign_obj("sign%d" % z, tex, sw, sh, (sx, ty, sz)))
        else:
            # blade sign sticking out of the side, readable from both sides
            side = 1 if sx > 0 else -1
            bx = side * (w / 2 + sw / 2 + 0.05)
            objs.extend(sign_obj("sign%d" % z, tex, sw, sh, (bx, -d / 2 + 0.2, sz), rot_z=math.pi / 2))
    if extras.get("billboard"):
        tex, bw, bh, bx, bz = extras["billboard"]
        billboard(objs, tex, bw, bh, bx, bz + h, y=-d * 0.12)
    if extras.get("balconies"):
        balconies(objs, w, d, h + 0.24, rng, count=extras["balconies"], ground_h=gh)
    export_glb(name, objs)
    clean()


def build_buildings():
    building("arcade-hall", 14, 10, 9, "metal", dict(
        seed=1, ground_h=3.8, awning=(0x1c3a4a, 0.62), tank=False, antenna=True, roof_ac=3, dish=True,
        signs=[("sign-arcade.jpg", 5.0, 6.4, 1.0, 3.0), ("sign-open.jpg", -2.6, 4.9, 2.4, 1.15)],
        billboard=("billboard-cola.jpg", 6.0, 3.0, 0.6, 1.9),
    ))
    building("pachinko", 10, 10, 12, "brick", dict(
        seed=2, ground_h=4.1, awning=(0x6b1f2a, 0.5), tank=True, antenna=True, roof_ac=2,
        signs=[("sign-pachinko.jpg", 0.0, 5.4, 3.6, 1.7), ("sign-24h.jpg", -3.6, 8.2, 2.2, 1.05)],
    ))
    building("karaoke-tower", 8, 8, 16, "metal", dict(
        seed=3, ground_h=3.2, tank=False, antenna=True, roof_ac=1,
        signs=[("sign-karaoke.jpg", 4.9, 12.0, 1.0, 3.6), ("sign-karaoke.jpg", -2.2, 5.6, 2.0, 1.0)],
    ))
    building("capsule-hotel", 12, 8, 11, "concrete", dict(
        seed=4, ground_h=2.5, tank=True, antenna=False, roof_ac=2,
        signs=[("sign-hotel.jpg", -5.0, 8.2, 0.95, 3.3), ("sign-open.jpg", 2.4, 3.9, 2.6, 1.2)],
    ))
    building("cyber-cafe", 14, 10, 10, "metal", dict(
        seed=5, ground_h=4.4, awning=(0x124048, 0.55), tank=False, antenna=True, roof_ac=2, dish=True,
        signs=[("sign-cafe.jpg", 0.0, 5.3, 3.8, 1.8), ("sign-24h.jpg", 5.2, 8.4, 2.4, 1.15)],
        billboard=("billboard-noodle.jpg", 5.4, 2.7, -1.6, 1.7),
    ))
    building("noodle-bar", 12, 7, 5.2, "brick", dict(
        seed=6, ground_h=3.2, awning=(0x8a3a16, 0.72), tank=False, antenna=False, roof_ac=2, front_ac=0,
        signs=[("sign-noodle.jpg", 5.6, 3.6, 0.9, 2.6), ("sign-ramen.jpg", -1.6, 3.05, 2.4, 1.0)],
    ))
    building("post-office", 10, 8, 7, "brick", dict(
        seed=7, ground_h=2.9, awning=(0x3a4a2a, 0.5), tank=True, antenna=True, roof_ac=1,
        signs=[("sign-open.jpg", 3.4, 4.1, 2.0, 1.0), ("sign-24h.jpg", -3.4, 4.1, 2.0, 1.0)],
    ))
    building("storefront-a", 7, 6, 6.5, "brick", dict(
        seed=8, ground_h=2.6, awning=(0x5a1a4a, 0.78), tank=False, antenna=True, roof_ac=1,
        signs=[("sign-open.jpg", 1.8, 3.3, 1.8, 0.9)],
    ))
    building("storefront-b", 7, 6, 8, "metal", dict(
        seed=9, ground_h=2.8, awning=(0x221a5a, 0.78), tank=True, antenna=False, roof_ac=1,
        signs=[("sign-bar.jpg", -1.6, 3.5, 2.0, 1.0)],
    ))
    building("storefront-c", 7, 6, 9, "brick", dict(
        seed=10, ground_h=3.0, awning=(0x1a4a2a, 0.78), tank=True, antenna=True, roof_ac=1,
        signs=[("sign-market.jpg", 1.5, 3.7, 2.0, 1.0)],
    ))
    building("apartment-a", 11, 8, 16, "brick", dict(
        seed=11, ground_h=3.4, tank=True, antenna=True, roof_ac=2, balconies=5,
        signs=[("sign-hotel.jpg", 4.9, 9.5, 0.85, 2.9), ("sign-24h.jpg", 0.0, 4.3, 2.4, 1.15)],
    ))
    building("apartment-b", 11, 8, 16, "concrete", dict(
        seed=12, ground_h=3.2, tank=False, antenna=True, roof_ac=3, balconies=5,
        signs=[("sign-bar.jpg", 0.0, 4.2, 2.4, 1.15), ("sign-open.jpg", 3.4, 9.2, 1.9, 0.95)],
    ))
    building("stair-house", 3.2, 3.2, 3.8, "metal", dict(
        seed=13, ground_h=3.8, tank=False, antenna=False, roof_ac=0, front_ac=0, pipes=False,
        signs=[("sign-24h.jpg", 0.0, 3.35, 2.2, 1.05)],
    ))


def build_noodle_extras():
    """The noodle bar's stools, lanterns and noren live in a second GLB placed
    at the same spot (so the main building stays reusable)."""
    name = "noodle-front"
    if not wanted("noodle-bar"):
        return
    rng = random.Random(66)
    objs = []
    for sx in (-2.6, -1.4, 1.4, 2.6):
        objs.append(add_cyl("stool", 0.19, 0.55, (sx, -4.75, 0.28), M_WOOD(), verts=10))
        objs.append(add_cyl("stool-leg", 0.05, 0.3, (sx, -4.75, 0.15), M_PIPE(), verts=8))
    for lx in (-4.4, -2.2, 0.0, 2.2, 4.4):
        objs.append(add_cyl("lantern", 0.17, 0.34, (lx, -4.9, 2.65), M_WARM(), verts=10))
        objs.append(add_cyl("lantern-cord", 0.012, 0.3, (lx, -4.9, 2.97), M_PIPE(), verts=6))
    for i in range(4):
        objs.append(add_box("noren-strip", 1.02, 0.04, 0.62, (-1.65 + i * 1.1, -4.62, 2.82), mat_solid("noren", 0x7a231c, rough=0.9), bevel=0))
    # hanging pots sign & crates
    objs.append(add_box("crate", 0.9, 0.7, 0.6, (-5.1, -4.75, 0.3), M_WOOD(), bevel=0.03))
    objs.append(add_box("crate2", 0.7, 0.6, 0.5, (-5.0, -4.7, 0.85), M_WOOD(), bevel=0.03))
    objs.append(add_sphere("crate-lantern", 0.14, (5.0, -4.75, 0.75), M_WARM(), seg=10, rings=6))
    export_glb(name, objs)
    clean()


def build_skyline():
    for name, w, d, h, tex, seed in [
        ("skyline-a", 13, 12, 58, "skyline-a", 31),
        ("skyline-b", 15, 12, 76, "skyline-b", 32),
        ("skyline-c", 11, 10, 44, "skyline-c", 33),
    ]:
        if not wanted(name):
            continue
        rng = random.Random(seed)
        objs = []
        body_mat = mat_solid("sky-body", 0x141a2a, rough=0.9)
        objs.append(add_box("body", w, d, h, (0, 0, h / 2), body_mat, bevel=0.05))
        fmat = mat_tex(
            name + "-fac", os.path.join(TEX, tex + "-base.jpg"),
            emit=os.path.join(TEX, tex + "-emit.jpg"), emit_strength=1.8, rough=0.9,
        )
        fw, fd = w * 0.985, d * 0.985
        # front (-Y), back (+Y), left (-X), right (+X)
        objs.append(add_plane("f", fw, h, (0, -d / 2 - 0.03, h / 2), fmat))
        objs.append(add_plane("b", fw, h, (0, d / 2 + 0.03, h / 2), fmat, rot=(-math.pi / 2, 0, 0)))
        objs.append(add_plane("l", fd, h, (-w / 2 - 0.03, 0, h / 2), fmat, rot=(math.pi / 2, 0, -math.pi / 2)))
        objs.append(add_plane("r", fd, h, (w / 2 + 0.03, 0, h / 2), fmat, rot=(math.pi / 2, 0, math.pi / 2)))
        objs.append(add_box("cap", w + 0.5, d + 0.5, 0.6, (0, 0, h + 0.3), M_TRIM(), bevel=0.05))
        # stepped crown + spire + beacon
        objs.append(add_box("crown", w * 0.55, d * 0.55, 4.0, (0, 0, h + 2.3), body_mat, bevel=0.05))
        objs.append(add_cyl("spire", 0.12, 7.0, (0, 0, h + 7.8), M_PIPE(), verts=8, r2=0.04))
        objs.append(add_sphere("beacon", 0.22, (0, 0, h + 11.4), M_RED(), seg=8, rings=6))
        for _ in range(3):
            objs.append(add_box("roof-box", rng.uniform(1.2, 2.4), rng.uniform(1.2, 2.4), rng.uniform(0.8, 1.8),
                                (rng.uniform(-w * 0.3, w * 0.3), rng.uniform(-d * 0.25, d * 0.25), h + 0.9), M_TRIM(), bevel=0.04))
        export_glb(name, objs)
        clean()


def build_spire():
    name = "lantern-spire"
    if not wanted(name):
        return
    objs = []
    dark = mat_solid("spire-dark", 0x1a2232, rough=0.55, metal=0.6)
    trim = mat_solid("spire-trim", 0x39465a, rough=0.45, metal=0.6)
    # octagonal stepped base
    objs.append(add_cyl("base0", 3.1, 0.35, (0, 0, 0.175), dark, verts=8, bevel=0.05))
    objs.append(add_cyl("base1", 2.6, 0.35, (0, 0, 0.52), trim, verts=8, bevel=0.04))
    objs.append(add_cyl("base2", 2.0, 0.4, (0, 0, 0.9), dark, verts=8, bevel=0.04))
    # glow ring around base
    objs.append(add_torus("base-ring", 2.85, 0.055, (0, 0, 0.71), M_CYAN(), seg=32, ring=6))
    # four buttress legs
    for k in range(4):
        ang = k * math.pi / 2 + math.pi / 4
        x, y = math.cos(ang) * 1.25, math.sin(ang) * 1.25
        objs.append(add_box("leg", 0.34, 0.34, 13.5, (x, y, 7.6), trim, bevel=0.05, rot=(0, 0, ang)))
    # central column
    objs.append(add_cyl("core", 0.62, 17.0, (0, 0, 9.4), dark, verts=12, bevel=0.04))
    # stacked lantern tiers + platform rings
    tiers = [(4.4, 2.35, "cyan"), (8.0, 1.95, "magenta"), (11.6, 1.5, "cyan"), (14.8, 1.05, "warm")]
    for z, r, hue in tiers:
        objs.append(add_cyl("tier", r, 0.22, (0, 0, z), trim, verts=20, bevel=0.03))
        mat = M_CYAN() if hue == "cyan" else M_MAGENTA() if hue == "magenta" else M_WARM()
        objs.append(add_torus("tier-light", r - 0.08, 0.06, (0, 0, z + 0.16), mat, seg=28, ring=6))
        # four little lantern fins on each tier
        for k in range(4):
            ang = k * math.pi / 2
            fx, fy = math.cos(ang) * (r - 0.25), math.sin(ang) * (r - 0.25)
            objs.append(add_box("fin", 0.18, 0.55, 0.9, (fx, fy, z + 0.75), mat, bevel=0.03, rot=(0, 0, ang)))
    # emissive column bands between tiers
    for z in (6.4, 10.0, 13.4, 16.2):
        objs.append(add_torus("band", 0.7, 0.06, (0, 0, z), M_CYAN() if z < 13 else M_MAGENTA(), seg=20, ring=6))
    # big halo ring around the upper spire (tilted)
    objs.append(add_torus("halo", 3.4, 0.1, (0, 0, 15.8), mat_solid("halo-mat", 0x2a3550, rough=0.35, metal=0.7, emit=0x3ad8ff, emit_strength=1.6), rot=(math.radians(14), math.radians(8), 0), seg=48, ring=8))
    objs.append(add_torus("halo-inner", 2.7, 0.05, (0, 0, 15.8), M_MAGENTA(), rot=(math.radians(14), math.radians(8), 0), seg=40, ring=6))
    # crown lantern cage
    objs.append(add_cyl("cage", 0.72, 0.2, (0, 0, 17.85), trim, verts=8))
    objs.append(add_cyl("cage-top", 0.55, 0.16, (0, 0, 19.5), trim, verts=8))
    objs.append(add_sphere("lantern-core", 0.52, (0, 0, 18.7), M_WARM(), seg=16, rings=10))
    for k in range(6):
        ang = k * math.pi / 3
        objs.append(add_cyl("cage-bar", 0.035, 1.6, (math.cos(ang) * 0.62, math.sin(ang) * 0.62, 18.65), trim, verts=6))
    # crossing cables / arms
    for k in range(4):
        ang = k * math.pi / 2 + 0.4
        objs.append(add_cyl("arm", 0.05, 3.0, (math.cos(ang) * 1.6, math.sin(ang) * 1.6, 14.9), trim, rot=(0, math.radians(60), ang), verts=6))
    # needle + red beacon
    objs.append(add_cyl("needle", 0.11, 4.2, (0, 0, 21.8), trim, verts=8, r2=0.03))
    objs.append(add_sphere("beacon-red", 0.14, (0, 0, 23.95), M_RED(), seg=8, rings=6))
    # hanging lanterns on the lower tier
    for k in range(8):
        ang = k * math.pi / 4 + 0.2
        objs.append(add_sphere("hang-lantern", 0.2, (math.cos(ang) * 2.4, math.sin(ang) * 2.4, 3.5), M_WARM(), seg=10, rings=6))
        objs.append(add_cyl("hang-cord", 0.015, 0.9, (math.cos(ang) * 2.4, math.sin(ang) * 2.4, 4.1), trim, verts=6))
    export_glb(name, objs)
    clean()


def build_tram():
    name = "tram"
    if not wanted(name):
        return
    objs = []
    body = mat_solid("tram-body", 0x24384a, rough=0.45, metal=0.55)
    trim = mat_solid("tram-trim", 0x8a97a8, rough=0.4, metal=0.7)
    dark = mat_solid("tram-dark", 0x0d1118, rough=0.6, metal=0.3)
    wmat = mat_tex("tram-windows", os.path.join(TEX, "tram-windows.jpg"), emit=os.path.join(TEX, "tram-windows.jpg"), emit_strength=2.4, rough=0.4)
    for car_x in (-4.35, 4.35):
        objs.append(add_box("car", 8.2, 2.5, 2.55, (car_x, 0, 1.75), body, bevel=0.16))
        # roof equipment
        objs.append(add_box("hatch", 3.2, 1.4, 0.28, (car_x, 0, 3.15), trim, bevel=0.04))
        objs.append(add_box("under", 7.0, 2.1, 0.42, (car_x, 0, 0.38), dark, bevel=0.06))
        # side window strips (both sides)
        objs.append(add_plane("win-l", 7.7, 1.1, (car_x, -1.27, 2.05), wmat, rot=(math.pi / 2, 0, 0)))
        objs.append(add_plane("win-r", 7.7, 1.1, (car_x, 1.27, 2.05), wmat, rot=(-math.pi / 2, 0, 0)))
        # waist stripe
        objs.append(add_box("stripe", 8.0, 2.56, 0.14, (car_x, 0, 1.15), M_CYAN(), bevel=0))
    # front & back cab details
    objs.append(add_plane("front-win", 1.9, 1.0, (-8.48, 0, 2.1), mat_solid("cabglass", 0x0c1622, rough=0.2, metal=0.4), rot=(math.pi / 2, 0, -math.pi / 2)))
    for sy in (-0.75, 0.75):
        objs.append(add_sphere("head-l", 0.14, (-8.5, sy, 1.0), M_WARM(), seg=10, rings=6))
        objs.append(add_sphere("tail-l", 0.13, (8.5, sy, 1.0), M_RED(), seg=10, rings=6))
    objs.append(add_box("dest-board", 0.08, 1.3, 0.32, (-8.52, 0, 2.75), mat_emit("tram-board", os.path.join(TEX, "sign-24h.jpg"), 2.4, base=True), bevel=0))
    objs.append(add_box("connector", 0.9, 1.8, 2.2, (0, 0, 1.65), dark, bevel=0.08))
    # pantograph
    objs.append(add_cyl("panto-a", 0.04, 1.6, (0, -0.2, 3.9), trim, rot=(0, 0.55, 0), verts=6))
    objs.append(add_cyl("panto-b", 0.04, 1.6, (0, 0.2, 3.9), trim, rot=(0, -0.55, 0), verts=6))
    objs.append(add_box("panto-bar", 1.7, 0.08, 0.06, (0.4, 0, 4.65), trim, bevel=0))
    export_glb(name, objs)
    clean()


def build_lamp():
    name = "lamp-post"
    if not wanted(name):
        return
    objs = []
    dark = mat_solid("lamp-dark", 0x1a212c, rough=0.55, metal=0.6)
    objs.append(add_cyl("base", 0.17, 0.32, (0, 0, 0.16), dark, verts=10, bevel=0.03))
    objs.append(add_cyl("pole", 0.055, 3.5, (0, 0, 1.9), dark, verts=10))
    objs.append(add_box("arm", 0.85, 0.07, 0.07, (0.36, 0, 3.62), dark, bevel=0.02))
    objs.append(add_box("head", 0.62, 0.26, 0.1, (0.68, 0, 3.54), dark, bevel=0.03))
    objs.append(add_box("glow", 0.52, 0.19, 0.05, (0.68, 0, 3.47), M_CYAN(), bevel=0))
    objs.append(add_torus("glow-ring", 0.3, 0.03, (0.68, 0, 3.6), M_CYAN(), seg=18, ring=5))
    # banner bracket
    objs.append(add_box("bracket", 0.36, 0.04, 0.04, (0.05, 0, 2.9), dark, bevel=0))
    objs.append(add_box("banner", 0.36, 0.02, 0.72, (0.26, 0, 2.55), mat_solid("banner", 0x7a2440, rough=0.9), bevel=0))
    export_glb(name, objs)
    clean()


def build_stall(name, awning_color, sign_tex, seed):
    if not wanted(name):
        return
    rng = random.Random(seed)
    objs = []
    wood = M_WOOD()
    metal = M_METAL()
    dark = M_DARK()
    awn = mat_solid("stall-awn-%d" % awning_color, awning_color, rough=0.85)
    objs.append(add_box("counter", 3.2, 1.0, 0.95, (0, 0.1, 0.475), wood, bevel=0.04))
    objs.append(add_box("counter-top", 3.35, 1.1, 0.08, (0, 0.1, 0.98), metal, bevel=0.03))
    objs.append(add_box("back", 3.1, 0.12, 2.25, (0, 0.62, 1.15), dark, bevel=0.03))
    for px in (-1.55, 1.55):
        for py in (-0.42, 0.6):
            objs.append(add_cyl("post", 0.045, 2.45, (px, py, 1.25), metal, verts=8))
    objs.append(add_box("awning", 3.65, 2.3, 0.08, (0, 0.05, 2.52), awn, bevel=0.02, rot=(math.radians(-11), 0, 0)))
    objs.append(add_box("awning-lip", 3.65, 0.06, 0.26, (0, -1.1, 2.12), awn, bevel=0.01))
    # pots, steamers, bottles
    for x in (-0.9, 0.1, 1.0):
        objs.append(add_cyl("pot", 0.24, 0.3, (x, 0.05, 1.17), metal, verts=12, bevel=0.02))
        objs.append(add_cyl("pot-steam", 0.17, 0.05, (x, 0.05, 1.36), M_WHITE(), verts=10))
    for i in range(5):
        objs.append(add_cyl("bottle", 0.045, 0.24, (-1.4 + i * 0.16, -0.18, 1.14), [M_WARM(), M_RED(), M_CYAN()][i % 3], verts=8))
    for i in range(3):
        objs.append(add_cyl("bowl-stack", 0.16, 0.04, (1.25, -0.12, 1.04 + i * 0.045), M_WHITE(), verts=10))
    # hanging lanterns & sign
    for lx in (-1.1, 0.0, 1.1):
        objs.append(add_cyl("lantern", 0.15, 0.3, (lx, -0.75, 2.05), M_WARM(), verts=10))
        objs.append(add_cyl("lantern-cord", 0.012, 0.22, (lx, -0.75, 2.31), dark, verts=6))
    objs.extend(sign_obj("stall-sign", sign_tex, 2.1, 0.82, (0, -1.14, 2.62)))
    export_glb(name, objs)
    clean()


def build_vending(name, tex, accent):
    if not wanted(name):
        return
    objs = []
    body = mat_solid("vend-body-%s" % name, 0x161c28, rough=0.5, metal=0.4)
    objs.append(add_box("body", 0.95, 0.82, 1.9, (0, 0, 0.95), body, bevel=0.05))
    front = mat_emit("vend-front-" + name, os.path.join(TEX, tex), 2.4, base=True)
    objs.append(add_plane("front", 0.82, 1.42, (0, -0.43, 1.2), front))
    objs.append(add_box("top-strip", 0.9, 0.84, 0.1, (0, 0, 1.93), mat_solid("vend-accent-%s" % name, accent, rough=0.4, emit=accent, emit_strength=2.2), bevel=0.02))
    objs.append(add_box("toe", 0.92, 0.84, 0.16, (0, 0, 0.08), M_DARK(), bevel=0.02))
    export_glb(name, objs)
    clean()


def build_props():
    # dumpster
    if wanted("dumpster"):
        objs = []
        green = mat_solid("dump-green", 0x1e4a3c, rough=0.7, metal=0.3)
        objs.append(add_box("body", 2.2, 1.1, 1.0, (0, 0, 0.62), green, bevel=0.06))
        objs.append(add_box("lid", 2.24, 1.16, 0.1, (0, 0.05, 1.2), M_DARK(), bevel=0.03, rot=(math.radians(8), 0, 0)))
        for sx in (-0.85, 0.85):
            for sy in (-0.42, 0.42):
                objs.append(add_cyl("wheel", 0.13, 0.1, (sx, sy, 0.13), M_DARK(), rot=(math.pi / 2, 0, 0), verts=10))
            objs.append(add_box("rib", 0.08, 1.12, 0.82, (sx, 0, 0.6), mat_solid("dump-rib", 0x163a30, rough=0.7, metal=0.3), bevel=0.02))
        objs.append(add_box("stripe", 2.0, 0.02, 0.16, (0, -0.56, 0.86), M_YELLOW(), bevel=0))
        export_glb("dumpster", objs); clean()
    # planter
    if wanted("planter"):
        objs = []
        conc = mat_solid("planter-conc", 0x5a6372, rough=0.9)
        objs.append(add_box("box", 1.7, 0.72, 0.55, (0, 0, 0.275), conc, bevel=0.05))
        objs.append(add_box("soil", 1.5, 0.54, 0.08, (0, 0, 0.56), M_SOIL(), bevel=0))
        rng = random.Random(77)
        for i in range(5):
            objs.append(add_sphere("leaf", rng.uniform(0.24, 0.36), (rng.uniform(-0.6, 0.6), rng.uniform(-0.14, 0.14), rng.uniform(0.75, 0.98)), M_LEAF(), seg=10, rings=7))
        objs.append(add_sphere("berry", 0.06, (0.3, -0.2, 0.86), M_MAGENTA(), seg=8, rings=5))
        export_glb("planter", objs); clean()
    # neon tree
    if wanted("tree-neon"):
        objs = []
        trunk = mat_solid("trunk", 0x4a3a2c, rough=0.95)
        objs.append(add_cyl("trunk", 0.24, 2.3, (0, 0, 1.15), trunk, verts=10, r2=0.14, bevel=0.02))
        objs.append(add_cyl("trunk2", 0.12, 1.25, (0.28, 0.1, 2.5), trunk, rot=(0, 0.35, 0), verts=8, r2=0.05))
        objs.append(add_cyl("trunk3", 0.1, 1.0, (-0.26, -0.05, 2.45), trunk, rot=(0, -0.4, 0), verts=8, r2=0.04))
        objs.append(add_box("grate", 1.5, 1.5, 0.06, (0, 0, 0.03), M_TRIM(), bevel=0.02))
        leaf = mat_solid("m-leaf", 0x17473c, rough=0.88, emit=0x07261f, emit_strength=0.22)
        leaf2 = mat_solid("m-leaf2", 0x1e5245, rough=0.86, emit=0x0a2c26, emit_strength=0.28)
        rng = random.Random(88)
        centers = [
            (0.0, 0.0, 3.55, 0.82), (0.62, 0.22, 3.15, 0.58), (-0.6, -0.16, 3.2, 0.56),
            (0.14, -0.48, 3.85, 0.48), (-0.12, 0.45, 3.15, 0.5), (0.42, 0.32, 3.95, 0.42),
            (-0.55, 0.3, 3.72, 0.44), (0.75, -0.25, 3.6, 0.4), (-0.32, -0.5, 3.55, 0.4),
        ]
        for i, (cx, cy, cz, r) in enumerate(centers):
            objs.append(add_sphere("canopy", r, (cx, cy, cz), leaf if i % 2 else leaf2, seg=12, rings=8))
        for _ in range(16):
            cx, cy, cz, r = rng.choice(centers)
            objs.append(add_sphere("glow-fruit", 0.06, (cx + rng.uniform(-r, r) * 0.8, cy + rng.uniform(-r, r) * 0.8, cz + rng.uniform(-r, r) * 0.6), rng.choice([M_WARM(), M_CYAN(), M_MAGENTA()]), seg=8, rings=5))
        export_glb("tree-neon", objs); clean()
    # rain barrel + pump
    if wanted("rain-barrel"):
        objs = []
        blue = mat_solid("barrel-blue", 0x1d4e63, rough=0.5, metal=0.4)
        objs.append(add_cyl("barrel", 0.44, 0.95, (0, 0, 0.475), blue, verts=16, bevel=0.03))
        for z in (0.22, 0.74):
            objs.append(add_torus("hoop", 0.45, 0.03, (0, 0, z), M_METAL(), seg=20, ring=5))
        objs.append(add_cyl("water", 0.38, 0.03, (0, 0, 0.95), mat_solid("water", 0x1a3a55, rough=0.1, metal=0.4), verts=16))
        objs.append(add_cyl("spout", 0.05, 0.5, (0.5, 0, 0.85), M_PIPE(), rot=(0, math.pi / 2, 0), verts=8))
        objs.append(add_cyl("downpipe", 0.055, 2.0, (-0.48, 0, 1.6), M_PIPE(), verts=8))
        objs.append(add_box("downpipe-top", 0.3, 0.22, 0.16, (-0.35, 0, 2.55), M_PIPE(), bevel=0.02))
        export_glb("rain-barrel", objs); clean()
    # skiff
    if wanted("skiff"):
        objs = []
        hull = mat_solid("hull", 0x3a2e28, rough=0.8)
        darkw = M_DARK()
        objs.append(add_box("hull", 1.7, 4.4, 0.52, (0, 0, 0.34), hull, bevel=0.22))
        objs.append(add_box("bow", 1.1, 1.1, 0.42, (0, -2.45, 0.4), hull, bevel=0.2, rot=(0.18, 0, 0)))
        objs.append(add_box("deck", 1.5, 4.0, 0.06, (0, 0.1, 0.62), M_WOOD(), bevel=0.02))
        objs.append(add_box("cabin", 1.25, 1.45, 1.15, (0, 0.45, 1.22), mat_solid("cabin", 0x263846, rough=0.6, metal=0.2), bevel=0.08))
        objs.append(add_plane("cabin-win", 1.05, 0.48, (0, -0.29, 1.42), M_WARM()))
        objs.append(add_box("cabin-roof", 1.45, 1.65, 0.08, (0, 0.45, 1.85), darkw, bevel=0.03))
        objs.append(add_cyl("mast", 0.035, 1.5, (0, -1.5, 1.35), M_PIPE(), verts=8))
        objs.append(add_sphere("boat-lantern", 0.16, (0, -1.5, 2.15), M_WARM(), seg=10, rings=6))
        objs.append(add_box("crate-boat", 0.6, 0.5, 0.45, (0.35, 1.45, 0.87), M_WOOD(), bevel=0.03))
        export_glb("skiff", objs); clean()
    # festival lantern string (12 m cable, 11 lanterns) hung across the lanes.
    # Authored at real-world scale: scale 1 spans a 12 m lane at ~5 m height.
    if wanted("lantern-string"):
        objs = []
        n = 11
        span = 6.2
        top = 5.25
        sag = 1.05
        col_warm = M_WARM()
        col_red = mat_solid("m-lantern-red", 0xff6a4a, rough=0.4, emit=0xff3a2a, emit_strength=2.6)
        col_cyan = mat_solid("m-lantern-cyan", 0x7fe9ff, rough=0.4, emit=0x35d4ff, emit_strength=2.6)
        palette = [col_warm, col_red, col_warm, col_cyan]
        pts = []
        for i in range(n):
            t = i / (n - 1)
            x = -span + span * 2 * t
            z = top - sag * math.sin(t * math.pi)
            pts.append((x, z))
            mat = palette[i % len(palette)]
            objs.append(add_sphere("lantern", 0.17, (x, 0, z - 0.2), mat, seg=10, rings=7))
            objs.append(add_cyl("cap", 0.06, 0.05, (x, 0, z - 0.01), M_DARK(), verts=8))
            objs.append(add_cyl("tassel", 0.018, 0.16, (x, 0, z - 0.45), M_DARK(), verts=6))
        # cable segments along the catenary
        anchors = [(-span - 0.6, top + 0.15)] + pts + [(span + 0.6, top + 0.15)]
        for (x1, z1), (x2, z2) in zip(anchors, anchors[1:]):
            dx, dz = x2 - x1, z2 - z1
            ln = math.hypot(dx, dz)
            objs.append(add_cyl("cable", 0.015, ln, ((x1 + x2) / 2, 0, (z1 + z2) / 2), M_DARK(), rot=(0, math.atan2(dx, dz), 0), verts=5))
        export_glb("lantern-string", objs); clean()


def build_signs():
    totems = [
        ("sign-noodle", "sign-noodle.jpg", 0.95, 2.0, 0xff8a3d),
        ("sign-arcade", "sign-arcade.jpg", 0.95, 2.0, 0x3fe4ff),
        ("sign-pachinko", "sign-pachinko.jpg", 2.6, 1.3, 0xffc23d),
        ("sign-karaoke", "sign-karaoke.jpg", 0.95, 2.1, 0xff5fd6),
        ("sign-hotel", "sign-hotel.jpg", 0.9, 1.9, 0x59dfff),
        ("sign-cafe", "sign-cafe.jpg", 2.4, 1.2, 0x3fe6c8),
        ("sign-24h", "sign-24h.jpg", 2.2, 1.1, 0xff4a70),
        ("sign-open", "sign-open.jpg", 2.2, 1.1, 0xff4faa),
        ("sign-bar", "sign-bar.jpg", 2.2, 1.1, 0xff7a3d),
        ("sign-market", "sign-market.jpg", 2.4, 1.2, 0xffc85a),
    ]
    for name, tex, w, h, accent in totems:
        if not wanted(name):
            continue
        objs = []
        pole = M_PIPE()
        # two legs + base plate so it stands alone as a totem sign
        for sx in (-w * 0.32, w * 0.32):
            objs.append(add_cyl("leg", 0.045, 2.1, (sx, 0, 1.05), pole, verts=8))
            objs.append(add_box("foot", 0.28, 0.34, 0.07, (sx, 0, 0.035), M_DARK(), bevel=0.02))
        objs.append(add_box("bar", w + 0.2, 0.08, 0.08, (0, 0, 2.1), pole, bevel=0.02))
        board_z = 2.1 + h / 2 + 0.05
        objs.extend(sign_obj("board", tex, w, h, (0, 0, board_z), strength=2.8))
        objs.append(add_box("trim-top", w + 0.28, 0.16, 0.08, (0, 0, board_z + h / 2 + 0.12), mat_solid("sign-trim-%s" % name, accent, rough=0.4, emit=accent, emit_strength=2.0), bevel=0.02))
        export_glb(name, objs)
        clean()


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    # make sure materials/images are clean across runs
    build_buildings()
    build_noodle_extras()
    build_skyline()
    build_spire()
    build_tram()
    build_lamp()
    build_stall("stall-a", 0xa8431f, "sign-ramen.jpg", 51)
    build_stall("stall-b", 0x1a5a5a, "sign-skewer.jpg", 52)
    build_stall("stall-c", 0x5a2a6a, "sign-tea.jpg", 53)
    build_vending("vending-a", "vending-a.jpg", 0x50dcff)
    build_vending("vending-b", "vending-b.jpg", 0xff8c46)
    build_props()
    build_signs()
    print("KIT DONE ->", OUT)


if __name__ == "__main__":
    main()
