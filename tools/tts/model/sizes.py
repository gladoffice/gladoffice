# SPDX-License-Identifier: Apache-2.0
"""Raw, gzip -9 and Brotli sizes of every variant and voice file.

Usage: <venv>/bin/python -I sizes.py <build-dir>   -> <build-dir>/sizes.json
Brotli: quality 11 with a 24-bit window for files under 40 MB, quality 9 above (q11 on
300 MB takes too long; q9 is what a CDN pre-compression step would realistically use).
"""
import glob
import gzip
import json
import os
import sys

import brotli


def sizes(path):
    data = open(path, "rb").read()
    q = 11 if len(data) < 40e6 else 9
    return dict(raw=len(data), gzip9=len(gzip.compress(data, 9)), brotli=len(brotli.compress(data, quality=q, lgwin=24)), brotli_q=q)


def main():
    root = os.path.abspath(sys.argv[1])
    out = {}
    for p in sorted(glob.glob(os.path.join(root, "model", "*.onnx"))):
        out["model/" + os.path.basename(p)] = sizes(p)
        print(os.path.basename(p), out["model/" + os.path.basename(p)], flush=True)
    vs = sorted(glob.glob(os.path.join(root, "dl", "voices", "*.bin")))
    per = [sizes(p) for p in vs]
    out["voice (each, mean of %d)" % len(vs)] = {k: round(sum(x[k] for x in per) / len(per)) for k in ("raw", "gzip9", "brotli")}
    for name in ("zf_001", "zm_010", "af_maple"):
        out["voices/" + name + ".bin"] = sizes(os.path.join(root, "dl", "voices", name + ".bin"))
    json.dump(out, open(os.path.join(root, "sizes.json"), "w"), indent=1)
    print(json.dumps(out, indent=1))


if __name__ == "__main__":
    main()
