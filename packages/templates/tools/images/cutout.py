# SPDX-License-Identifier: MIT
"""Cut the main object out of pictures (IMAGES.md, Cut-outs). Called by cutout.mjs.

    python cutout.py --out-dir <dir> [--model birefnet-general] [--smooth 0] [--min-part 0.0005]
        [--open 0] [--fade side:share,…] <picture>...

--model: birefnet-general (default), birefnet-general-lite (smaller and faster) or
isnet-general-use (MODELS; the same list as CUTOUT_MODELS in cutout-core.mjs).

Writes <dir>/<stem>.png (RGBA) for every picture and prints one JSON line each:
{"in", "out", "model", "rembg", "seconds"}. Needs rembg (CPU), numpy, scipy and Pillow;
the model weights download on first use into U2NET_HOME (default ~/.u2net).
"""

import argparse
import json
import os
import sys
import time

import numpy as np
from PIL import Image
from scipy.ndimage import binary_dilation, binary_opening, gaussian_filter, label

MODELS = ('birefnet-general', 'birefnet-general-lite', 'isnet-general-use')


def refine(rgb, alpha, smooth, min_part, open_px=0, decontaminate=True):
    """Drop specks and thin debris, smooth a ragged edge, free the edge colours of the old ground."""
    a = alpha
    if open_px > 0:
        # thin debris along an outline (narrower than 2 × open_px) goes, the body stays
        body = binary_opening(a >= 0.5, iterations=open_px)
        a = a * binary_dilation(body, iterations=open_px + 1)
    # specks: parts smaller than min_part of the picture's area, with their soft rim
    parts, n = label(a >= 0.5)
    if n > 1:
        sizes = np.bincount(parts.ravel())
        ids = np.nonzero(sizes < min_part * a.size)[0]
        small = np.isin(parts, ids[ids != 0])
        a = np.where(binary_dilation(small, iterations=3) & (parts == 0) | small, 0, a)
    if smooth > 0:
        # blur, then sharpen again around one half: small notches and specks vanish
        a = np.clip((gaussian_filter(a, smooth) - 0.5) / 0.25 + 0.5, 0, 1)
    if not decontaminate:
        return rgb, a
    # the ground near each pixel: a wide blur of the image weighted by how much ground it is
    w = (1 - a) ** 2
    ground = gaussian_filter(rgb * w[..., None], (20, 20, 0)) / np.maximum(
        gaussian_filter(w, 20), 1e-4
    )[..., None]
    a3 = a[..., None]
    # composite = a·F + (1 - a)·ground, solved for F where the pixel is part object
    fg = np.where(a3 > 0.02, (rgb - (1 - a3) * ground) / np.maximum(a3, 0.02), rgb)
    return np.clip(fg, 0, 1), a


def fade(a, spec):
    """Fade the alpha out toward the named sides, where the picture's edge cut the object."""
    h, w = a.shape
    for part in filter(None, spec.split(',')):
        side, share = part.split(':')
        n = max(1, round(float(share) * max(w, h)))
        ramp = np.clip(np.arange(max(w, h)) / n, 0, 1)
        if side == 'top':
            a = a * ramp[:h, None]
        elif side == 'bottom':
            a = a * ramp[:h][::-1, None]
        elif side == 'left':
            a = a * ramp[None, :w]
        elif side == 'right':
            a = a * ramp[:w][None, ::-1]
        else:
            raise ValueError(f'unknown side {side}')
    return a


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out-dir', required=True)
    p.add_argument('--model', default=MODELS[0], choices=MODELS)
    p.add_argument('--smooth', type=float, default=0)
    p.add_argument('--min-part', type=float, default=0.0005)
    p.add_argument('--open', type=int, default=0)
    p.add_argument('--fade', default='', help='side:share,… e.g. bottom:0.08')
    p.add_argument('pictures', nargs='+')
    args = p.parse_args()

    import rembg
    from rembg import new_session, remove

    session = new_session(args.model)
    os.makedirs(args.out_dir, exist_ok=True)
    for path in args.pictures:
        start = time.time()
        source = Image.open(path).convert('RGBA')
        own = np.asarray(source.getchannel('A')).astype(np.float32) / 255
        rgb = np.asarray(source.convert('RGB')).astype(np.float32) / 255
        # a picture that is already transparent keeps its own outline (only cleaned);
        # the model would only see its transparent ground as black
        existing = bool((own < 16 / 255).mean() >= 0.08)
        if existing:
            alpha = own
        else:
            mask = remove(source.convert('RGB'), session=session, only_mask=True)
            alpha = np.asarray(mask.convert('L')).astype(np.float32) / 255
        fg, a = refine(rgb, alpha, args.smooth, args.min_part, args.open, not existing)
        a = fade(a, args.fade)
        rgba = np.concatenate([fg, a[..., None]], axis=2)
        out = os.path.join(args.out_dir, os.path.splitext(os.path.basename(path))[0] + '.png')
        Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), 'RGBA').save(out)
        print(
            json.dumps(
                {
                    'in': path,
                    'out': out,
                    'model': 'existing alpha' if existing else args.model,
                    'rembg': getattr(rembg, '__version__', 'unknown'),
                    'seconds': round(time.time() - start, 1),
                }
            ),
            flush=True,
        )


if __name__ == '__main__':
    sys.exit(main())
