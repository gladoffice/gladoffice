# SPDX-License-Identifier: Apache-2.0
# Provenance of the colorize pack's ddcolor-tiny_fp16.onnx (ASSET-MODIFICATIONS.md); not run by
# the build. Downloads upstream's DDColor tiny weights (Hugging Face piddnad/ddcolor_paper_tiny at a
# pinned revision, pinned SHA-256) and upstream's network code at a pinned commit (Apache-2.0:
# ddcolor/model.py and the four arch helpers it imports; nothing else of upstream is imported, so
# none of its training dependencies are needed), and exports ONNX at a fixed 512 × 512 with fp16
# weights cast to float32 inside the graph, so inputs, outputs and arithmetic stay float32 (the
# transformer's LayerNorm and softmax drift in fp16; the native IPC refuses float16 tensors,
# docs/spec/native-compute.md). Input: 1 × 3 × 512 × 512 grey RGB 0–1 (the model normalises it
# itself); output: 1 × 2 × 512 × 512 CIE a*, b* (src/colorize.ts).
# Needs: python3 with torch (2.x, CPU is enough), onnx and numpy; onnxruntime only for the check.
# Usage: python3 -I convert-ddcolor.py <workdir> [<weights already downloaded>]
import hashlib
import os
import sys
import urllib.request

import numpy as np
import onnx
import torch
from onnx import helper, numpy_helper

REVISION = 'cf9fd99c1d7472689ec7413441c1b799a51866a3'
WEIGHTS = f'https://huggingface.co/piddnad/ddcolor_paper_tiny/resolve/{REVISION}/pytorch_model.bin'
SHA256 = '8a1277bc90a1bfbb6d2d83933a9a6bc821931879ca93e26e4fcec12165d41fce'
COMMIT = '2adb63f2656ac41cbdf7b894cddd94121a3faf13'
SOURCE = f'https://raw.githubusercontent.com/piddnad/DDColor/{COMMIT}/'
HELPERS = 'basicsr/archs/ddcolor_arch_utils/'
FILES = ['ddcolor/model.py'] + [HELPERS + n for n in
                                ('unet.py', 'convnext.py', 'transformer_utils.py', 'position_encoding.py')]
# the Hugging Face card's config.json
CONFIG = dict(encoder_name='convnext-t', decoder_name='MultiScaleColorDecoder', input_size=[512, 512],
              num_output_channels=2, last_norm='Spectral', do_normalize=False, num_queries=100,
              num_scales=3, dec_layers=9)
NAME = 'ddcolor-tiny'


def fetch(url, path, fresh=False):
    if fresh or not os.path.exists(path):
        os.makedirs(os.path.dirname(path), exist_ok=True)
        urllib.request.urlretrieve(url, path)
    return path


def network(workdir):
    """upstream's DDColor class, its modules laid out as their own package so its imports resolve"""
    src = os.path.join(workdir, f'ddcolor-{COMMIT[:12]}')
    # fetched again on every run: the commit pins only what is downloaded, and these files run
    for name in FILES:
        fetch(SOURCE + name, os.path.join(src, name), fresh=True)
    for package in ('basicsr', 'basicsr/archs', HELPERS):
        open(os.path.join(src, package, '__init__.py'), 'a').close()
    sys.path.insert(0, src)
    import importlib.util
    spec = importlib.util.spec_from_file_location('ddcolor_model', os.path.join(src, 'ddcolor/model.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.DDColor


def half_weights(model):
    """float32 initializers stored as float16, each read through a Cast back to float32"""
    graph = model.graph
    casts = []
    for init in graph.initializer:
        if init.data_type != onnx.TensorProto.FLOAT or len(init.dims) == 0:
            continue
        value = numpy_helper.to_array(init)
        stored = init.name + '_fp16'
        init.CopyFrom(numpy_helper.from_array(value.astype(np.float16), stored))
        casts.append(helper.make_node('Cast', [stored], [stored[:-5]], to=onnx.TensorProto.FLOAT))
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    return model


def main():
    workdir = os.path.abspath(sys.argv[1])
    os.makedirs(workdir, exist_ok=True)
    weights = sys.argv[2] if len(sys.argv) > 2 else fetch(WEIGHTS, os.path.join(workdir, 'ddcolor_paper_tiny.bin'))
    digest = hashlib.sha256(open(weights, 'rb').read()).hexdigest()
    if digest != SHA256:
        sys.exit(f'{weights}: SHA-256 {digest}, expected {SHA256}')
    net = network(workdir)(**CONFIG).eval()
    state = torch.load(weights, map_location='cpu', weights_only=True)
    net.load_state_dict(state.get('params', state), strict=True)
    print('params', sum(p.numel() for p in net.parameters()))
    fp32 = os.path.join(workdir, f'{NAME}.onnx')
    with torch.no_grad():
        torch.onnx.export(
            net, (torch.rand(1, 3, 512, 512),), fp32, input_names=['input'], output_names=['ab'],
            opset_version=17, do_constant_folding=True, dynamo=False,
        )
    half = half_weights(onnx.load(fp32))
    onnx.checker.check_model(half)
    out = os.path.join(workdir, f'{NAME}_fp16.onnx')
    onnx.save(half, out)
    print('wrote', fp32, out, os.path.getsize(out))
    try:
        import onnxruntime as ort
    except ImportError:
        return
    grey = np.repeat(np.linspace(0, 1, 512 * 512, dtype=np.float32).reshape(1, 1, 512, 512), 3, axis=1)
    with torch.no_grad():
        reference = net(torch.from_numpy(grey)).numpy()
    for path in (fp32, out):
        ab = ort.InferenceSession(path).run(None, {'input': grey})[0]
        print(os.path.basename(path), 'max |Δab| vs torch', float(np.abs(ab - reference).max()))


main()
