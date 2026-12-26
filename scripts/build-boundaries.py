#!/usr/bin/env python3
"""Build src/data/boundaries-*.json, the lines behind the Boundaries overlay.

Usage: python3 -I scripts/build-boundaries.py <folder holding the three source files>

Sources, all public domain:
  ne_50m_admin_0_countries.geojson, ne_10m_admin_1_states_provinces.geojson
    https://github.com/nvkelso/natural-earth-vector/tree/master/geojson
  counties-10m.json (US Census boundaries)
    https://cdn.jsdelivr.net/npm/us-atlas@3.0.1/counties-10m.json

Every line is written once, at the highest level it belongs to: a border between
two continents (or a coast) is a continent line, not also a country line.
"""
import json, sys, collections, pathlib

src = pathlib.Path(sys.argv[1])
out = pathlib.Path(__file__).resolve().parent.parent / 'src' / 'data'
load = lambda name: json.loads((src / name).read_text())
point = lambda p: (round(p[0], 4), round(p[1], 4))

def rings(geometry):
    polys = geometry['coordinates'] if geometry['type'] == 'MultiPolygon' else [geometry['coordinates']]
    for poly in polys:
        yield from poly

def edges(features):
    found = collections.defaultdict(list)
    for i, f in enumerate(features):
        for ring in rings(f['geometry']):
            pts = [point(p) for p in ring]
            for a, b in zip(pts, pts[1:]):
                if a != b:
                    found[(a, b) if a < b else (b, a)].append(i)
    return found

def artificial(a, b):
    # Cuts along the date line and the south pole are not real boundaries.
    return (abs(a[0]) > 179.99 and abs(b[0]) > 179.99) or (a[1] < -89.9 and b[1] < -89.9)

def continent(props, lon):
    # Natural Earth files whole countries under one continent.
    code = props['ADM0_A3']
    if code == 'RUS':
        return 'Asia' if lon > 60 or lon < 0 else 'Europe'
    if code == 'FRA' and lon < -30:
        return 'South America'
    return props['CONTINENT']

def simplify(line, tolerance):
    keep = [False] * len(line)
    keep[0] = keep[-1] = True
    stack = [(0, len(line) - 1)]
    while stack:
        i, j = stack.pop()
        (x1, y1), (x2, y2) = line[i], line[j]
        dx, dy = x2 - x1, y2 - y1
        length = dx * dx + dy * dy
        worst, at = 0, 0
        for k in range(i + 1, j):
            x, y = line[k]
            t = max(0, min(1, ((x - x1) * dx + (y - y1) * dy) / length)) if length else 0
            d = (x - x1 - t * dx) ** 2 + (y - y1 - t * dy) ** 2
            if d > worst:
                worst, at = d, k
        if worst > tolerance * tolerance:
            keep[at] = True
            stack += [(i, at), (at, j)]
    return [p for p, k in zip(line, keep) if k]

def chain(segments):
    near = collections.defaultdict(list)
    for a, b in segments:
        near[a].append(b)
        near[b].append(a)
    used, lines = set(), []
    def walk(start, nxt):
        line = [start]
        previous = start
        while True:
            used.add(frozenset((previous, nxt)))
            line.append(nxt)
            if len(near[nxt]) != 2:
                return line
            options = [p for p in near[nxt] if frozenset((nxt, p)) not in used]
            if not options:
                return line
            previous, nxt = nxt, options[0]
    ends = sorted(p for p in near if len(near[p]) != 2)
    for start in ends + sorted(near):
        for nxt in near[start]:
            if frozenset((start, nxt)) not in used:
                lines.append(walk(start, nxt))
    return lines

levels = {name: [] for name in ('continents', 'countries', 'states', 'counties')}

countries = load('ne_50m_admin_0_countries.geojson')['features']
for (a, b), owners in edges(countries).items():
    if artificial(a, b):
        continue
    lon = (a[0] + b[0]) / 2
    sides = {continent(countries[i]['properties'], lon) for i in owners}
    levels['continents' if len(owners) == 1 or len(sides) > 1 else 'countries'].append((a, b))

regions = load('ne_10m_admin_1_states_provinces.geojson')['features']
for (a, b), owners in edges(regions).items():
    props = [regions[i]['properties'] for i in owners]
    if len(props) < 2 or len({p['adm0_a3'] for p in props}) != 1 or artificial(a, b):
        continue
    code = props[0]['adm0_a3']
    if code == 'USA':
        continue  # taken from the Census file, so they meet the county lines
    europe_asia = code == 'RUS' and len({p['longitude'] > 60 or p['longitude'] < 0 for p in props}) > 1
    levels['continents' if europe_asia else 'states'].append((a, b))

us = load('counties-10m.json')
(sx, sy), (tx, ty) = us['transform']['scale'], us['transform']['translate']
arcs = []
for arc in us['arcs']:
    x = y = 0
    line = []
    for dx, dy in arc:
        x, y = x + dx, y + dy
        line.append(point((x * sx + tx, y * sy + ty)))
    arcs.append(line)
users = collections.defaultdict(set)
def note(refs, county):
    if isinstance(refs, int):
        users[refs if refs >= 0 else ~refs].add(county)
    else:
        for r in refs:
            note(r, county)
for g in us['objects']['counties']['geometries']:
    note(g.get('arcs', []), g['id'])
for i, ids in users.items():
    if len(ids) > 1:
        level = 'states' if len({c[:2] for c in ids}) > 1 else 'counties'
        levels[level] += [(a, b) for a, b in zip(arcs[i], arcs[i][1:]) if a != b]

tolerance = {'continents': 0.006, 'countries': 0.006, 'states': 0.006, 'counties': 0.003}
for name, segments in levels.items():
    lines = [simplify(line, tolerance[name]) for line in chain(segments)]
    # A loop smaller than the tolerance collapses to nothing, and the 3D globe
    # stops drawing altogether when handed a line of no length.
    flat = [[v for p in line for v in p] for line in lines if len(set(line)) > (2 if line[0] == line[-1] else 1)]
    path = out / f'boundaries-{name}.json'
    path.write_text(json.dumps(flat, separators=(',', ':')))
    print(name, len(flat), 'lines', sum(len(l) // 2 for l in flat), 'points', path.stat().st_size // 1024, 'KB')
