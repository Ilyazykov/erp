"""A city's whole metro for the ride map (js/app/rides.js, "whole metro"): data/metro/<city>.json.

Run: python3 data/metro/build.py <city> <overpass.json> [<overpass.json> ...]
The input: Overpass, "relation[type=route][route~subway|light_rail|train]...->.r;.r out body geom;node(r.r);out;"
A line's track is kept once: both directions and the shared part of its branches fall together.
"""
import json
import math
import sys
from pathlib import Path

NEAR = 0.06     # km: the line's own track this near is the same one
STEP = 0.03     # km between the points compared
SIMPLE = 10     # m off the way at most when simplified

LINES = {
    'moscow': lambda t: t['name'].split(' линия')[0],
    'paris': lambda t: f"RER {t['ref']}" if t.get('network') == 'RER' else t['ref'] if t['ref'] == 'Orlyval' else f"Métro {t['ref']}",
    'london': lambda t: 'DLR' if t.get('network') == 'Docklands Light Railway' else 'Elizabeth line' if t['ref'] == 'Elizabeth' else t['ref'],
    'tbilisi': lambda t: f"Line {t['ref']}",
    'budapest': lambda t: t['ref'],
    'dubai': lambda t: f"{t['ref'].rstrip('12')} Line",
}
COLOURS = {'red': '#ff0000', 'green': '#008000'}


def km(a, b):
    k = math.cos(math.radians(a[0]))
    return 6371 * math.radians(1) * math.hypot(a[0] - b[0], (a[1] - b[1]) * k)


def chain(ways):
    """The relation's ways one after another, each turned to go on from the last; a new piece at a gap."""
    out = []
    for i, w in enumerate(ways):
        if out:
            last = out[-1]
            if km(last[-1], w[-1]) < km(last[-1], w[0]):
                w = w[::-1]
            if km(last[-1], w[0]) < 0.05:
                last += w[1:] if last[-1] == w[0] else w
                continue
        if i + 1 < len(ways):
            n = ways[i + 1]
            if min(km(w[0], n[0]), km(w[0], n[-1])) < min(km(w[-1], n[0]), km(w[-1], n[-1])):
                w = w[::-1]
        out.append(list(w))
    return out


def dense(way):
    out = [way[0]]
    for a, b in zip(way, way[1:]):
        n = max(1, math.ceil(km(a, b) / STEP))
        out += [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(1, n + 1)]
    return out


class Seen:
    """The points of the track kept, by cells of about NEAR."""

    def __init__(self):
        self.cells = {}

    @staticmethod
    def cell(p):
        return int(p[0] / 0.001), int(p[1] / 0.001)

    def add(self, p):
        self.cells.setdefault(self.cell(p), []).append(p)

    def has(self, p):
        x, y = self.cell(p)
        return any(km(p, q) < NEAR for i in (-1, 0, 1) for j in (-1, 0, 1) for q in self.cells.get((x + i, y + j), ()))


def simplify(way, eps=SIMPLE):
    keep, stack = {0, len(way) - 1}, [(0, len(way) - 1)]
    k = math.cos(math.radians(way[0][0]))
    while stack:
        i, j = stack.pop()
        ax, ay, bx, by = way[i][1] * k, way[i][0], way[j][1] * k, way[j][0]
        span, best, at = (bx - ax) ** 2 + (by - ay) ** 2, 0, None
        for n in range(i + 1, j):
            x, y = way[n][1] * k, way[n][0]
            t = max(0, min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / span)) if span else 0
            d = math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)) * 111320
            if d > best:
                best, at = d, n
        if best > eps:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [way[i] for i in sorted(keep)]


def polyline(way):
    out, last = '', [0, 0]
    for p in way:
        for i in (0, 1):
            v = round(p[i] * 1e5)
            d, last[i] = v - last[i], v
            d = ~(d << 1) if d < 0 else d << 1
            while d >= 32:
                out += chr((32 | d & 31) + 63)
                d >>= 5
            out += chr(d + 63)
    return out


def main(city, files):
    rels, nodes = {}, {}
    for f in files:
        for e in json.load(open(f, encoding='utf-8'))['elements']:
            (rels if e['type'] == 'relation' else nodes)[e['id']] = e
    lines, stations = {}, {}
    for r in rels.values():
        ways = [[(p['lat'], p['lon']) for p in m['geometry']] for m in r['members']
                if m['type'] == 'way' and not m['role'] and m.get('geometry')]
        line = lines.setdefault(LINES[city](r['tags']), {'colour': r['tags']['colour'], 'rels': []})
        pieces = [p for p in chain(ways) if len(p) > 1]
        line['rels'].append((sum(km(a, b) for p in pieces for a, b in zip(p, p[1:])), pieces))
        for m in r['members']:
            tags = nodes.get(m['ref'], {}).get('tags', {})
            if m['type'] != 'node' or not m['role'].startswith('stop'):
                continue
            name = (tags.get('name:en') if city in ('tbilisi', 'dubai') else tags.get('name')) or tags.get('name:en')
            if not name:
                continue
            at = (m['lat'], m['lon'])
            same = stations.setdefault(name, [])
            if not any(km(at, s) < 0.5 for s in same):
                same.append(at)
    out = []
    for name, line in sorted(lines.items()):
        seen, ways = Seen(), []
        for _, pieces in sorted(line['rels'], key=lambda x: -x[0]):
            runs = []
            for piece in pieces:
                pts, run = dense(piece), []
                for i, p in enumerate(pts):
                    if seen.has(p):
                        if run:
                            runs.append(run + [p])
                            run = []
                    else:
                        run = run or ([pts[i - 1]] if i else [])
                        run.append(p)
                if run:
                    runs.append(run)
            for run in runs:
                if len(run) > 1 and sum(km(a, b) for a, b in zip(run, run[1:])) > 0.25:
                    ways.append(polyline(simplify(run)))
                    for p in run:
                        seen.add(p)
        colour = COLOURS.get(line['colour'], line['colour'].lower())
        out.append({'line': name, 'colour': colour, 'ways': ways})
    stops = [[n, round(p[0], 5), round(p[1], 5)] for n, ps in sorted(stations.items()) for p in ps]
    path = Path(__file__).parent / f'{city}.json'
    path.write_text(json.dumps({'lines': out, 'stops': stops}, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(city, path.stat().st_size, 'bytes', len(stops), 'stops', {x['line']: len(x['ways']) for x in out})


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2:])
