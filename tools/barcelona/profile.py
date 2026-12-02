#!/usr/bin/env python3
"""
Digitise the lap's elevation chart (a VeloViewer/Strava 'Raw Elevation' plot: red fill on dark grey) and align it to the lap.

  python3 tools/barcelona/profile.py chart.png      # writes tools/reference/barcelona/profile.json (the chart itself is not kept)

Axis calibration is read from the chart's tick marks (x every 1 km, y every 5 m: 150 m at the top tick). The chart's
route starts near the finish line and is a GPS line of about 4.54 km, so it is aligned to the lap by correlating it
with the DEM heights along the lap (dem.json), over start offset and length scale; 'shift' is the mean height
difference (the track surface sits above the 25 m DEM, which averages in the cuttings around it).
"""
import importlib.util, json, math, os, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'tools', 'reference', 'barcelona')
spec = importlib.util.spec_from_file_location('et', os.path.join(ROOT, 'tools', 'extract-track.py')); et = importlib.util.module_from_spec(spec); spec.loader.exec_module(et)


def main(path):
    W, H, rows = et.read_png(path)
    red = lambda p: p[0] > 140 and p[1] < 70 and p[2] < 80
    light = lambda p: p[0] > 150 and p[1] > 150 and p[2] > 150
    cols = [x for x in range(W) if any(red(rows[y][x]) for y in range(H))]
    base = max(y for y in range(H) if red(rows[y][cols[len(cols) // 2]]))
    top = {x: min(y for y in range(H) if red(rows[y][x])) for x in cols}
    def ticks(vals):
        g = []
        for v in vals:
            if g and v - g[-1][-1] <= 1: g[-1].append(v)
            else: g.append([v])
        return [sum(t) / len(t) for t in g]
    xt = ticks([x for x in range(W) if any(light(rows[y][x]) for y in range(base + 2, min(H, base + 8)))])
    yt = ticks([y for y in range(H) if any(light(rows[y][x]) for x in range(cols[0] - 8, cols[0] - 2))])
    pxkm = (xt[4] - xt[0]) / 4                       # ticks at 0..4 km
    yt = [y for y in yt if y > 45]                   # drop the title
    pxm = (yt[-1] - yt[0]) / (5 * (len(yt) - 1))     # ticks every 5 m, the top one 150 m
    U = [((x - xt[0]) / pxkm, 150 - (top[x] - yt[0]) / pxm) for x in sorted(top)]
    RL = U[-1][0] * 1000
    D = json.load(open(os.path.join(OUT, 'dem.json')))['profile']; L = len(D) * 10.0
    def dem(s):
        s %= L; i = int(s // 10) % len(D); j = (i + 1) % len(D); u = (s - D[i][0]) / 10; return D[i][1] * (1 - u) + D[j][1] * u
    def user(k):
        x = k / 1000; lo, hi = 0, len(U) - 1
        if x <= U[0][0]: return U[0][1]
        if x >= U[-1][0]: return U[-1][1]
        while hi - lo > 1:
            m = (lo + hi) // 2
            if U[m][0] <= x: lo = m
            else: hi = m
        a, b = U[lo], U[hi]; return a[1] + (b[1] - a[1]) * (x - a[0]) / ((b[0] - a[0]) or 1)
    best = None
    for off in range(-600, 1200, 4):
        for sc in [0.95 + k * 0.005 for k in range(25)]:
            e = [(user(k), dem(off + k * sc * L / RL)) for k in range(0, int(RL), 20)]
            mu = sum(a for a, _ in e) / len(e); md = sum(b for _, b in e) / len(e)
            r = sum((a - mu) * (b - md) for a, b in e) / math.sqrt(sum((a - mu) ** 2 for a, _ in e) * sum((b - md) ** 2 for _, b in e))
            if not best or r > best[0]: best = (r, off, sc, mu - md)
    print('chart route %.0f m, %.1f-%.1f m; aligned r = %.3f at %d m, scale %.3f, profile - DEM = %.1f m' % (RL, min(e for _, e in U), max(e for _, e in U), *best))
    json.dump({'U': [[round(a, 4), round(b, 2)] for a, b in U], 'RL': RL, 'off': best[1], 'sc': best[2], 'shift': round(best[3], 2), 'r': round(best[0], 3)},
              open(os.path.join(OUT, 'profile.json'), 'w'), separators=(',', ':'))


if __name__ == '__main__':
    main(sys.argv[1])
