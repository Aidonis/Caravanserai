# -*- coding: utf-8 -*-
"""Terracotta robe, pointed hood, scarf, braided belt, leg wraps, sandals and trim bands."""
import os
import bpy, math
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
ASSETS = os.path.join(ROOT, "assets", "characters")
os.makedirs(ASSETS, exist_ok=True)

exec(compile(open(os.path.join(HERE, "lib_character.py"), encoding="utf-8").read(),
             "lib_character.py", "exec"))

root = bpy.data.collections["Caravanserai"]
col_out = bpy.data.collections.get("Outfit") or bpy.data.collections.new("Outfit")
if col_out.name not in [c.name for c in root.children]:
    root.children.link(col_out)

FRONT = -math.pi / 2
TAU = math.pi * 2

# ---------------------------------------------------------------- palette
# One matte cloth material; every garment colour rides in the 'Col' attribute.
M_CLOTH = vc_material("Mat_Cloth", rough=0.90)
HEX = {
    "robe": "#A9614B",
    "trim": "#D9C0A2",
    "lining": "#6B3428",
    "tunic": "#E3D2B4",
    "scarf": "#D3AE80",
    "rope": "#9A7444",
    "veil": "#0A0B0D",
    "leather": "#95704F",
    "pattern": "#FFFFFF",   # neutral multiplier; the band material samples the atlas
}

# ---------------------------------------------------------------- pattern texture
def make_pattern():
    W, H = 256, 80
    base = srgb("#C9A882")
    rust = srgb("#8E4A38")
    cream = srgb("#EFE2C8")
    img = bpy.data.images.get("TrimPattern")
    if img:
        return img
    img = bpy.data.images.new("TrimPattern", W, H, alpha=False)
    img.colorspace_settings.name = "sRGB"
    px = [0.0] * (W * H * 4)
    for y in range(H):
        v = y / (H - 1.0)
        for x in range(W):
            u = x / (W - 1.0)
            c = base
            if v < 0.10 or v > 0.90:
                c = rust                      # solid borders
            elif 0.10 <= v < 0.19 or 0.81 < v <= 0.90:
                c = cream if ((x // 8) % 2) == 0 else rust   # dashed inner line
            else:
                t = (u * 2.0) % 1.0
                tri = t if t < 0.5 else 1.0 - t              # 0..0.5
                centre = 0.24 + tri * 1.05                   # zigzag band
                if abs(v - centre) < 0.075:
                    c = rust
                elif abs(v - centre) < 0.105:
                    c = cream
            i = (y * W + x) * 4
            px[i:i + 3] = c
            px[i + 3] = 1.0
    img.pixels = px
    img.filepath_raw = os.path.join(ASSETS, "trim_pattern.png")
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img

PAT = make_pattern()
M_PAT = bpy.data.materials.get("Mat_TrimPattern")
if not M_PAT:
    M_PAT = bpy.data.materials.new("Mat_TrimPattern")
    M_PAT.use_nodes = True
    nt = M_PAT.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = PAT
    tex.interpolation = "Closest"
    tex.location = (-420, 240)
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.85
    M_PAT.diffuse_color = (*srgb("#C9A882"), 1.0)

# ---------------------------------------------------------------- helpers
def arc_rings(table, n, p=2.2, gap_key=4):
    out = []
    for row in table:
        z, rx, ry, cy = row[0], row[1], row[2], row[3]
        g = math.radians(row[gap_key] if len(row) > 4 else 0.0)
        out.append(arc_ring(n, rx, ry, z, FRONT + g, FRONT + TAU - g, p=p, cy=cy))
    return out

def band(mb, rx, ry, z0, z1, a0, a1, n=48, out=0.005, p=2.2, cy=0.0,
         repeats=9.0, weights=None, mat=0):
    """Pattern band riding just outside a garment surface, with UVs."""
    rows = []
    for z in (z0, z1):
        pts = [surf_point(rx, ry, z, a0 + (a1 - a0) * i / n, p=p, cy=cy, out=out)
               for i in range(n + 1)]
        rows.append(pts)
    uvs_lo = [((i / n) * repeats, 0.0) for i in range(n + 1)]
    uvs_hi = [((i / n) * repeats, 1.0) for i in range(n + 1)]
    lo = mb.ring_uv(rows[0], uvs_lo, weights)
    hi = mb.ring_uv(rows[1], uvs_hi, weights)
    for i in range(n):
        mb.face((lo[i], lo[i + 1], hi[i + 1], hi[i]), mat)

def sweep(mb, path, radius, sides, mat, weights, r_end=None, cap=True):
    rows, n = [], len(path)
    for i, p in enumerate(path):
        if i == 0:
            t = (path[1] - path[0]).normalized()
        elif i == n - 1:
            t = (path[-1] - path[-2]).normalized()
        else:
            t = (path[i + 1] - path[i - 1]).normalized()
        up = Vector((0, 0, 1))
        if abs(t.dot(up)) > 0.95:
            up = Vector((0, 1, 0))
        bx = t.cross(up).normalized()
        by = t.cross(bx).normalized()
        r = radius if r_end is None else lerp(radius, r_end, i / (n - 1))
        rows.append([p + bx * (math.cos(TAU * k / sides) * r) + by * (math.sin(TAU * k / sides) * r)
                     for k in range(sides)])
    ids = [mb.ring(r, weights) for r in rows]
    for a, b in zip(ids, ids[1:]):
        mb.bridge(a, b, mat, closed=True)
    if cap:
        mb.cap(ids[0], mat, flip=True)
        mb.cap(ids[-1], mat)
    return ids

def ribbon(mb, path, widths, thick, mat, weights, up=Vector((0, 0, 1))):
    rows, n = [], len(path)
    for i, p in enumerate(path):
        if i == 0:
            t = (path[1] - path[0]).normalized()
        elif i == n - 1:
            t = (path[-1] - path[-2]).normalized()
        else:
            t = (path[i + 1] - path[i - 1]).normalized()
        side = t.cross(up)
        if side.length < 1e-5:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        nrm = side.cross(t).normalized()
        w = widths[i] * 0.5
        rows.append([p + side * w + nrm * thick * 0.5,
                     p - side * w + nrm * thick * 0.5,
                     p - side * w - nrm * thick * 0.5,
                     p + side * w - nrm * thick * 0.5])
    ids = [mb.ring(r, weights) for r in rows]
    for a, b in zip(ids, ids[1:]):
        mb.bridge(a, b, mat, closed=True)
    mb.cap(ids[0], mat, flip=True)
    mb.cap(ids[-1], mat)

# ---------------------------------------------------------------- robe
NR = 40
ROBE = [
    (0.420, 0.268, 0.240, 0.016, 13.0),
    (0.490, 0.263, 0.234, 0.015, 13.0),
    (0.600, 0.253, 0.223, 0.012, 12.0),
    (0.780, 0.240, 0.210, 0.010, 10.0),
    (0.950, 0.232, 0.201, 0.006, 8.0),
    (1.050, 0.222, 0.192, 0.002, 6.0),
    (1.105, 0.212, 0.184, 0.000, 5.0),
    (1.180, 0.218, 0.192, -0.002, 7.0),
    (1.270, 0.228, 0.202, -0.006, 11.0),
    (1.360, 0.236, 0.208, -0.008, 15.0),
    (1.418, 0.236, 0.208, -0.006, 18.0),
    (1.452, 0.220, 0.196, -0.004, 20.0),
    (1.490, 0.198, 0.176, 0.000, 22.0),
    (1.512, 0.154, 0.148, 0.000, 24.0),
]
W_ROBE = [
    {"hips": 1.0}, {"hips": 1.0}, {"hips": 1.0},
    {"hips": 0.85, "spine": 0.15},
    {"hips": 0.2, "spine": 0.8},
    {"spine": 1.0}, {"spine": 1.0},
    {"spine": 0.55, "chest": 0.45},
    {"chest": 1.0}, {"chest": 1.0},
    {"chest": 0.9, "neck": 0.1}, {"chest": 0.8, "neck": 0.2},
    {"chest": 0.7, "neck": 0.3}, {"chest": 0.6, "neck": 0.4},
]
rings = arc_rings(ROBE, NR)
mb = MB()
idx = [mb.ring(r, W_ROBE[i]) for i, r in enumerate(rings)]
last = len(idx) - 1
for k in range(last):
    for i in range(len(idx[k]) - 1):
        mat = 1 if i in (0, len(idx[k]) - 2) else 0     # light edge on the opening
        mb.face((idx[k][i], idx[k][i + 1], idx[k + 1][i + 1], idx[k + 1][i]), mat)
robe = mb.finish("Robe", col_out, [M_CLOTH, M_CLOTH, M_CLOTH])
solid = robe.modifiers.new("Thickness", "SOLIDIFY")
solid.thickness = 0.012
solid.offset = 0.0
solid.use_even_offset = True
solid.material_offset = 2
solid.material_offset_rim = 2
bpy.context.view_layer.objects.active = robe
bpy.ops.object.modifier_apply(modifier=solid.name)
paint_faces(robe, [HEX["robe"], HEX["trim"], HEX["lining"]])

# ---------------------------------------------------------------- under tunic
TUNIC = [
    (0.280, 0.254, 0.226, 0.014, 0.6),
    (0.360, 0.249, 0.221, 0.014, 0.6),
    (0.430, 0.242, 0.214, 0.012, 0.6),
    (0.560, 0.232, 0.204, 0.010, 0.6),
    (0.760, 0.225, 0.197, 0.008, 0.6),
    (0.950, 0.218, 0.190, 0.006, 0.6),
    (1.050, 0.210, 0.182, 0.002, 0.6),
    (1.105, 0.200, 0.174, 0.000, 0.6),
    (1.180, 0.206, 0.181, -0.002, 0.0),
    (1.270, 0.216, 0.191, -0.006, 0.0),
    (1.360, 0.224, 0.197, -0.008, 0.0),
    (1.418, 0.231, 0.200, -0.006, 0.0),
    (1.460, 0.204, 0.178, -0.002, 0.0),
    (1.492, 0.150, 0.146, 0.000, 0.0),
]
W_TUNIC = [
    {"hips": 1.0}, {"hips": 1.0}, {"hips": 0.9, "spine": 0.1},
    {"hips": 0.6, "spine": 0.4}, {"hips": 0.2, "spine": 0.8},
    {"spine": 1.0}, {"spine": 1.0}, {"spine": 1.0},
    {"spine": 0.6, "chest": 0.4}, {"chest": 1.0}, {"chest": 1.0},
    {"chest": 0.9, "neck": 0.1}, {"chest": 0.8, "neck": 0.2},
    {"chest": 0.7, "neck": 0.3},
]
tm = MB()
trings = arc_rings(TUNIC, 32)
tidx = [tm.ring(r, W_TUNIC[i]) for i, r in enumerate(trings)]
for k in range(len(tidx) - 1):
    for i in range(len(tidx[k]) - 1):
        tm.face((tidx[k][i], tidx[k][i + 1], tidx[k + 1][i + 1], tidx[k + 1][i]), 0)
tunic = tm.finish("Tunic", col_out, [M_CLOTH])
t3 = tunic.modifiers.new("Thickness", "SOLIDIFY")
t3.thickness = 0.009
t3.offset = 0.0
bpy.context.view_layer.objects.active = tunic
bpy.ops.object.modifier_apply(modifier=t3.name)
paint_faces(tunic, [HEX["tunic"]])

# ---------------------------------------------------------------- sleeves
A = 33.0 * math.pi / 180.0
ADIR = Vector((math.sin(A), 0.0, -math.cos(A)))
PIVOT = Vector((0.205, 0.0, 1.440))
SLEEVE = [
    (-0.085, 0.034, 0.000),   # raglan top, tucked under collar/hood
    (-0.062, 0.052, 0.000),
    (-0.038, 0.070, 0.000),
    (-0.014, 0.084, 0.000),
    (0.012, 0.090, 0.008),
    (0.060, 0.096, 0.016),
    (0.130, 0.102, 0.034),
    (0.200, 0.110, 0.054),
    (0.255, 0.118, 0.072),
    (0.300, 0.124, 0.086),
    (0.335, 0.129, 0.098),
]
sleeves = MB()
for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    u = Vector((side * ADIR.x, ADIR.y, ADIR.z)).normalized()
    v = Vector((0, 1, 0))
    n = u.cross(v).normalized()
    pivot = Vector((side * PIVOT.x, PIVOT.y, PIVOT.z))
    rows, wl = [], []
    for si, (t, r, droop) in enumerate(SLEEVE):
        c = pivot + u * t - Vector((0.0, 0.0, droop))
        rn = r * (0.92 if si == 0 else 1.0)
        if si == 0:
            c = c - n * 0.006
        pts = [c + n * (math.cos(math.pi / 12 + TAU * i / 12) * rn * 1.02)
               + v * (math.sin(math.pi / 12 + TAU * i / 12) * r) for i in range(12)]
        rows.append(pts)
        if t < -0.05:
            wl.append({"chest": 0.30, "shoulder" + sfx: 0.70})
        elif t < -0.025:
            wl.append({"shoulder" + sfx: 0.80, "upper_arm" + sfx: 0.20})
        elif t < 0.02:
            wl.append({"shoulder" + sfx: 0.50, "upper_arm" + sfx: 0.50})
        elif t < 0.20:
            wl.append({"upper_arm" + sfx: 1.0})
        elif t < 0.30:
            f = (t - 0.20) / 0.10
            wl.append({"upper_arm" + sfx: 1 - f, "forearm" + sfx: f})
        else:
            wl.append({"forearm" + sfx: 1.0})
    ids = [sleeves.ring(r, w) for r, w in zip(rows, wl)]
    sleeves.cap(ids[0], 0, flip=True, centre=pivot + u * -0.108)   # rounded peak, not a disc
    for k in range(len(ids) - 1):
        sleeves.bridge(ids[k], ids[k + 1], 0, closed=True)
slv = sleeves.finish("Sleeves", col_out, [M_CLOTH, M_CLOTH, M_CLOTH])
s2 = slv.modifiers.new("Thickness", "SOLIDIFY")
s2.thickness = 0.011
s2.offset = 0.0
s2.use_even_offset = True
s2.material_offset = 2
s2.material_offset_rim = 2
bpy.context.view_layer.objects.active = slv
bpy.ops.object.modifier_apply(modifier=s2.name)
paint_faces(slv, [HEX["robe"], HEX["robe"], HEX["lining"]])

# ---------------------------------------------------------------- hood + veil
HOOD = [
    (1.405, 0.214, 0.186, 0.014, 62.0),   # hem tucked inside the robe
    (1.470, 0.190, 0.190, 0.018, 58.0),
    (1.545, 0.172, 0.180, 0.020, 53.0),
    (1.620, 0.158, 0.172, 0.020, 48.0),
    (1.695, 0.148, 0.166, 0.016, 42.0),
    (1.760, 0.138, 0.158, 0.012, 36.0),
    (1.812, 0.122, 0.146, 0.010, 28.0),
    (1.852, 0.100, 0.124, 0.012, 20.0),
    (1.880, 0.070, 0.096, 0.020, 12.0),
    (1.900, 0.028, 0.050, 0.032, 5.0),
]
W_HOOD = [
    {"chest": 0.2, "neck": 0.7, "head": 0.1},
    {"neck": 0.55, "head": 0.45}, {"neck": 0.2, "head": 0.8},
    {"head": 1.0}, {"head": 1.0}, {"head": 1.0}, {"head": 1.0}, {"head": 1.0},
    {"head": 1.0}, {"head": 1.0},
]
hm = MB()
hr = []
for i, (z, rx, ry, cy, gap) in enumerate(HOOD):
    g = math.radians(gap)
    hr.append(hm.ring(arc_ring(26, rx, ry, z, FRONT + g, FRONT + TAU - g, p=2.1, cy=cy),
                      W_HOOD[i]))
for k in range(len(hr) - 1):
    hm.bridge(hr[k], hr[k + 1], 0, closed=False)
hm.cap(hr[-1], 0)          # close the peak: the last arc would otherwise be a hole
hood = hm.finish("Hood", col_out, [M_CLOTH, M_CLOTH])
h2 = hood.modifiers.new("Thickness", "SOLIDIFY")
h2.thickness = 0.013
h2.offset = 0.0
h2.use_even_offset = True
h2.material_offset = 1
h2.material_offset_rim = 1
bpy.context.view_layer.objects.active = hood
bpy.ops.object.modifier_apply(modifier=h2.name)
paint_faces(hood, [HEX["robe"], HEX["lining"]])

# dark veil: the face is a void, only the eye slits glow
VEIL = [
    (1.500, 0.101, 0.112, 0.004),
    (1.600, 0.101, 0.112, 0.004),
    (1.700, 0.100, 0.112, 0.004),
    (1.780, 0.092, 0.104, 0.004),
    (1.845, 0.066, 0.079, 0.004),
    (1.875, 0.028, 0.039, 0.004),
]
vm = MB()
vrings = arc_rings(VEIL, 20, p=3.0)
vi = [vm.ring(r, {"head": 1.0}) for r in vrings]
for k in range(len(vi) - 1):
    vm.bridge(vi[k], vi[k + 1], 0, closed=True)
vm.cap(vi[0], 0, flip=True)
vm.cap(vi[-1], 0)
# eye slits belong on the veil as well as on the bare head
M_EYE = bpy.data.materials.get("Mat_EyeGlow")
for side in (-1, 1):
    xi, xo = side * 0.014, side * 0.056
    zc, h = 1.694, 0.0082
    tilt = math.radians(7.0) * side
    cxx = (xi + xo) / 2
    w = abs(xo - xi)
    raw = [
        (xi, zc),
        (xi + side * w * 0.32, zc + h * 0.95),
        (xi + side * w * 0.78, zc + h),
        (xo, zc + h * 0.15),
        (xi + side * w * 0.78, zc - h),
        (xi + side * w * 0.32, zc - h * 0.95),
    ]
    quad = []
    for x, z in raw:
        dx, dz = x - cxx, z - zc
        quad.append(Vector((cxx + dx * math.cos(tilt) - dz * math.sin(tilt), -0.1085,
                            zc + dx * math.sin(tilt) + dz * math.cos(tilt))))
    if side < 0:
        quad = quad[::-1]
    r = vm.ring(quad, {"head": 1.0})
    for k in range(1, len(r) - 1):
        vm.face((r[0], r[k], r[k + 1]), 1)
veil = vm.finish("Veil", col_out, [M_CLOTH, M_EYE])
paint_faces(veil, [HEX["veil"], "#FFFFFF"])

# ---------------------------------------------------------------- scarf
sm = MB()
W_SCARF = {"neck": 0.55, "chest": 0.45}

def back_scale(a):
    """Keep the back of the scarf tucked under the hood."""
    return 1.0 if math.sin(a) < 0 else 0.82

def scarf_roll(mb, zc, rx, ry, dip, radius, weights, phase=0.0, steps=34, mat=0):
    path = []
    for i in range(steps + 1):
        a = phase + TAU * i / steps
        f = max(0.0, -math.sin(a)) ** 1.3
        bs = back_scale(a)
        path.append(Vector((math.cos(a) * rx * bs,
                            math.sin(a) * ry * bs,
                            zc - dip * f)))
    sweep(mb, path, radius, 7, mat, weights, cap=False)

# two wraps of scarf around the neck, resting on the robe collar
scarf_roll(sm, 1.556, 0.136, 0.132, 0.028, 0.043, W_SCARF, 0.00)
scarf_roll(sm, 1.514, 0.158, 0.152, 0.042, 0.040, W_SCARF, 0.62)

# hanging tail at the front
tail = [
    Vector((-0.112, -0.150, 1.505)),
    Vector((-0.126, -0.190, 1.430)),
    Vector((-0.142, -0.214, 1.340)),
    Vector((-0.154, -0.226, 1.230)),
    Vector((-0.161, -0.230, 1.110)),
    Vector((-0.163, -0.226, 0.990)),
    Vector((-0.162, -0.218, 0.870)),
    Vector((-0.158, -0.210, 0.780)),
]
ribbon(sm, tail, [0.058, 0.064, 0.069, 0.072, 0.074, 0.074, 0.071, 0.066], 0.012,
       0, {"chest": 0.6, "spine": 0.3, "hips": 0.1}, up=Vector((0, 1, 0)))
# shorter tail at the back
tail_b = [
    Vector((0.104, 0.158, 1.430)),
    Vector((0.116, 0.180, 1.330)),
    Vector((0.124, 0.188, 1.220)),
    Vector((0.128, 0.190, 1.110)),
]
ribbon(sm, tail_b, [0.058, 0.066, 0.068, 0.062], 0.012,
       0, {"chest": 0.6, "spine": 0.35, "hips": 0.05}, up=Vector((0, 1, 0)))
scarf = sm.finish("Scarf", col_out, [M_CLOTH])
paint_faces(scarf, [HEX["scarf"]])

# ---------------------------------------------------------------- belt (braid)
bm = MB()
W_BELT = {"hips": 1.0}
for strand in range(3):
    path = []
    steps = 40
    phase = TAU * strand / 3.0
    for i in range(steps + 1):
        a = TAU * i / steps
        z = 1.100 + 0.013 * math.sin(3.0 * a + phase)
        path.append(Vector((math.cos(a) * 0.216, math.sin(a) * 0.189 - 0.004, z)))
    sweep(bm, path, 0.0135, 4, 0, W_BELT)
# knot + hanging ends
sphere(bm, Vector((-0.020, -0.196, 1.088)), 0.028, mat=0, subdiv=1,
       scale=(1.25, 1.0, 1.15), weights=W_BELT)
for x0, sway in ((-0.038, -0.018), (-0.004, 0.022)):
    path = [Vector((x0 + sway * (i / 6.0) ** 1.5 + math.sin(i * 0.9) * 0.005,
                    -0.196 - 0.004 * i / 6.0,
                    1.078 - 0.022 * i)) for i in range(7)]
    sweep(bm, path, 0.0125, 5, 0, W_BELT, r_end=0.008)
    sphere(bm, path[3], 0.016, mat=0, subdiv=1, weights=W_BELT)
    sphere(bm, path[-1], 0.013, mat=0, subdiv=1, weights=W_BELT)
belt = bm.finish("Belt", col_out, [M_CLOTH])
paint_faces(belt, [HEX["rope"]])

# ---------------------------------------------------------------- leg wraps
lw = MB()
for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    # radii sit ~6-8 mm proud of the mannequin's calf at the same height,
    # otherwise the wraps end up inside the leg (the calf widens to 0.080)
    WRAP = [
        (0.078, 0.043, 0.045, "shin"),
        (0.105, 0.043, 0.045, "shin"),
        (0.170, 0.047, 0.050, "shin"),
        (0.240, 0.054, 0.058, "shin"),
        (0.310, 0.066, 0.071, "shin"),
        (0.380, 0.081, 0.087, "shin"),
        (0.440, 0.076, 0.082, "shin"),
        (0.470, 0.071, 0.076, "shin"),
    ]
    rows, wl = [], []
    for z, rx, ry, bone in WRAP:
        pts = se_ring(10, rx, ry, z, 2.2, side * 0.088, -0.002, math.pi / 10)
        rows.append(pts)
        if z < 0.11:
            wl.append({bone + sfx: 0.55, "foot" + sfx: 0.45})
        elif z < 0.14:
            wl.append({bone + sfx: 0.8, "foot" + sfx: 0.2})
        elif z > 0.44:
            wl.append({bone + sfx: 0.75, "thigh" + sfx: 0.25})
        else:
            wl.append({bone + sfx: 1.0})
    tube(lw, rows, weights=wl, cap_start=True, cap_end=True)
wraps = lw.finish("LegWraps", col_out, [M_CLOTH])
paint_faces(wraps, [HEX["tunic"]])

# ---------------------------------------------------------------- sandals
sd = MB()
for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    sole = []
    for y, hw in ((0.066, 0.040), (0.005, 0.049), (-0.060, 0.050), (-0.120, 0.046), (-0.172, 0.036)):
        pts = []
        for i in range(8):
            t = math.pi / 8 + TAU * i / 8
            c, s = math.cos(t), math.sin(t)
            x = hw * math.copysign(abs(c) ** (2 / 3.0), c)
            zz = 0.009 * math.copysign(abs(s) ** (2 / 3.0), s)
            pts.append(Vector((side * 0.088 + x, y, 0.0095 + zz)))
        sole.append(pts)
    tube(sd, sole, weights=[{"foot" + sfx: 0.8, "toe" + sfx: 0.2}] * len(sole),
         cap_start=True, cap_end=True)
    # straps
    for y, rr, zt in ((-0.005, 0.050, 0.098), (-0.078, 0.048, 0.072), (-0.132, 0.040, 0.048)):
        path = []
        for i in range(11):
            f = i / 10.0
            ang = math.pi * f
            path.append(Vector((side * 0.088 + math.cos(ang) * rr,
                                y - 0.006 * math.sin(ang),
                                0.016 + math.sin(ang) * zt)))
        sweep(sd, path, 0.0075, 4, 0, {"foot" + sfx: 0.7, "toe" + sfx: 0.3}, cap=True)
sandals = sd.finish("Sandals", col_out, [M_CLOTH])
paint_faces(sandals, [HEX["leather"]])

# ---------------------------------------------------------------- pattern bands
bm2 = MB()
W_BAND = {"hips": 1.0}
g = math.radians(13.0)
band(bm2, 0.268, 0.240, 0.427, 0.492, FRONT + g, FRONT + TAU - g, n=60, out=0.006,
     cy=0.016, repeats=10.0, weights=W_BAND, mat=0)
# tunic hem band
g2 = math.radians(6.0)
band(bm2, 0.254, 0.226, 0.300, 0.352, FRONT + g2, FRONT + TAU - g2, n=48, out=0.005,
     cy=0.014, repeats=9.0, weights=W_BAND, mat=0)
# sleeve cuffs
for side in (-1, 1):
    sfx = ".L" if side > 0 else ".R"
    u = Vector((side * ADIR.x, ADIR.y, ADIR.z)).normalized()
    v = Vector((0, 1, 0))
    n = u.cross(v).normalized()
    pivot = Vector((side * PIVOT.x, PIVOT.y, PIVOT.z))
    for t, r, droop in ((0.298, 0.1265, 0.0855),):
        c = pivot + u * t - Vector((0.0, 0.0, droop))
        rowlo, rowhi, uvlo, uvhi = [], [], [], []
        for i in range(13):
            a = math.pi / 12 + TAU * i / 12
            d = n * (math.cos(a) * (r + 0.004) * 1.02) + v * (math.sin(a) * (r + 0.004))
            rowlo.append(c + d - u * 0.048)
            rowhi.append(c + d + u * 0.010)
            uvlo.append((i / 12.0 * 3.0, 0.0))
            uvhi.append((i / 12.0 * 3.0, 1.0))
        lo = bm2.ring_uv(rowlo, uvlo, {"forearm" + sfx: 1.0})
        hi = bm2.ring_uv(rowhi, uvhi, {"forearm" + sfx: 1.0})
        for i in range(12):
            bm2.face((lo[i], lo[(i + 1) % 12], hi[(i + 1) % 12], hi[i]), 0)
bands = bm2.finish("TrimBands", col_out, [M_PAT])
paint_faces(bands, [HEX["pattern"]])

# ---------------------------------------------------------------- skirt weights
def skirt_weights(ob, top=0.95, bottom=0.28, max_thigh=0.55):
    groups = {n: (ob.vertex_groups.get(n) or ob.vertex_groups.new(name=n))
              for n in ("hips", "thigh.L", "thigh.R")}
    for v in ob.data.vertices:
        z, x = v.co.z, v.co.x
        if z > top:
            continue
        f = max(0.0, min(1.0, (top - z) / (top - bottom)))
        thigh = max_thigh * f
        side = max(0.0, min(1.0, 0.5 + x / 0.34))
        for g_ in ob.vertex_groups:
            g_.remove([v.index])
        groups["hips"].add([v.index], 1.0 - thigh, "REPLACE")
        if thigh * side > 1e-4:
            groups["thigh.L"].add([v.index], thigh * side, "REPLACE")
        if thigh * (1 - side) > 1e-4:
            groups["thigh.R"].add([v.index], thigh * (1 - side), "REPLACE")

skirt_weights(robe)
skirt_weights(tunic, bottom=0.28)

print("MATERIALS", [m.name for m in (M_CLOTH, M_PAT)])
print("PARTS", [(o.name, sum(len(p.vertices) - 2 for p in o.data.polygons))
                for o in (robe, tunic, slv, hood, scarf, belt, wraps, sandals, veil, bands)])
print("TOTAL OUTFIT TRIS", sum(sum(len(p.vertices) - 2 for p in o.data.polygons)
                              for o in (robe, tunic, slv, hood, scarf, belt, wraps, sandals, veil, bands)))
