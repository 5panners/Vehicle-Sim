#!/usr/bin/env python3
"""
Fetch the source data for Circuit de Barcelona-Catalunya into tools/reference/barcelona/ (run once; build.py reads the result).

  python3 tools/barcelona/fetch.py [map.osm]          # optional: an already downloaded OSM extract of the area

  osm.json   OpenStreetMap features of the circuit area (api.openstreetmap.org /map, bbox below), trimmed to what the
             build uses: raceways, buildings, grandstands, shingle, woods, scrub, fields, water, parking, roads, bridges
  dem.json   EU-DEM 25 m heights from OpenTopoData: a 40 m grid over 2 x 2 km and every 10 m along the lap
"""
import json, math, os, sys, time, urllib.request, urllib.parse, xml.etree.ElementTree as ET

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'reference', 'barcelona')
BBOX = (2.2500, 41.5630, 2.2700, 41.5790)            # lon0, lat0, lon1, lat1
UA = {'User-Agent': 'vehicle-sim-track-builder'}
KEEP = ('highway', 'building', 'leisure', 'natural', 'landuse', 'amenity', 'parking', 'bridge', 'tunnel', 'name', 'height', 'building:levels', 'sport', 'oneway', 'area', 'layer', 'raceway')


def main():
    os.makedirs(OUT, exist_ok=True)
    src = sys.argv[1] if len(sys.argv) > 1 else None
    if not src:
        src = os.path.join(OUT, 'map.osm')
        url = 'https://api.openstreetmap.org/api/0.6/map?bbox=%f,%f,%f,%f' % BBOX
        urllib.request.urlretrieve(urllib.request.Request(url, headers=UA).full_url, src)
    r = ET.parse(src).getroot()
    nodes = {n.get('id'): (float(n.get('lat')), float(n.get('lon'))) for n in r.iter('node')}
    keep_tag = lambda t: any(k in t for k in ('highway', 'building', 'natural', 'landuse', 'amenity', 'parking', 'bridge')) or t.get('leisure') == 'bleachers'
    ways, used, rels = [], set(), []
    allways = {}
    for w in r.iter('way'):
        t = {k.get('k'): k.get('v') for k in w.iter('tag')}
        nd = [n.get('ref') for n in w.iter('nd')]
        allways[w.get('id')] = (t, nd)
        if keep_tag(t): ways.append({'id': w.get('id'), 'tags': {k: v for k, v in t.items() if k in KEEP}, 'nd': nd}); used.update(nd)
    have = {w['id'] for w in ways}
    for rel in r.iter('relation'):
        t = {k.get('k'): k.get('v') for k in rel.iter('tag')}
        if not (t.get('landuse') in ('forest', 'farmland', 'orchard') or t.get('natural') in ('wood', 'scrub')): continue
        outer = [m.get('ref') for m in rel.iter('member') if m.get('type') == 'way' and m.get('role') in ('outer', '')]
        for m in outer:
            if m in allways and m not in have:
                ways.append({'id': m, 'tags': {}, 'nd': allways[m][1]}); used.update(allways[m][1]); have.add(m)
        rels.append({'id': rel.get('id'), 'tags': {k: v for k, v in t.items() if k in KEEP}, 'outer': outer})
    for n in r.iter('node'):
        t = {k.get('k'): k.get('v') for k in n.iter('tag')}
        if t.get('raceway'): used.add(n.get('id'))
    json.dump({'nodes': {k: [round(v[0], 7), round(v[1], 7)] for k, v in nodes.items() if k in used}, 'ways': ways, 'relations': rels},
              open(os.path.join(OUT, 'osm.json'), 'w'), separators=(',', ':'))
    print('osm.json:', len(used), 'nodes,', len(ways), 'ways,', len(rels), 'relations')
    if os.path.exists(os.path.join(OUT, 'dem.json')) and '--dem' not in sys.argv: return
    fetch_dem(nodes, allways)


def fetch_dem(nodes, allways):
    LAT0, LON0 = 41.5700, 2.2610
    kx, ky = 111320 * math.cos(math.radians(LAT0)), 110574
    sys.path.insert(0, os.path.dirname(__file__))
    from build import LAP_WAYS
    pts = []
    for wid in LAP_WAYS:
        p = [((nodes[n][1] - LON0) * kx, (nodes[n][0] - LAT0) * ky) for n in allways[wid][1]]
        pts += p if not pts else p[1:]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    HALF, STEP = 1000, 40
    n = int(2 * HALF / STEP) + 1
    locs = [(LAT0 + (cy + HALF - j * STEP) / ky, LON0 + (cx - HALF + i * STEP) / kx) for j in range(n) for i in range(n)]
    cum = [0.0]
    for i in range(1, len(pts)): cum.append(cum[-1] + math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]))
    L = cum[-1] + math.hypot(pts[0][0] - pts[-1][0], pts[0][1] - pts[-1][1]); tl, s, k = [], 0.0, 0
    while s < L:
        while k + 1 < len(cum) and cum[k + 1] <= s: k += 1
        a, b = pts[k], pts[(k + 1) % len(pts)]; seg = (cum[k + 1] if k + 1 < len(cum) else L) - cum[k]; u = (s - cum[k]) / seg if seg else 0
        tl.append((s, LAT0 + (a[1] + (b[1] - a[1]) * u) / ky, LON0 + (a[0] + (b[0] - a[0]) * u) / kx)); s += 10
    q_all, out = locs + [(t[1], t[2]) for t in tl], []
    for k in range(0, len(q_all), 100):
        q = '|'.join(f'{a:.6f},{b:.6f}' for a, b in q_all[k:k + 100])
        for attempt in range(5):
            try:
                d = json.load(urllib.request.urlopen(urllib.request.Request('https://api.opentopodata.org/v1/eudem25m?locations=' + urllib.parse.quote(q, safe='|,.'), headers=UA), timeout=40))
                if d.get('status') != 'OK': raise RuntimeError(d)
                out += [r_['elevation'] for r_ in d['results']]; break
            except Exception as e:
                print('retry', k, e); time.sleep(2 + 2 * attempt)
        time.sleep(1.1)
    json.dump({'cx': cx, 'cy': cy, 'half': HALF, 'step': STEP, 'n': n, 'grid': [round(v, 2) for v in out[:len(locs)]],
               'profile': [[t[0], round(e, 2)] for t, e in zip(tl, out[len(locs):])]}, open(os.path.join(OUT, 'dem.json'), 'w'), separators=(',', ':'))
    print('dem.json:', len(locs), 'grid points,', len(tl), 'lap points')


if __name__ == '__main__':
    main()
