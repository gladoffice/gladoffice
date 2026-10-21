# SPDX-License-Identifier: MIT
"""Pixel measures for the cut-out candidates scan (tools/images/cutout-candidates.mjs).

    python cutout-measure.py <jobs.json> <out.json> [--workers 3]

A job: {"key", "path", "region": {x0, y0, x1, y1} (fractions), "ellipse": bool,
"alpha": optional path of a cut-out PNG of the whole picture}. For the visible region of
the picture it measures, in CIE L*a*b*:
- ring: the band just inside the outline (an ellipse's rim, else the 5 % border), its
  median colour and how uniform it is (share of its pixels within 12 of the median);
- centre: how far the middle (inner half) is from the ring's colour;
- sides: the median colour of a 4 % band along each side;
- with "alpha": the object's share hidden by the crop and the sides where the crop cuts
  through it.
"""

import json
import sys
from concurrent.futures import ProcessPoolExecutor

import numpy as np
from PIL import Image

SIDE = 256  # pictures are measured with their longest side this long


def lab(rgb):
    c = rgb.astype(np.float64) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 216 / 24389, np.cbrt(xyz), (24389 / 27 * xyz + 16) / 116)
    return np.stack(
        [116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], -1
    )


def load(path):
    im = Image.open(path)
    im.draft('RGB', (SIDE, SIDE))
    im = im.convert('RGBA')
    im.thumbnail((SIDE, SIDE))
    return np.asarray(im)


def measure(job):
    try:
        px = load(job['path'])
    except Exception as e:  # an unreadable picture is reported, not fatal
        return {'key': job['key'], 'error': str(e)}
    h, w = px.shape[:2]
    r = job['region']
    x0, x1 = int(r['x0'] * w), max(int(r['x0'] * w) + 2, int(round(r['x1'] * w)))
    y0, y1 = int(r['y0'] * h), max(int(r['y0'] * h) + 2, int(round(r['y1'] * h)))
    patch = px[y0:y1, x0:x1]
    ph, pw = patch.shape[:2]
    L = lab(patch[..., :3])
    opaque = patch[..., 3] >= 128
    yy, xx = np.mgrid[0:ph, 0:pw]
    if job.get('ellipse'):
        d = np.hypot((xx + 0.5 - pw / 2) / (pw / 2), (yy + 0.5 - ph / 2) / (ph / 2))
        ring = (d >= 0.86) & (d <= 0.97)
        centre = d <= 0.5
    else:
        b = max(1, round(0.05 * min(pw, ph)))
        ring = (xx < b) | (xx >= pw - b) | (yy < b) | (yy >= ph - b)
        centre = (abs(xx + 0.5 - pw / 2) <= pw / 4) & (abs(yy + 0.5 - ph / 2) <= ph / 4)
    out = {'key': job['key'], 'transparent': float(1 - opaque.mean())}
    ring &= opaque
    if ring.sum() >= 8:
        med = np.median(L[ring], axis=0)
        dist = np.linalg.norm(L[ring] - med, axis=1)
        cen = L[centre & opaque]
        out['ring'] = {
            'lab': [round(float(v), 2) for v in med],
            'uniform': round(float((dist <= 12).mean()), 3),
        }
        if len(cen):
            cd = np.linalg.norm(cen - med, axis=1)
            out['centre'] = round(float(np.median(cd)), 2)
    band = max(1, round(0.04 * min(pw, ph)))
    sides = {
        'top': L[:band],
        'bottom': L[-band:],
        'left': L[:, :band],
        'right': L[:, -band:],
    }
    out['sides'] = {
        k: [round(float(v), 2) for v in np.median(v.reshape(-1, 3), axis=0)] for k, v in sides.items()
    }
    if job.get('alpha'):
        a = np.asarray(Image.open(job['alpha']).getchannel('A').resize((w, h))) >= 128
        total = a.sum()
        inside = a[y0:y1, x0:x1].sum()
        out['object'] = {
            'coverage': round(float(total / a.size), 3),
            'hidden': round(float(1 - inside / total), 3) if total else 0,
        }
        cut = []
        e = 2  # pixels on both sides of a crop edge
        if y0 > e and a[y0 - e : y0, x0:x1].mean() > 0.02 and a[y0 : y0 + e, x0:x1].mean() > 0.02:
            cut.append('top')
        if y1 < h - e and a[y1 : y1 + e, x0:x1].mean() > 0.02 and a[y1 - e : y1, x0:x1].mean() > 0.02:
            cut.append('bottom')
        if x0 > e and a[y0:y1, x0 - e : x0].mean() > 0.02 and a[y0:y1, x0 : x0 + e].mean() > 0.02:
            cut.append('left')
        if x1 < w - e and a[y0:y1, x1 : x1 + e].mean() > 0.02 and a[y0:y1, x1 - e : x1].mean() > 0.02:
            cut.append('right')
        out['object']['cut'] = cut
        if job.get('ellipse'):
            inside = a[y0:y1, x0:x1][: d.shape[0], : d.shape[1]]
            out['object']['inMask'] = round(float(inside[d <= 1].mean()), 3)
    return out


def main():
    jobs = json.load(open(sys.argv[1]))
    workers = int(sys.argv[sys.argv.index('--workers') + 1]) if '--workers' in sys.argv else 3
    with ProcessPoolExecutor(workers) as pool:
        results = list(pool.map(measure, jobs, chunksize=32))
    json.dump(results, open(sys.argv[2], 'w'))


if __name__ == '__main__':
    main()
