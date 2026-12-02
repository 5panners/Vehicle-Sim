#!/usr/bin/env python3
"""
Circuit de Barcelona-Catalunya (F1 layout since 2023, 4.657 km, clockwise) from open map data.

  python3 tools/barcelona/build.py          # reads tools/reference/barcelona/*.json, writes src/world/maps/barcelona-*.js

Inputs (fetched once by tools/barcelona/fetch.py, kept in tools/reference/barcelona/):
  osm.json      the circuit area from OpenStreetMap (ODbL, (c) OpenStreetMap contributors): raceway ways, pit lane,
                grandstands, buildings, gravel traps (natural=shingle), woods/scrub, roads, car parks, bridges
  dem.json      EU-DEM 25 m ground heights (Copernicus) on a 40 m grid over 2 x 2 km, and every 10 m along the lap
  profile.json  the lap's elevation profile (VeloViewer/Strava, 124-150 m), digitised from the supplied chart

The lap is the chain of OSM raceway ways for the current Grand Prix layout (the final chicane removed in 2023:
the variant whose last sector turns 67 degrees, not 224). The supplied profile is aligned to the lap by
correlation with the DEM along the lap (r = 0.95) and gives the track heights; the DEM (shifted to match) gives the
ground around it. World frame: x = east, z = south, y = up (metres), origin at the centre of the circuit's bounding box.
"""
import json, math, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
REF = os.path.join(ROOT, 'tools', 'reference', 'barcelona')
LAT0, LON0 = 41.5700, 2.2610
KX, KY = 111320 * math.cos(math.radians(LAT0)), 110574
LAP_WAYS = ['831804327', '1560896065', '1560896066', '1560896061', '893732520', '831804325', '990483278']
FINISH_NODE = '14202158171'
OFFICIAL = 4657.0


def ll2m(lat, lon): return ((lon - LON0) * KX, (lat - LAT0) * KY)            # east, north


def plen(p, closed=False):
    q = p + ([p[0]] if closed else [])
    return sum(math.hypot(q[i + 1][0] - q[i][0], q[i + 1][1] - q[i][1]) for i in range(len(q) - 1))


def resample(p, step, closed=True):
    q = p + ([p[0]] if closed else [])
    out, acc = [q[0]], 0.0
    for i in range(1, len(q)):
        a, b = q[i - 1], q[i]; seg = math.hypot(b[0] - a[0], b[1] - a[1]); t = 0.0
        while seg > 0 and acc + seg - t >= step:
            t += step - acc; acc = 0.0
            out.append((a[0] + (b[0] - a[0]) * t / seg, a[1] + (b[1] - a[1]) * t / seg))
        acc += seg - t
    if closed and math.hypot(out[-1][0] - out[0][0], out[-1][1] - out[0][1]) < step * 0.5: out.pop()
    return out


def smooth_closed(p, passes):
    n = len(p)
    for _ in range(passes):
        p = [((p[i - 1][0] + 2 * p[i][0] + p[(i + 1) % n][0]) / 4, (p[i - 1][1] + 2 * p[i][1] + p[(i + 1) % n][1]) / 4) for i in range(n)]
    return p


def main():
    osm = json.load(open(os.path.join(REF, 'osm.json')))
    dem = json.load(open(os.path.join(REF, 'dem.json')))
    prof = json.load(open(os.path.join(REF, 'profile.json')))
    nodes = {k: tuple(v) for k, v in osm['nodes'].items()}
    ways = {w['id']: w for w in osm['ways']}

    # ---------------------------------------------------------------- the lap
    raw, nd = [], []
    for wid in LAP_WAYS:
        w = ways[wid]; pts = [ll2m(*nodes[n]) for n in w['nd']]
        raw += pts if not raw else pts[1:]; nd += w['nd'] if not nd else w['nd'][1:]
    if nd[0] == nd[-1]: raw.pop(); nd.pop()
    osm_len = plen(raw, True)
    # start at the finish line (the timing line on the main straight)
    fin = ll2m(*nodes[FINISH_NODE])
    dense = resample(raw, 1.0)
    k0 = min(range(len(dense)), key=lambda i: math.hypot(dense[i][0] - fin[0], dense[i][1] - fin[1]))
    s_fin_osm = k0 * osm_len / len(dense)
    dense = dense[k0:] + dense[:k0]
    lap = smooth_closed(resample(dense, 3.0), 4)
    lap = resample(lap, 5.0)
    L = plen(lap, True)
    xs = [p[0] for p in raw]; ys = [p[1] for p in raw]
    CX, CY = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    W = lambda e, n: (round(e - CX, 2), round(CY - n, 2))                     # world (x east, z south)
    centre = [W(*p) for p in lap]
    print(f'lap: OSM {osm_len:.1f} m, smoothed {L:.1f} m (official {OFFICIAL}), {len(centre)} points; finish line {s_fin_osm:.0f} m into the OSM way')

    # lap distance of any map point (projected onto the lap), and its signed lateral offset (+ = right of travel)
    cum = [0.0]
    for i in range(1, len(lap)): cum.append(cum[-1] + math.hypot(lap[i][0] - lap[i - 1][0], lap[i][1] - lap[i - 1][1]))
    def project(p):
        best = None
        for i in range(len(lap)):
            a, b = lap[i], lap[(i + 1) % len(lap)]; dx, dy = b[0] - a[0], b[1] - a[1]; l2 = dx * dx + dy * dy or 1
            u = max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)); q = (a[0] + dx * u, a[1] + dy * u)
            d = math.hypot(p[0] - q[0], p[1] - q[1])
            if best is None or d < best[0]:
                left = dx * (p[1] - a[1]) - dy * (p[0] - a[0]) > 0                   # x east, y north: + cross = left of travel
                best = (d, (cum[i] + math.sqrt(l2) * u) % L, -d if left else d)
        return best

    # ---------------------------------------------------------------- elevation: the supplied profile, aligned to the lap
    U, RL, off, sc = prof['U'], prof['RL'], prof['off'], prof['sc']
    def user(k):
        x = k / 1000
        if x <= U[0][0]: return U[0][1]
        if x >= U[-1][0]: return U[-1][1]
        lo, hi = 0, len(U) - 1
        while hi - lo > 1:
            m = (lo + hi) // 2
            if U[m][0] <= x: lo = m
            else: hi = m
        a, b = U[lo], U[hi]; return a[1] + (b[1] - a[1]) * (x - a[0]) / ((b[0] - a[0]) or 1)
    # profile.json's alignment is in OSM-lap metres from the OSM way start; convert our lap s (from the finish line)
    def elev_raw(s):
        s_osm = (s * osm_len / L + s_fin_osm) % osm_len
        k = ((s_osm - off) % osm_len) * RL / (sc * osm_len)
        if k > RL: k = RL                                                          # the chart's route is a touch short of a lap
        return user(k)
    E = [elev_raw(i * L / len(lap)) for i in range(len(lap))]
    n = len(E); win = 6                                                            # 30 m moving average (the chart's pixel steps)
    E = [sum(E[(i + d) % n] for d in range(-win, win + 1)) / (2 * win + 1) for i in range(n)]
    BASE = math.floor(min(E)) - 2                                                  # world y = metres above BASE
    elev = [round(e - BASE, 2) for e in E]
    print(f'elevation: {min(E):.1f}-{max(E):.1f} m (base {BASE} m)')

    # ---------------------------------------------------------------- corners (curvature peaks, in lap order)
    head = [math.atan2(lap[(i + 2) % n][1] - lap[i - 2][1], lap[(i + 2) % n][0] - lap[i - 2][0]) for i in range(n)]
    curv = []
    for i in range(n):
        d = head[(i + 1) % n] - head[i - 1]; d = (d + math.pi) % (2 * math.pi) - math.pi; curv.append(-d / 10)   # + = right turn (y north)
    cs = [sum(curv[(i + k) % n] for k in range(-3, 4)) / 7 for i in range(n)]
    peaks = []
    for i in range(n):
        c = abs(cs[i])
        if c < 1 / 160: continue
        if all(abs(cs[(i + k) % n]) <= c for k in range(-9, 10)): peaks.append((i * L / n, 1 / c, 'R' if cs[i] > 0 else 'L'))
    print('curvature peaks:', ' '.join(f'{s:.0f}{d}{r:.0f}' for s, r, d in peaks))

    # ---------------------------------------------------------------- pit lane (lateral offset along the lap)
    pit = []
    for wid in ['33742214', '178416729', '178416733']:
        for nid in ways[wid]['nd']:
            d, s, lat = project(ll2m(*nodes[nid])); pit.append((round(s, 1), round(lat, 2)))

    # ---------------------------------------------------------------- areas and lines
    def ring(w): return [W(*ll2m(*nodes[x])) for x in w['nd'] if x in nodes]
    def area(p): return 0.5 * sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))
    near = lambda p, R=950: any(abs(x) < R and abs(z) < R for x, z in p)
    stands, buildings, gravel, parks, woods, scrub, rows, roads, water, fields, bridges = [], [], [], [], [], [], [], [], [], [], []
    ROADW = {'trunk': 11, 'trunk_link': 7, 'tertiary': 8, 'unclassified': 6, 'residential': 6, 'service': 5, 'track': 3.5}
    lapW = [(round(x, 1), round(z, 1)) for x, z in centre]
    def crosses_lap(p):
        """lap distance where a line crosses the circuit (for bridges), or None"""
        for i in range(len(p) - 1):
            ax, az = p[i]; bx, bz = p[i + 1]
            for j in range(len(lapW)):
                cx_, cz_ = lapW[j]; dx_, dz_ = lapW[(j + 1) % len(lapW)]
                d1 = (bx - ax) * (cz_ - az) - (bz - az) * (cx_ - ax); d2 = (bx - ax) * (dz_ - az) - (bz - az) * (dx_ - ax)
                d3 = (dx_ - cx_) * (az - cz_) - (dz_ - cz_) * (ax - cx_); d4 = (dx_ - cx_) * (bz - cz_) - (dz_ - cz_) * (bx - cx_)
                if d1 * d2 < 0 and d3 * d4 < 0: return round(j * L / len(lapW), 1)
        return None
    for w in osm['ways']:
        t = w['tags']; p = ring(w)
        if len(p) < 2 or not near(p): continue
        closed = w['nd'][0] == w['nd'][-1]
        if closed: p = p[:-1]
        if t.get('building') == 'grandstand' or t.get('leisure') == 'bleachers':
            stands.append({'name': t.get('name', ''), 'pts': p})
        elif 'building' in t and closed:
            h = float(t['height']) if t.get('height', '').replace('.', '').isdigit() else 3.5 * float(t['building:levels']) + 1 if t.get('building:levels', '').isdigit() else None
            buildings.append({'name': t.get('name', ''), 'kind': t['building'], 'h': h, 'pts': p})
        elif t.get('natural') == 'shingle' and closed: gravel.append(p)
        elif (t.get('amenity') == 'parking' or t.get('parking') == 'surface') and closed: parks.append(p)
        elif t.get('natural') in ('wood',) or t.get('landuse') == 'forest':
            if closed: woods.append(p)
        elif t.get('natural') == 'scrub' and closed: scrub.append(p)
        elif t.get('natural') == 'tree_row': rows.append(p)
        elif t.get('natural') == 'water' and closed: water.append(p)
        elif t.get('landuse') in ('farmland', 'orchard') and closed: fields.append(p)
        elif t.get('highway') in ROADW and t.get('area') != 'yes':
            if t.get('bridge') == 'yes' or t.get('tunnel') == 'yes': pass
            else: roads.append({'w': ROADW[t['highway']], 'pts': p})
        if t.get('bridge') == 'yes' and t.get('highway') in ('footway', 'steps', 'service', 'trunk', 'path', None):
            s = crosses_lap(p)
            if s is not None: bridges.append({'s': s, 'kind': t.get('highway') or 'rail', 'pts': p})
    # multipolygon relations (woods, scrub, farmland): join the outer member ways into rings
    for rel in osm['relations']:
        t = rel['tags']; kind = 'wood' if t.get('landuse') == 'forest' or t.get('natural') == 'wood' else 'scrub' if t.get('natural') == 'scrub' else 'field' if t.get('landuse') in ('farmland', 'orchard') else None
        if not kind: continue
        segs = [list(ways[m]['nd']) for m in rel['outer'] if m in ways]
        while segs:
            r = segs.pop(0)
            changed = True
            while changed and r[0] != r[-1]:
                changed = False
                for k, sgm in enumerate(segs):
                    if sgm[0] == r[-1]: r += sgm[1:]
                    elif sgm[-1] == r[-1]: r += sgm[::-1][1:]
                    elif sgm[-1] == r[0]: r = sgm[:-1] + r
                    elif sgm[0] == r[0]: r = sgm[::-1][:-1] + r
                    else: continue
                    segs.pop(k); changed = True; break
            p = [W(*ll2m(*nodes[x])) for x in r if x in nodes]
            if len(p) > 3 and near(p): ({'wood': woods, 'scrub': scrub, 'field': fields}[kind]).append(p[:-1] if r[0] == r[-1] else p)
    print(f'stands {len(stands)}, buildings {len(buildings)}, gravel {len(gravel)}, parks {len(parks)}, woods {len(woods)}, scrub {len(scrub)}, rows {len(rows)}, roads {len(roads)}, fields {len(fields)}, bridges {len(bridges)}')

    # ---------------------------------------------------------------- ground grid (DEM, shifted to the profile)
    g = dem['grid']; N = dem['n']; step = dem['step']; half = dem['half']
    # the DEM grid's x/y origin is in the LAT0/LON0 frame centred on dem.cx, dem.cy: convert its centre to the world frame
    gx0, gz0 = W(dem['cx'] - half, dem['cy'] + half)                               # north-west corner, row 0
    shift = prof['shift']
    ground = [round(v + shift - BASE, 1) for v in g]

    # ---------------------------------------------------------------- surface classes on a 2 m grid (paint)
    R = 2.0; HALF = 900; G = int(2 * HALF / R)
    cls = bytearray(G * G)                    # 0 grass, 1 asphalt, 2 gravel, 3 woodland floor, 4 scrub, 5 field, 6 water, 7 concrete (paved paddock)
    def fill(poly, c):
        zs = [q[1] for q in poly]; j0 = max(0, int((min(zs) + HALF) / R)); j1 = min(G - 1, int((max(zs) + HALF) / R) + 1)
        m = len(poly)
        for j in range(j0, j1 + 1):
            z = j * R - HALF + R / 2; xs_ = []
            for i in range(m):
                a, b = poly[i], poly[(i + 1) % m]
                if (a[1] <= z < b[1]) or (b[1] <= z < a[1]): xs_.append(a[0] + (z - a[1]) * (b[0] - a[0]) / (b[1] - a[1]))
            xs_.sort()
            for k in range(0, len(xs_) - 1, 2):
                i0 = max(0, int((xs_[k] + HALF) / R + 0.5)); i1 = min(G - 1, int((xs_[k + 1] + HALF) / R - 0.5))
                for i in range(i0, i1 + 1): cls[j * G + i] = c
    def line(p, wdt, c):
        r = wdt / 2
        for i in range(len(p) - 1):
            a, b = p[i], p[i + 1]; segl = math.hypot(b[0] - a[0], b[1] - a[1]); steps = max(1, int(segl / 1.0))
            for k in range(steps + 1):
                x = a[0] + (b[0] - a[0]) * k / steps; z = a[1] + (b[1] - a[1]) * k / steps
                for jj in range(int((z - r + HALF) / R), int((z + r + HALF) / R) + 1):
                    for ii in range(int((x - r + HALF) / R), int((x + r + HALF) / R) + 1):
                        if 0 <= ii < G and 0 <= jj < G and (ii * R - HALF + 1 - x) ** 2 + (jj * R - HALF + 1 - z) ** 2 <= r * r: cls[jj * G + ii] = c
    for p in fields: fill(p, 5)
    for p in scrub: fill(p, 4)
    for p in woods: fill(p, 3)
    for p in water: fill(p, 6)
    for p in parks: fill(p, 1)
    for r_ in roads: line(r_['pts'], r_['w'], 1)
    for p in gravel: fill(p, 2)
    rle, prev, cnt = [], cls[0], 0
    for v in cls:
        if v == prev: cnt += 1
        else: rle.append(f'{cnt}.{prev}'); prev, cnt = v, 1
    rle.append(f'{cnt}.{prev}')

    # ---------------------------------------------------------------- write the modules
    fmt = lambda p: '[' + ','.join(f'[{x:.1f},{z:.1f}]' for x, z in p) + ']'
    with open(os.path.join(ROOT, 'src', 'world', 'maps', 'barcelona-track.js'), 'w') as f:
        f.write('// Generated by tools/barcelona/build.py from OpenStreetMap (c) OpenStreetMap contributors (ODbL) - do not edit by hand.\n')
        f.write(f'// Circuit de Vallmar, the Grand Prix layout: the mapped raceway lap is {osm_len:.1f} m (official {OFFICIAL:.0f} m). x = east, z = south.\n')
        f.write(f'export const LENGTH = {L:.1f};   // m, point 0 is the finish line\n')
        f.write(f'export const BASE_ELEVATION = {BASE};   // m above sea level at world y = 0\n')
        f.write('/** [x, z] every 5 m, clockwise */\nexport const CENTERLINE = [\n')
        for i in range(0, len(centre), 8): f.write('  ' + ', '.join(f'[{x:.2f}, {z:.2f}]' for x, z in centre[i:i + 8]) + ',\n')
        f.write('];\n/** track surface height (m above BASE_ELEVATION) at each CENTERLINE point: the measured profile, aligned to the lap */\n')
        f.write('export const ELEVATION = [' + ','.join(f'{e:.2f}' for e in elev) + '];\n')
        f.write('/** curvature peaks along the lap: [lap m, radius m, R|L] (the map names the corners) */\n')
        f.write('export const PEAKS = ' + json.dumps([[round(s), round(r), d] for s, r, d in peaks]) + ';\n')
        f.write('/** the pit lane from OSM: [lap m, lateral offset of its centreline (+ = right of travel)] from entry to exit */\n')
        f.write('export const PIT_LANE = ' + json.dumps(pit) + ';\n')
    with open(os.path.join(ROOT, 'src', 'world', 'maps', 'barcelona-site.js'), 'w') as f:
        f.write('// Generated by tools/barcelona/build.py - do not edit by hand. Map data (c) OpenStreetMap contributors (ODbL);\n')
        f.write('// ground heights from EU-DEM 25 m (Copernicus, via OpenTopoData), shifted to the measured lap profile. World frame: x = east, z = south.\n')
        f.write(f'export const GROUND = {{ x0: {gx0}, z0: {gz0}, step: {step}, n: {N}, h: [' + ','.join(f'{v:.1f}' for v in ground) + '] };\n')
        f.write(f'/** surface classes on a {R:g} m grid over {2 * HALF} m: 0 grass, 1 asphalt, 2 gravel, 3 woodland, 4 scrub, 5 field, 6 water (run-length "count.class") */\n')
        f.write(f"export const PAINT = {{ res: {R:g}, half: {HALF}, n: {G}, rle: '" + ' '.join(rle) + "' };\n")
        f.write('/** grandstands and bleachers (outlines) */\nexport const STANDS = [\n' + ''.join(f"  {{ name: {json.dumps(s['name'])}, pts: {fmt(s['pts'])} }},\n" for s in stands) + '];\n')
        f.write('/** buildings (outlines; h = height from the map where it has one) */\nexport const BUILDINGS = [\n' + ''.join(f"  {{ name: {json.dumps(b['name'])}, kind: {json.dumps(b['kind'])}, h: {json.dumps(b['h'])}, pts: {fmt(b['pts'])} }},\n" for b in buildings) + '];\n')
        f.write('export const GRAVEL = [\n' + ''.join(f'  {fmt(p)},\n' for p in gravel) + '];\n')
        f.write('export const PARKING = [\n' + ''.join(f'  {fmt(p)},\n' for p in parks) + '];\n')
        f.write('export const TREE_ROWS = [\n' + ''.join(f'  {fmt(p)},\n' for p in rows) + '];\n')
        f.write('/** footbridges and road bridges over the circuit: s = lap metres where they cross */\nexport const BRIDGES = [\n' + ''.join(f"  {{ s: {b['s']}, kind: {json.dumps(b['kind'])}, pts: {fmt(b['pts'])} }},\n" for b in bridges) + '];\n')
        f.write('/** roads (centrelines and widths) */\nexport const ROADS = [\n' + ''.join(f"  {{ w: {r_['w']}, pts: {fmt(r_['pts'])} }},\n" for r_ in roads) + '];\n')
    print('wrote src/world/maps/barcelona-track.js and barcelona-site.js')


if __name__ == '__main__':
    main()
