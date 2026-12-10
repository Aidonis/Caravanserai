# -*- coding: utf-8 -*-
"""Base mannequin, glowing eye slits and the studio setup."""
import os
import bpy, math
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
exec(compile(open(os.path.join(HERE, "lib_character.py"), encoding="utf-8").read(),
             "lib_character.py", "exec"))

clear_scene()

scene = bpy.context.scene
root = bpy.data.collections.new("Caravanserai")
scene.collection.children.link(root)
col_char = bpy.data.collections.new("Character")
root.children.link(col_char)

M_BODY = vc_material("Mat_Body", rough=0.78)
M_EYE = material("Mat_EyeGlow", "#1a1408", rough=0.35, emit="#FFE7AE", emit_strength=3.0)
MATS = [M_BODY, M_EYE]
BODY_HEX = "#353A42"

A = 33.0 * math.pi / 180.0
ADIR = Vector((math.sin(A), 0.0, -math.cos(A)))
SHOULDER = Vector((0.205, 0.0, 1.440))
LEGX = 0.088

mb = MB()

# ---------------------------------------------------------------- anatomy helpers
def bump(a, z, a0, z0, sa, sz, amp):
    """Angular / height Gaussian used to raise or groove the lofted surface."""
    da = (a - a0 + math.pi) % TAU - math.pi
    return amp * math.exp(-(da / sa) ** 2 - ((z - z0) / sz) ** 2)


def se_pt(a, rx, ry, p):
    e = 2.0 / p
    c, s = math.cos(a), math.sin(a)
    return (rx * math.copysign(abs(c) ** e, c),
            ry * math.copysign(abs(s) ** e, s))


def radial_offset(x, y, rx, ry, d):
    n = math.hypot(x / rx, y / ry) or 1.0
    return (x / rx) / n * d, (y / ry) / n * d


def torso_offset(a, z):
    d = 0.0
    for s in (-1.0, 1.0):
        d += bump(a, z, -math.pi / 2 + s * 0.36, 1.335, 0.25, 0.048, 0.017)  # pec
        d += bump(a, z, -math.pi / 2 + s * 0.62, 1.432, 0.28, 0.016, 0.008)  # clavicle
        d += bump(a, z, -math.pi / 2 + s * 0.70, 1.115, 0.22, 0.070, 0.006)  # oblique
        d += bump(a, z, math.pi / 2 + s * 0.42, 1.345, 0.28, 0.085, 0.009)   # lat
        d += bump(a, z, math.pi / 2 + s * 0.40, 0.905, 0.24, 0.046, 0.018)   # glute
        d += bump(a, z, math.pi / 2 + s * 0.30, 1.390, 0.18, 0.038, 0.007)   # scapula
        for zz in (1.072, 1.128, 1.184):
            d += bump(a, z, -math.pi / 2 + s * 0.17, zz, 0.12, 0.024, 0.0055)  # abs
        d += bump(a, z, 0.0 if s > 0 else math.pi, 1.488, 0.42, 0.032, 0.016)  # trap
        d += bump(a, z, 0.0 if s > 0 else math.pi, 1.442, 0.34, 0.038, 0.014)  # deltoid shelf
    d += bump(a, z, -math.pi / 2, 1.330, 0.09, 0.065, -0.007)                 # sternum
    d += bump(a, z, -math.pi / 2, 1.128, 0.045, 0.095, -0.004)                # linea alba
    d += bump(a, z, math.pi / 2, 1.200, 0.045, 0.210, -0.005)                 # spine groove
    return d


# ------------------------------------------------------------------ torso
TORSO = [
    (0.780, 0.090, 0.080, 0.010),
    (0.830, 0.145, 0.106, 0.009),
    (0.880, 0.172, 0.121, 0.006),
    (0.940, 0.184, 0.124, 0.002),
    (1.000, 0.174, 0.116, 0.000),
    (1.060, 0.150, 0.104, 0.002),
    (1.110, 0.146, 0.102, 0.000),
    (1.170, 0.160, 0.109, -0.003),
    (1.230, 0.177, 0.119, -0.006),
    (1.290, 0.192, 0.128, -0.008),
    (1.350, 0.201, 0.133, -0.007),
    (1.405, 0.202, 0.132, -0.004),
    (1.455, 0.190, 0.124, -0.001),
    (1.495, 0.155, 0.105, 0.002),
    (1.532, 0.066, 0.064, 0.006),
]
W_TORSO = [
    (0.780, {"hips": 1.0}),
    (0.980, {"hips": 1.0}),
    (1.040, {"hips": 0.55, "spine": 0.45}),
    (1.090, {"spine": 1.0}),
    (1.180, {"spine": 0.70, "chest": 0.30}),
    (1.260, {"chest": 1.0}),
    (1.430, {"chest": 1.0}),
    (1.468, {"chest": 0.55, "neck": 0.45}),
    (1.532, {"neck": 1.0}),
]

torso_rings, torso_weights = [], []
for z, rx, ry, cy in TORSO:
    pts = []
    for i in range(12):
        a = math.pi / 12 + TAU * i / 12
        x, y = se_pt(a, rx, ry, 2.9)
        dx, dy = radial_offset(x, y, rx, ry, torso_offset(a, z))
        pts.append(Vector((x + dx, cy + y + dy, z)))
    torso_rings.append(pts)
    torso_weights.append(weights_for(z, W_TORSO))
tube(mb, torso_rings, weights=torso_weights, cap_start=True, cap_end=True)

# ------------------------------------------------------------------ neck
NECK = [
    (1.478, 0.063, 0.067, 0.004),
    (1.535, 0.057, 0.061, 0.006),
    (1.588, 0.052, 0.056, 0.006),
]
W_NECK = [{"chest": 0.4, "neck": 0.6}, {"neck": 1.0}, {"neck": 0.4, "head": 0.6}]
tube(mb, ring_at(NECK, 8, p=2.4), weights=W_NECK, cap_start=True)

# ------------------------------------------------------------------ head
HEAD = [
    (1.572, 0.034, 0.042, -0.006),
    (1.596, 0.056, 0.066, -0.003),
    (1.624, 0.078, 0.088, 0.000),
    (1.654, 0.086, 0.096, 0.001),
    (1.686, 0.091, 0.101, 0.002),
    (1.716, 0.093, 0.103, 0.002),
    (1.748, 0.090, 0.100, 0.002),
    (1.780, 0.081, 0.090, 0.002),
    (1.802, 0.060, 0.068, 0.002),
    (1.815, 0.034, 0.042, 0.002),
]

def head_offset(a, z):
    d = bump(a, z, -math.pi / 2, 1.714, 0.50, 0.018, 0.0015)       # brow
    for s in (-1.0, 1.0):
        d += bump(a, z, -math.pi / 2 + s * 0.55, 1.660, 0.24, 0.022, 0.0015)  # cheek
        d += bump(a, z, -math.pi / 2 + s * 0.80, 1.605, 0.22, 0.018, 0.0010)  # jaw
    return d

head_rings = []
for z, rx, ry, cy in HEAD:
    pts = []
    for i in range(10):
        a = math.pi / 10 + TAU * i / 10          # face plane between verts
        x, y = se_pt(a, rx, ry, 3.2)
        dx, dy = radial_offset(x, y, rx, ry, head_offset(a, z))
        pts.append(Vector((x + dx, cy + y + dy, z)))
    head_rings.append(pts)
tube(mb, head_rings, weights=[{"head": 1.0}] * len(HEAD), cap_start=True, cap_end=True)

# ------------------------------------------------------------------ legs + feet
def leg_offset(a, z):
    d = bump(a, z, -math.pi / 2, 0.780, 0.70, 0.085, 0.008)   # quadriceps
    d += bump(a, z, math.pi / 2, 0.760, 0.70, 0.075, 0.006)   # hamstring
    d += bump(a, z, math.pi / 2, 0.360, 0.60, 0.045, 0.004)   # calf
    d += bump(a, z, -math.pi / 2, 0.520, 0.50, 0.032, 0.005)  # knee cap
    d += bump(a, z, -math.pi / 2, 0.330, 0.30, 0.110, 0.003)  # shin ridge
    return d
for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    LEG = [
        (0.980, 0.088, 0.092, -0.002),
        (0.900, 0.099, 0.101, -0.002),
        (0.820, 0.100, 0.102, -0.004),
        (0.740, 0.094, 0.096, -0.007),
        (0.660, 0.084, 0.086, -0.010),
        (0.580, 0.068, 0.070, -0.010),
        (0.520, 0.060, 0.062, -0.007),
        (0.460, 0.062, 0.068, -0.002),
        (0.400, 0.070, 0.077, 0.004),
        (0.340, 0.068, 0.074, 0.004),
        (0.260, 0.052, 0.056, 0.001),
        (0.180, 0.042, 0.045, -0.002),
        (0.110, 0.037, 0.039, -0.004),
    ]
    rings, wl = [], []
    for z, rx, ry, cy in LEG:
        pts = []
        for i in range(14):
            a = math.pi / 14 + TAU * i / 14
            x, y = se_pt(a, rx, ry, 2.4)
            dx, dy = radial_offset(x, y, rx, ry, leg_offset(a, z))
            pts.append(Vector((side * LEGX + x + dx, cy + y + dy, z)))
        rings.append(pts)
        if z > 0.93:
            wl.append({"hips": 0.35, "thigh" + sfx: 0.65})
        elif z > 0.58:
            wl.append({"thigh" + sfx: 1.0})
        elif z > 0.45:
            f = (z - 0.45) / (0.58 - 0.45)
            wl.append({"thigh" + sfx: f, "shin" + sfx: 1 - f})
        elif z > 0.16:
            wl.append({"shin" + sfx: 1.0})
        else:
            wl.append({"shin" + sfx: 0.55, "foot" + sfx: 0.45})
    tube(mb, rings, weights=wl, cap_start=True)

    FOOT = [
        (0.060, 0.036, 0.044, 0.049),
        (0.010, 0.041, 0.036, 0.043),
        (-0.050, 0.044, 0.026, 0.031),
        (-0.110, 0.042, 0.023, 0.028),
        (-0.150, 0.036, 0.017, 0.023),
    ]
    frings, fw = [], []
    for y, hw, hh, zc in FOOT:
        pts = []
        for i in range(8):
            t = math.pi / 8 + TAU * i / 8
            c, s = math.cos(t), math.sin(t)
            x = hw * math.copysign(abs(c) ** (2 / 2.6), c)
            zz = hh * math.copysign(abs(s) ** (2 / 2.6), s)
            pts.append(Vector((side * LEGX + x, y, zc + zz)))
        frings.append(pts)
        fw.append({"foot" + sfx: 1.0} if y > -0.09 else {"foot" + sfx: 0.45, "toe" + sfx: 0.55})
    tube(mb, frings, weights=fw, cap_start=True, cap_end=True)

# ------------------------------------------------------------------ arms
def arm_radius(t, a, base):
    front = max(0.0, -math.sin(a))
    back = max(0.0, math.sin(a))
    r = base
    r += 0.007 * math.exp(-((t - 0.12) / 0.055) ** 2) * front ** 1.4   # bicep
    r += 0.006 * math.exp(-((t - 0.10) / 0.060) ** 2) * back ** 1.4    # tricep
    r += 0.004 * math.exp(-((t - 0.36) / 0.050) ** 2) * front ** 1.4   # forearm
    return r


def circle_ring(c, n, v, radius, sides=8, t=0.0):
    out = []
    for k in range(sides):
        a = TAU * k / sides + math.pi / sides
        r = arm_radius(t, a, radius)
        out.append(c + n * (math.cos(a) * r) + v * (math.sin(a) * r))
    return out

ARM = [
    (-0.025, 0.055),
    (0.020, 0.080),
    (0.080, 0.077),
    (0.140, 0.070),
    (0.210, 0.062),
    (0.280, 0.055),
    (0.340, 0.060),
    (0.400, 0.058),
    (0.470, 0.046),
    (0.545, 0.036),
]

def arm_weights(t, sfx):
    if t < -0.01:
        return {"shoulder" + sfx: 0.60, "upper_arm" + sfx: 0.40}
    if t < 0.03:
        return {"shoulder" + sfx: 0.35, "upper_arm" + sfx: 0.65}
    if t < 0.25:
        return {"upper_arm" + sfx: 1.0}
    if t < 0.34:
        f = (t - 0.25) / 0.09
        return {"upper_arm" + sfx: 1 - f, "forearm" + sfx: f}
    if t < 0.48:
        return {"forearm" + sfx: 1.0}
    f = min(1.0, (t - 0.48) / 0.065)
    return {"forearm" + sfx: 1 - f * 0.6, "hand" + sfx: f * 0.6}


def cone(mb, base, direction, length, r0, r1, sides=5, weights=None):
    d = direction.normalized()
    up = Vector((0, 0, 1))
    if abs(d.dot(up)) > 0.95:
        up = Vector((0, 1, 0))
    bx = d.cross(up).normalized()
    by = d.cross(bx).normalized()
    rings = []
    for f, r in ((0.0, r0), (0.55, (r0 + r1) * 0.5), (1.0, r1)):
        c = base + d * (length * f)
        rings.append([c + bx * (math.cos(TAU * k / sides) * r)
                      + by * (math.sin(TAU * k / sides) * r) for k in range(sides)])
    tube(mb, rings, cap_start=True, cap_end=True, weights=[weights] * 3)


for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    u = Vector((side * ADIR.x, ADIR.y, ADIR.z)).normalized()
    v = Vector((0, 1, 0))
    n = u.cross(v).normalized()
    pivot = Vector((side * SHOULDER.x, SHOULDER.y, SHOULDER.z))

    rings, wl = [], []
    for t, r in ARM:
        rings.append(circle_ring(pivot + u * t, n, v, r, t=t))
        wl.append(arm_weights(t, sfx))
    ids = tube(mb, rings, weights=wl, cap_start=False, cap_end=True)
    mb.cap(ids[0], 0, flip=True, centre=pivot + u * (-0.045))   # rounded deltoid top

    # palm
    HAND = [(0.545, 0.038, 0.022), (0.560, 0.046, 0.024),
            (0.585, 0.050, 0.023), (0.605, 0.048, 0.020)]
    hrings, hw = [], []
    for t, rw, rt in HAND:
        c = pivot + u * t
        pts = []
        for k in range(8):
            a = math.pi / 8 + TAU * k / 8
            x, y = se_pt(a, rw, rt, 2.4)
            pts.append(c + n * x + v * y)
        hrings.append(pts)
        hw.append({"hand" + sfx: 1.0} if t > 0.55 else {"forearm" + sfx: 0.4,
                                                        "hand" + sfx: 0.6})
    tube(mb, hrings, weights=hw, cap_start=True, cap_end=True)

    # four fingers, fanned in the palm plane
    for off, length, spread in ((-0.030, 0.068, -0.16), (-0.010, 0.082, -0.05),
                                (0.011, 0.078, 0.05), (0.031, 0.062, 0.16)):
        base = pivot + u * 0.602 + n * off
        cone(mb, base, (u + n * spread).normalized(), length, 0.0085, 0.0055,
             5, {"hand" + sfx: 1.0})

    # thumb, on the body side of the palm
    base = pivot + u * 0.562 - n * 0.042 + v * 0.003
    cone(mb, base, (u * 0.62 - n * 0.78 + v * 0.04).normalized(), 0.060,
         0.0095, 0.006, 5, {"hand" + sfx: 1.0})

body = mb.finish("Body", col_char, MATS)

# ------------------------------------------------------------------ eyes
emb = MB()
for side in (-1, 1):
    xi, xo = side * 0.014, side * 0.056
    zc, h = 1.694, 0.0082
    tilt = math.radians(7.0) * side
    cxx = (xi + xo) / 2
    w = abs(xo - xi)
    raw = [
        (xi, zc),                                   # inner point
        (xi + side * w * 0.32, zc + h * 0.95),
        (xi + side * w * 0.78, zc + h),
        (xo, zc + h * 0.15),                        # outer point
        (xi + side * w * 0.78, zc - h),
        (xi + side * w * 0.32, zc - h * 0.95),
    ]
    quad = []
    for x, z in raw:
        dx, dz = x - cxx, z - zc
        quad.append(Vector((cxx + dx * math.cos(tilt) - dz * math.sin(tilt), -0.1012,
                            zc + dx * math.sin(tilt) + dz * math.cos(tilt))))
    if side < 0:
        quad = quad[::-1]
    r = emb.ring(quad, {"head": 1.0})
    for k in range(1, len(r) - 1):
        emb.face((r[0], r[k], r[k + 1]), 1)
eyes = emb.finish("Eyes", col_char, MATS)

for ob, slots in ((body, [BODY_HEX]), (eyes, [BODY_HEX, "#FFFFFF"])):
    ob.data.update()
    paint_faces(ob, slots)

tris = sum(len(p.vertices) - 2 for p in body.data.polygons)
print("BODY verts", len(body.data.vertices), "faces", len(body.data.polygons), "tris", tris)

# ------------------------------------------------------------------ studio
world = bpy.data.worlds.new("Studio")
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs[0].default_value = (*srgb("#EFE7D6"), 1.0)
bg.inputs[1].default_value = 0.5
scene.world = world

def add_light(name, kind, loc, energy, size=2.0, rot=(0, 0, 0), color="#FFFFFF"):
    ld = bpy.data.lights.new(name, kind)
    ld.energy = energy
    ld.color = srgb(color)
    if kind == "AREA":
        ld.size = size
    ob = bpy.data.objects.new(name, ld)
    ob.location = loc
    ob.rotation_euler = rot
    root.objects.link(ob)
    return ob

add_light("Key", "AREA", (2.2, -2.6, 3.0), 420, size=2.5,
          rot=(math.radians(52), 0, math.radians(40)), color="#FFF3E2")
add_light("Fill", "AREA", (-2.6, -2.2, 1.6), 150, size=3.0,
          rot=(math.radians(72), 0, math.radians(-50)), color="#E8F0FF")
add_light("Rim", "AREA", (0.8, 3.0, 2.6), 260, size=2.0,
          rot=(math.radians(-115), 0, math.radians(15)), color="#FFE9CC")

cam_data = bpy.data.cameras.new("Camera")
cam_data.lens = 85
cam = bpy.data.objects.new("Camera", cam_data)
cam.location = (0, -5.2, 1.05)
cam.rotation_euler = (math.radians(90), 0, 0)
root.objects.link(cam)
scene.camera = cam

try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except TypeError:
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        pass
scene.render.resolution_x = 1080
scene.render.resolution_y = 1350
print("ENGINE", scene.render.engine)