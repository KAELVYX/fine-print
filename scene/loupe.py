"""Models and renders the magnifying glass, seen from above.

python loupe.py <body|glare|shadow|look> <size> <samples> <out.png>
The lens is a circle of radius 1 around the origin. The picture covers x and y from -1.45 to 3.35.
"""
import math, sys
import bpy
from mathutils import Vector, Matrix

PASS, SIZE, SPP, OUT = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
LO, HI = -1.45, 3.35


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def mat(name, color, rough=0.3, metal=0.0, coat=0.0, aniso=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    for k, v in (("Base Color", lin(color)), ("Roughness", rough), ("Metallic", metal), ("Coat Weight", coat), ("Coat Roughness", 0.03), ("Anisotropic", aniso)):
        b.inputs[k].default_value = v
    return m


def loft(name, rings, m, closed=False, smooth=True):
    n, v, f = len(rings[0]), [p for r in rings for p in r], []
    R = len(rings)
    for i in range(R if closed else R - 1):
        for j in range(n):
            a, b, k = i * n + j, i * n + (j + 1) % n, ((i + 1) % R) * n
            f.append((a, b, k + (j + 1) % n, k + j))
    me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.update()
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = smooth
    return o


def turn(name, prof, m, n=256, closed=False, wave=None):
    """Spin a profile of (radius, height) round the z axis."""
    out = []
    for r, z in prof:
        ring = []
        for i in range(n):
            a = 2 * math.pi * i / n
            k = r + (wave(a, r, z) if wave else 0)
            ring.append((k * math.cos(a), k * math.sin(a), z))
        out.append(ring)
    return loft(name, out, m, closed)


def arc(cx, cz, r, a0, a1, k=8):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * i / k)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * i / k))) for i in range(k + 1)]


steel = mat("steel", "#e9e9ee", 0.09, 1.0)
satin = mat("satin", "#c9c9d2", 0.26, 1.0)
lacquer = mat("lacquer", "#2413a0", 0.22, 0.0, 1.0)
band = mat("band", "#ff2f7e", 0.25, 0.0, 1.0)

# the rim: a rounded steel ring with a stepped inner lip and a fine knurled edge
prof = [(1.21 , 0.10)] + [(1.115 + 0.095 * math.cos(math.radians(a)), 0.11 + 0.115 * math.sin(math.radians(a))) for a in range(8, 173, 6)] + [(1.02, 0.115)] + arc(1.012, 0.1, 0.012, 60, 180, 5) + [(1.0, -0.09)] + arc(1.03, -0.12, 0.03, 180, 270, 5) + arc(1.16, -0.1, 0.05, 270, 360, 8)
parts = [turn("rim", prof, steel, 384, closed=True)]
knurl = [(1.208, -0.062), (1.232, -0.05), (1.232, 0.085), (1.208, 0.098)]
parts.append(turn("knurl", knurl, satin, 1920, wave=lambda a, r, z: 0.008 * math.cos(a * 240) if r > 1.22 else 0))

# the handle, turned on a lathe, running along +x before it is swung round
grip = [(0.0, 0.0), (0.105, 0.0), (0.100, 0.07)] + arc(0.105, 0.115, 0.045, -80, 80, 10) + [(0.100, 0.165), (0.096, 0.20), (0.100, 0.27)] + arc(0.110, 0.325, 0.055, -80, 80, 10) + [(0.112, 0.385), (0.120, 0.47)]
hand = [(0.120, 0.0), (0.150, 0.02), (0.158, 0.05)]
for i in range(41):
    t = i / 40
    hand.append((0.158 + 0.052 * math.sin(math.pi * (t ** 0.8)) ** 1.3 + 0.012 * t, 0.05 + t * 1.36))
hand += [(0.166, 1.43), (0.140, 1.445)]
stripe = [(0.140, 0), (0.178, 0.006)] + [(0.180, 0.012), (0.180, 0.055)] + [(0.178, 0.061), (0.140, 0.067)]
cap = [(0.150, 0.0)] + arc(0.150, 0.035, 0.03, -80, 40, 8) + [(0.158, 0.075)] + arc(0.0, 0.06, 0.16, 6, 90, 14)


def along(name, prof, m, start):
    o = turn(name, prof, m, 160)
    o.matrix_world = Matrix.Translation((start, 0, 0.02)) @ Matrix.Rotation(math.radians(90), 4, "Y")
    return o


parts += [along("neck", grip, steel, 1.19), along("hand", hand, lacquer, 1.65), along("stripe", stripe, band, 3.09), along("cap", cap, steel, 3.155)]

root = bpy.data.objects.new("loupe", None); sc.collection.objects.link(root)
for p in parts:
    p.parent = root

# the glass: a thin dome that only reflects, so what's under it is added in the browser
if PASS in ("glare", "look"):
    g = bpy.data.materials.new("glass"); g.use_nodes = True
    nt = g.node_tree; nt.nodes.clear()
    o, mix, tr, gl, fr = (nt.nodes.new(k) for k in ("ShaderNodeOutputMaterial", "ShaderNodeMixShader", "ShaderNodeBsdfTransparent", "ShaderNodeBsdfGlossy", "ShaderNodeFresnel"))
    gl.inputs["Roughness"].default_value = 0.015; fr.inputs["IOR"].default_value = 1.62
    nt.links.new(fr.outputs[0], mix.inputs[0]); nt.links.new(tr.outputs[0], mix.inputs[1]); nt.links.new(gl.outputs[0], mix.inputs[2]); nt.links.new(mix.outputs[0], o.inputs[0])
    R = 2.7
    dome = [(0.0005, 0.0)] + [(1.004 * i / 48, 0) for i in range(1, 49)]
    dome = [(r, math.sqrt(R * R - r * r) - math.sqrt(R * R - 1.008) + 0.045) for r, _ in dome]
    parts.append(turn("glass", dome, g, 256)); parts[-1].parent = root

root.matrix_world = Matrix.Translation((0, 0, 1.0)) @ Matrix.Rotation(math.radians(-45), 4, "Z") @ Matrix.Rotation(math.radians(-7), 4, "Y")

# paper below for its bounce and for the shadow
pap = mat("paper", "#ffd400", 0.9)
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0)); ground = bpy.context.object; ground.data.materials.append(pap)
if PASS == "shadow":
    ground.is_shadow_catcher = True
    for p in parts:
        p.visible_camera = False
elif PASS in ("body", "glare"):
    ground.visible_camera = False


def light(loc, size, power, color="#ffffff", size_y=None, at=(0.6, -0.6, 1)):
    l = bpy.data.lights.new("l", "AREA"); l.energy = power; l.color = lin(color)[:3]; l.size = size
    if size_y:
        l.shape = "RECTANGLE"; l.size_y = size_y
    o = bpy.data.objects.new("l", l); sc.collection.objects.link(o); o.location = loc
    o.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


key = light((-5.0, 5.6, 9.5), 2.2, 1500)
if PASS != "shadow":
    more = [light((6.5, 3.0, 5.0), 1.0, 300, size_y=7), light((-6.0, -4.5, 4.0), 0.8, 190, "#cfd0ff", size_y=8), light((0.5, -8, 3.2), 5, 120, "#ff9dc4", size_y=1), light((2.2, 4.4, 6.0), 6.5, 150, size_y=0.5, at=(1.7, -1.7, 1))]
    for l in more + [key]:
        l.visible_glossy = PASS == "body" and l is not key
w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
nt = w.node_tree; bg = nt.nodes["Background"]
bg.inputs[1].default_value = 0.5 if PASS == "shadow" else 1.0
if PASS != "shadow":  # a studio: pale overhead, violet walls, so steel has something to reflect
    tc, sep, ramp = nt.nodes.new("ShaderNodeTexCoord"), nt.nodes.new("ShaderNodeSeparateXYZ"), nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0]); nt.links.new(sep.outputs[2], ramp.inputs[0]); nt.links.new(ramp.outputs[0], bg.inputs[0])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, lin("#ffd400")
    e[1].position, e[1].color = 1.0, lin("#cfcbe6")
    for at, c in ((0.05, "#2a1a78"), (0.42, "#4a3bb0"), (0.66, "#17104a"), (0.80, "#8f88c4"), (0.93, "#f4f2ff")):
        k = e.new(at); k.color = lin(c)
if PASS in ("glare", "look"):  # a long curved window for the glass to catch
    m = bpy.data.materials.new("win"); m.use_nodes = True; m.node_tree.nodes.clear()
    em, ou = m.node_tree.nodes.new("ShaderNodeEmission"), m.node_tree.nodes.new("ShaderNodeOutputMaterial")
    em.inputs[1].default_value = 9; m.node_tree.links.new(em.outputs[0], ou.inputs[0])
    for r0, r1, a0, a1 in ((5.6, 7.6, 100, 172), (6.6, 7.1, 290, 332)):
        ring = [[(r * math.cos(math.radians(a0 + (a1 - a0) * i / 40)), r * math.sin(math.radians(a0 + (a1 - a0) * i / 40)), 8.0) for r in (r0, r1)] for i in range(41)]
        o = loft("win", ring, m); o.visible_shadow = False; o.visible_diffuse = False; o.visible_camera = False
if PASS == "glare":  # only the glass, with everything else holding its place
    for p in parts[:-1]:
        p.is_holdout = True

cam = bpy.data.cameras.new("c"); co = bpy.data.objects.new("c", cam); sc.collection.objects.link(co); sc.camera = co
D = 13.0  # a long lens straight above the middle of the glass, shifted so the handle fits
co.location = (0, 0, 1 + D); cam.sensor_width = 36; cam.lens = 36 * D / (HI - LO)
cam.shift_x = (HI + LO) / 2 / (HI - LO); cam.shift_y = -cam.shift_x
r = sc.render
r.engine = "CYCLES"; r.resolution_x = r.resolution_y = SIZE; r.film_transparent = PASS != "look"
sc.cycles.samples = SPP; sc.cycles.use_denoising = True; sc.cycles.denoiser = "OPENIMAGEDENOISE"; sc.cycles.max_bounces = 8; sc.cycles.transparent_max_bounces = 12
sc.view_settings.view_transform = "AgX" if "AgX" in [v.name for v in bpy.types.ColorManagedViewSettings.bl_rna.properties["view_transform"].enum_items] else "Standard"
sc.view_settings.look = "AgX - Punchy" if sc.view_settings.view_transform == "AgX" else "None"
r.image_settings.file_format = "PNG"; r.image_settings.color_mode = "RGBA"; r.filepath = OUT
bpy.ops.render.render(write_still=True)
