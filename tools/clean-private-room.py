"""Rebuild the private-room GLB from its immutable source; standard library only.
Usage: python tools/clean-private-room.py
Removes only approved objects and unreachable resources, repacking live accessors.
"""
from pathlib import Path
import copy
import itertools
import json
import struct

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT.parent / '素材' / '斗地主素材' / '-_small_private_rooms.glb'
TARGET = ROOT / 'assets' / 'doudizhu' / 'private-room.glb'
PEOPLE = {f'Object_{i}' for i in range(123, 131)}
REMOVE = PEOPLE | {'Group23', 'Group52', 'Object_140', 'Object_141', 'Object_142'}


def multiply(a, b):
    return [[sum(a[i][k] * b[k][j] for k in range(4)) for j in range(4)] for i in range(4)]


def matrix(node):
    if 'matrix' in node:
        return [[node['matrix'][c * 4 + r] for c in range(4)] for r in range(4)]
    x, y, z, w = node.get('rotation', [0, 0, 0, 1])
    s = node.get('scale', [1, 1, 1])
    t = node.get('translation', [0, 0, 0])
    r = [[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
         [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
         [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]]
    return [[r[i][j] * s[j] for j in range(3)] + [t[i]] for i in range(3)] + [[0, 0, 0, 1]]


def main():
    raw = SOURCE.read_bytes()
    magic, version, length = struct.unpack_from('<III', raw)
    assert magic == 0x46546C67 and version == 2 and length == len(raw)
    n, kind = struct.unpack_from('<II', raw, 12)
    assert kind == 0x4E4F534A
    g = json.loads(raw[20:20+n])
    bn, bk = struct.unpack_from('<II', raw, 20+n)
    assert bk == 0x004E4942
    binary = raw[28+n:28+n+bn]
    assert not g.get('skins') and not g.get('animations')
    assert not any('sparse' in a for a in g['accessors'])
    assert not any('targets' in p or 'extensions' in p for m in g['meshes'] for p in m['primitives'])
    assert set(g.get('extensionsUsed', [])) <= {'KHR_texture_transform', 'KHR_materials_clearcoat', 'KHR_materials_specular'}
    assert REMOVE <= {x.get('name') for x in g['nodes']}
    # Preserve the exact pre-cleanup calibration (the person was already excluded).
    boxes = {}
    def bounds(i, parent):
        node = g['nodes'][i]
        if node.get('name') in PEOPLE:
            return []
        world = multiply(parent, matrix(node))
        points = []
        if 'mesh' in node:
            for p in g['meshes'][node['mesh']]['primitives']:
                a = g['accessors'][p['attributes']['POSITION']]
                for point in itertools.product(*zip(a['min'], a['max'])):
                    v = list(point) + [1]
                    points.append([sum(world[r][k] * v[k] for k in range(4)) for r in range(3)])
        for child in node.get('children', []):
            points.extend(bounds(child, world))
        if points:
            box = [[min(p[k] for p in points) for k in range(3)], [max(p[k] for p in points) for k in range(3)]]
            boxes[i] = box
            return list(itertools.product(*zip(*box)))
        return []
    identity = [[int(i == j) for j in range(4)] for i in range(4)]
    scene = g['scenes'][g.get('scene', 0)]
    pts = []
    for root in scene['nodes']:
        pts.extend(bounds(root, identity))
    room_box = [[min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]]
    table_index = next(i for i, x in enumerate(g['nodes']) if x.get('name') == 'Group23')
    layout = {'roomBounds': room_box, 'tableBounds': boxes[table_index]}

    keep = set()
    def retain(i):
        if g['nodes'][i].get('name') in REMOVE:
            return
        keep.add(i)
        for child in g['nodes'][i].get('children', []):
            retain(child)
    for sc in g['scenes']:
        for i in sc['nodes']:
            retain(i)
    maps = {}
    def select(key, ids):
        ordered = sorted(ids)
        maps[key] = {old: new for new, old in enumerate(ordered)}
        return [copy.deepcopy(g[key][old]) for old in ordered]
    out = copy.deepcopy(g)
    out['nodes'] = select('nodes', keep)
    for node in out['nodes']:
        if 'children' in node:
            node['children'] = [maps['nodes'][i] for i in node['children'] if i in keep]
    for sc in out['scenes']:
        sc['nodes'] = [maps['nodes'][i] for i in sc['nodes'] if i in keep]
    out['meshes'] = select('meshes', {x['mesh'] for x in out['nodes'] if 'mesh' in x})
    for node in out['nodes']:
        if 'mesh' in node:
            node['mesh'] = maps['meshes'][node['mesh']]
    primitives = [p for m in out['meshes'] for p in m['primitives']]
    out['materials'] = select('materials', {p['material'] for p in primitives if 'material' in p})
    for p in primitives:
        if 'material' in p:
            p['material'] = maps['materials'][p['material']]
    def texture_refs(value):
        if isinstance(value, dict):
            for key, item in value.items():
                if key.endswith('Texture') and isinstance(item, dict) and 'index' in item:
                    yield item
                else:
                    yield from texture_refs(item)
        elif isinstance(value, list):
            for item in value:
                yield from texture_refs(item)
    refs = list(texture_refs(out['materials']))
    out['textures'] = select('textures', {r['index'] for r in refs})
    for r in refs:
        r['index'] = maps['textures'][r['index']]
    out['images'] = select('images', {t['source'] for t in out['textures']})
    out['samplers'] = select('samplers', {t['sampler'] for t in out['textures'] if 'sampler' in t})
    for t in out['textures']:
        t['source'] = maps['images'][t['source']]
        if 'sampler' in t:
            t['sampler'] = maps['samplers'][t['sampler']]
    accessors = {a for p in primitives for a in p['attributes'].values()} | {p['indices'] for p in primitives if 'indices' in p}
    out['accessors'] = select('accessors', accessors)
    for p in primitives:
        p['attributes'] = {k: maps['accessors'][v] for k, v in p['attributes'].items()}
        if 'indices' in p:
            p['indices'] = maps['accessors'][p['indices']]
    # Shared bufferViews contain dead geometry; copy each live accessor separately.
    packed = bytearray()
    out['bufferViews'] = []
    def append(data, target=None):
        packed.extend(b'\0' * (-len(packed) % 4))
        view = {'buffer': 0, 'byteOffset': len(packed), 'byteLength': len(data)}
        if target:
            view['target'] = target
        packed.extend(data)
        out['bufferViews'].append(view)
        return len(out['bufferViews']) - 1
    sizes = {5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4}
    components = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    for a in out['accessors']:
        view = g['bufferViews'][a['bufferView']]
        width = sizes[a['componentType']] * components[a['type']]
        stride = view.get('byteStride', width)
        start = view.get('byteOffset', 0) + a.get('byteOffset', 0)
        data = b''.join(binary[start+i*stride:start+i*stride+width] for i in range(a['count']))
        assert len(data) == a['count'] * width
        a['bufferView'] = append(data, view.get('target'))
        a.pop('byteOffset', None)
    for image in out['images']:
        view = g['bufferViews'][image['bufferView']]
        start = view.get('byteOffset', 0)
        image['bufferView'] = append(binary[start:start+view['byteLength']])
    out['buffers'] = [{'byteLength': len(packed)}]
    out['scenes'][out.get('scene', 0)].setdefault('extras', {})['doudizhuLayout'] = layout
    out['asset'].setdefault('extras', {})['modifications'] = 'Removed reference person, old table, pendant lamp and ashtray; compacted unused resources. Original author attribution retained.'
    text = json.dumps(out, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    text += b' ' * (-len(text) % 4)
    packed.extend(b'\0' * (-len(packed) % 4))
    result = struct.pack('<III', magic, 2, 28+len(text)+len(packed)) + struct.pack('<II', len(text), 0x4E4F534A) + text + struct.pack('<II', len(packed), 0x004E4942) + packed
    TARGET.write_bytes(result)
    print(json.dumps({'beforeBytes': len(raw), 'afterBytes': len(result), 'before': {k: len(g[k]) for k in ['nodes', 'meshes', 'materials', 'images', 'accessors']}, 'after': {k: len(out[k]) for k in ['nodes', 'meshes', 'materials', 'images', 'accessors']}, 'layout': layout}, indent=2))


if __name__ == '__main__':
    main()
