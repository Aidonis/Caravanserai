# -*- coding: utf-8 -*-
"""Shared helpers for the Caravanserai low-poly character."""
import bpy, bmesh, math
from mathutils import Vector, Matrix, Quaternion

TAU = math.pi * 2


# ---------------------------------------------------------------- colour utils
def srgb(hexstr):
    h = hexstr.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    return tuple((v / 12.92) if v <= 0.04045 else (((v + 0.055) / 1.055) ** 2.4) for v in c)


def hex01(hexstr):
    h = hexstr.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def vc_material(name, rough=0.9, metal=0.0):
    """Matte material whose albedo comes from the 'Col' vertex colour attribute."""
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)  # white factor: COLOR_0 shows through
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    vc = next((n for n in nt.nodes if n.type == "VERTEX_COLOR"), None)
    if vc is None:
        vc = nt.nodes.new("ShaderNodeVertexColor")
        vc.location = (-320, 260)
    vc.layer_name = "Col"
    nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    mat.diffuse_color = (0.5, 0.5, 0.5, 1.0)
    mat.roughness = rough
    mat.metallic = metal
    return mat


def material(name, hexcol, rough=0.7, metal=0.0, emit=None, emit_strength=0.0, alpha=1.0):
    mat = bpy.data.materials.get(name)
    if mat and mat.use_nodes:
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (*srgb(hexcol), 1.0)
        bsdf.inputs["Roughness"].default_value = rough
        bsdf.inputs["Metallic"].default_value = metal
        if emit:
            bsdf.inputs["Emission Color"].default_value = (*srgb(emit), 1.0)
            bsdf.inputs["Emission Strength"].default_value = emit_strength
        mat.diffuse_color = (*srgb(hexcol), 1.0)
        mat.roughness = rough
        mat.metallic = metal
        return mat
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (*srgb(hexcol), 1.0)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = (*srgb(emit), 1.0)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    mat.diffuse_color = (*srgb(hexcol), 1.0)   # solid-mode viewport colour
    mat.roughness = rough
    mat.metallic = metal
    return mat


# ---------------------------------------------------------------- mesh builder
class MB:
    """Accumulates verts / faces / per-face material slot / per-vertex weights."""

    def __init__(self):
        self.v = []
        self.f = []
        self.m = []
        self.w = []
        self.smooth = []
        self.uv = []

    def ring_uv(self, pts, uvs, weights=None):
        i = len(self.v)
        for p, t in zip(pts, uvs):
            self.v.append(tuple(p))
            self.w.append(dict(weights or {}))
            self.uv.append(tuple(t))
        return list(range(i, i + len(pts)))

    def ring(self, pts, weights=None):
        i = len(self.v)
        for p in pts:
            self.v.append(tuple(p))
            self.w.append(dict(weights or {}))
            self.uv.append(None)
        return list(range(i, i + len(pts)))

    def face(self, idx, mat=0, smooth=False):
        self.f.append(tuple(idx))
        self.m.append(mat)
        self.smooth.append(smooth)

    def bridge(self, a, b, mat=0, closed=True, flip=False):
        n = len(a)
        rng = range(n) if closed else range(n - 1)
        for i in rng:
            j = (i + 1) % n
            q = (a[i], a[j], b[j], b[i])
            self.face(q[::-1] if flip else q, mat)

    def cap(self, ring, mat=0, flip=False, centre=None, weights=None):
        if centre is None:
            centre = Vector((0, 0, 0))
            for i in ring:
                centre += Vector(self.v[i])
            centre /= len(ring)
        w = weights if weights is not None else (dict(self.w[ring[0]]) if ring else {})
        c = self.ring([centre], w)
        n = len(ring)
        for i in range(n):
            j = (i + 1) % n
            t = (ring[i], ring[j], c[0])
            self.face(t[::-1] if flip else t, mat)
        return c

    def finish(self, name, coll, mats, smooth=False):
        me = bpy.data.meshes.new(name)
        me.from_pydata(self.v, [], self.f)
        me.validate(verbose=False)
        me.update()
        ob = bpy.data.objects.new(name, me)
        coll.objects.link(ob)
        for m in mats:
            me.materials.append(m)
        for i, p in enumerate(me.polygons):
            p.material_index = min(self.m[i], len(mats) - 1)
            p.use_smooth = self.smooth[i] if i < len(self.smooth) else smooth
        if any(u is not None for u in self.uv):
            uvl = me.uv_layers.new(name="UVMap")
            for loop in me.loops:
                t = self.uv[loop.vertex_index] if loop.vertex_index < len(self.uv) else None
                uvl.data[loop.index].uv = t if t else (0.0, 0.0)
        # vertex groups
        groups = {}
        for vi, wd in enumerate(self.w):
            for bone, w in wd.items():
                if w <= 0:
                    continue
                if bone not in groups:
                    groups[bone] = ob.vertex_groups.new(name=bone)
                groups[bone].add([vi], w, "REPLACE")
        return ob


# ---------------------------------------------------------------- vertex colours
def paint_faces(ob, slot_colors):
    """Write one sRGB albedo per material slot into the CORNER colour attribute 'Col'.

    Slot colours are authored as hex; solidify keeps the slot index for the inner shell
    and rim, so lining / trim colours survive the modifier.
    """
    me = ob.data
    attr = me.color_attributes.get("Col")
    if attr is None:
        attr = me.color_attributes.new(name="Col", type="BYTE_COLOR", domain="CORNER")
    n = len(slot_colors)
    for poly in me.polygons:
        rgb = hex01(slot_colors[min(poly.material_index, n - 1)])
        for li in poly.loop_indices:
            attr.data[li].color_srgb = (rgb[0], rgb[1], rgb[2], 1.0)
    ensure_col(me)
    return attr


def ensure_col(me):
    """Make 'Col' the active + render colour attribute."""
    idx = me.color_attributes.find("Col")
    if idx < 0:
        return None
    me.color_attributes.active_color_index = idx
    me.color_attributes.render_color_index = idx
    return me.color_attributes[idx]


def dedupe_materials(ob):
    """Collapse repeated slots that point at the same material (solidify duplicates)."""
    me = ob.data
    by_name, order, remap = {}, [], []
    for m in me.materials:
        key = m.name if m else ""
        if key not in by_name:
            by_name[key] = len(order)
            order.append(m)
        remap.append(by_name[key])
    old = [poly.material_index for poly in me.polygons]
    me.materials.clear()          # clearing resets poly indices, so restore from 'old'
    for m in order:
        me.materials.append(m)
    for poly, oi in zip(me.polygons, old):
        poly.material_index = remap[oi]
    return [m.name for m in order]


# ---------------------------------------------------------------- shading
def smooth_by_angle(ob, deg=60.0):
    """Smooth every face, marking edges sharper than deg; authored sharp edges kept."""
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    try:
        res = bpy.ops.object.shade_smooth_by_angle(angle=math.radians(deg),
                                                   keep_sharp_edges=True)
    except (AttributeError, RuntimeError):
        res = {"CANCELLED"}
    if res != {"FINISHED"}:
        for poly in ob.data.polygons:
            poly.use_smooth = True
        ob.data.set_sharp_from_angle(angle=math.radians(deg))
    return res


def bake_vertex_ao(ob, samples=16, distance=0.30, strength=0.55, floor=0.45, bias=0.003):
    """Cheap hemispherical AO per vertex against the object's own surface."""
    from mathutils.bvhtree import BVHTree
    deps = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(ob, deps)
    me = ob.data
    nmat = ob.matrix_world.to_3x3().normalized()
    up = Vector((0.0, 0.0, 1.0))
    dirs = []
    for i in range(samples):
        z = (i + 0.5) / samples                       # stratified hemisphere, z = cos(theta)
        r = math.sqrt(max(0.0, 1.0 - z * z))
        phi = i * 2.399963229728653                   # golden angle
        dirs.append(Vector((math.cos(phi) * r, math.sin(phi) * r, z)))
    ao = []
    for v in me.vertices:
        n = (nmat @ v.normal).normalized()
        origin = ob.matrix_world @ v.co + n * bias
        rot = up.rotation_difference(n)
        hits = 0
        for d in dirs:
            if bvh.ray_cast(origin, rot @ d, distance)[0] is not None:
                hits += 1
        ao.append(max(floor, 1.0 - strength * hits / float(samples)))
    return ao


def multiply_vertex_ao(ob, ao):
    """Multiply baked AO into Col in linear space; textured pattern faces are exempt."""
    me = ob.data
    attr = me.color_attributes.get("Col")
    if attr is None:
        return
    skip = {i for i, m in enumerate(me.materials) if m and "Pattern" in m.name}
    for poly in me.polygons:
        if poly.material_index in skip:
            continue
        for li in poly.loop_indices:
            m = ao[me.loops[li].vertex_index]
            c = attr.data[li].color
            attr.data[li].color = (c[0] * m, c[1] * m, c[2] * m, 1.0)


# ---------------------------------------------------------------- ring makers
def se_ring(n, rx, ry, z=0.0, p=2.0, cx=0.0, cy=0.0, rot=0.0):
    """Superellipse ring, CCW seen from +Z. p=2 ellipse, higher = boxier."""
    pts = []
    e = 2.0 / p
    for i in range(n):
        t = rot + TAU * i / n
        c, s = math.cos(t), math.sin(t)
        x = rx * math.copysign(abs(c) ** e, c)
        y = ry * math.copysign(abs(s) ** e, s)
        pts.append(Vector((cx + x, cy + y, z)))
    return pts


def arc_ring(n, rx, ry, z=0.0, a0=0.0, a1=TAU, p=2.0, cx=0.0, cy=0.0):
    """Open arc of a superellipse from angle a0 to a1 (radians), n points."""
    pts = []
    e = 2.0 / p
    for i in range(n):
        t = a0 + (a1 - a0) * (i / (n - 1))
        c, s = math.cos(t), math.sin(t)
        x = rx * math.copysign(abs(c) ** e, c)
        y = ry * math.copysign(abs(s) ** e, s)
        pts.append(Vector((cx + x, cy + y, z)))
    return pts


def lerp(a, b, t):
    return a + (b - a) * t


def ring_at(sections, n, p=2.0, rot=0.0, cy_shift=0.0):
    """sections: list of (z, rx, ry[, cy]) -> list of rings."""
    out = []
    for s in sections:
        z, rx, ry = s[0], s[1], s[2]
        cy = s[3] if len(s) > 3 else 0.0
        out.append(se_ring(n, rx, ry, z, p, 0.0, cy + cy_shift, rot))
    return out


def weights_for(t, stops):
    """stops: [(t0, {bone:w,...}), ...] sorted; blends linearly between stops."""
    if t <= stops[0][0]:
        return dict(stops[0][1])
    if t >= stops[-1][0]:
        return dict(stops[-1][1])
    for (t0, w0), (t1, w1) in zip(stops, stops[1:]):
        if t0 <= t <= t1:
            f = 0.0 if t1 == t0 else (t - t0) / (t1 - t0)
            keys = set(w0) | set(w1)
            return {k: lerp(w0.get(k, 0.0), w1.get(k, 0.0), f) for k in keys}
    return dict(stops[-1][1])


def tube(mb, rings, mat=0, closed=True, cap_start=False, cap_end=False,
         weights=None, flip=False):
    """rings: list of point lists. weights: list of dicts, one per ring."""
    idx = []
    for i, r in enumerate(rings):
        w = weights[i] if weights else None
        idx.append(mb.ring(r, w))
    for a, b in zip(idx, idx[1:]):
        mb.bridge(a, b, mat, closed=closed, flip=flip)
    if cap_start:
        mb.cap(idx[0], mat, flip=not flip)
    if cap_end:
        mb.cap(idx[-1], mat, flip=flip)
    return idx


def sphere(mb, centre, radius, mat=0, subdiv=1, scale=(1, 1, 1), weights=None, rot=None):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=radius)
    verts = []
    for v in bm.verts:
        p = Vector(v.co)
        p = Vector((p.x * scale[0], p.y * scale[1], p.z * scale[2]))
        if rot:
            p = rot @ p
        verts.append((p.x + centre[0], p.y + centre[1], p.z + centre[2]))
    bm.free()
    base = len(mb.v)
    for p in verts:
        mb.v.append(tuple(p))
        mb.w.append(dict(weights or {}))
        mb.uv.append(None)
    faces = []
    # rebuild icosphere faces from a fresh bmesh (indices match creation order)
    bm2 = bmesh.new()
    bmesh.ops.create_icosphere(bm2, subdivisions=subdiv, radius=radius)
    bm2.verts.ensure_lookup_table()
    for f in bm2.faces:
        faces.append([v.index for v in f.verts])
    bm2.free()
    for f in faces:
        mb.face([base + i for i in f], mat)
    return base


def clear_scene():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for coll in list(bpy.data.collections):
        bpy.data.collections.remove(coll)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


def surf_point(rx, ry, z, ang, p=2.2, cy=0.0, cx=0.0, out=0.0, nrm=None):
    """Point on a superellipse ring, optionally offset outward along the ring normal."""
    e = 2.0 / p
    c, s = math.cos(ang), math.sin(ang)
    x = rx * math.copysign(abs(c) ** e, c)
    y = ry * math.copysign(abs(s) ** e, s)
    if out:
        n = Vector((x / max(rx, 1e-6), y / max(ry, 1e-6), 0.0))
        if n.length > 1e-6:
            n.normalize()
            x += n.x * out
            y += n.y * out
    return Vector((cx + x, cy + y, z))


def cleanup_mesh(ob, weld=1e-5):
    """Weld duplicates, drop degenerates/loose bits, orient closed islands outward."""
    import bmesh as _bm
    me = ob.data
    bm = _bm.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    _bm.ops.remove_doubles(bm, verts=bm.verts[:], dist=weld)
    _bm.ops.dissolve_degenerate(bm, dist=weld, edges=bm.edges[:])
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        _bm.ops.delete(bm, geom=loose, context="VERTS")
    bm.faces.ensure_lookup_table()
    seen = set()
    fixed = 0
    for f in bm.faces:
        if f.index in seen:
            continue
        stack, island = [f], []
        while stack:
            g = stack.pop()
            if g.index in seen:
                continue
            seen.add(g.index)
            island.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h.index not in seen:
                        stack.append(h)
        if any(len(e.link_faces) == 1 for g in island for e in g.edges):
            continue                      # open shell: leave the authored winding
        _bm.ops.recalc_face_normals(bm, faces=island)
        fixed += 1
    bm.to_mesh(me)
    bm.free()
    me.update()
    return fixed
