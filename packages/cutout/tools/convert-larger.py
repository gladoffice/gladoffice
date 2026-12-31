# SPDX-License-Identifier: Apache-2.0
# Provenance of the `larger` pack's model (ASSET-MODIFICATIONS.md); not run by the build.
# Exported with fp16 weights cast to float32 inside the graph, so inputs, outputs and
# arithmetic stay float32 (the native IPC refuses float16 tensors, docs/spec/native-compute.md).
# Usage: python3 -I convert-larger.py <RealESRGAN_x4plus.pth> <outdir>
import hashlib
import os
import sys

import numpy as np
import onnx
import torch
import torch.nn as nn
import torch.nn.functional as F
from onnx import helper, numpy_helper

SHA256 = '4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1'


class RRDBNet(nn.Module):
    """Real-ESRGAN x4plus (23 blocks of three dense blocks, 64 features, 32 growing)"""

    class Dense(nn.Module):
        def __init__(self):
            super().__init__()
            for i in range(1, 6):
                setattr(self, f'conv{i}', nn.Conv2d(32 + 32 * i, 32 if i < 5 else 64, 3, 1, 1))

        def forward(self, x):
            seen = [x]
            for i in range(1, 5):
                y = getattr(self, f'conv{i}')(torch.cat(seen, 1))
                seen.append(F.leaky_relu(y, 0.2))
            return self.conv5(torch.cat(seen, 1)) * 0.2 + x

    class Block(nn.Module):
        def __init__(self):
            super().__init__()
            for i in range(1, 4):
                setattr(self, f'rdb{i}', RRDBNet.Dense())

        def forward(self, x):
            return self.rdb3(self.rdb2(self.rdb1(x))) * 0.2 + x

    def __init__(self):
        super().__init__()
        self.conv_first = nn.Conv2d(3, 64, 3, 1, 1)
        self.body = nn.Sequential(*[RRDBNet.Block() for _ in range(23)])
        for name in ('conv_body', 'conv_up1', 'conv_up2', 'conv_hr'):
            setattr(self, name, nn.Conv2d(64, 64, 3, 1, 1))
        self.conv_last = nn.Conv2d(64, 3, 3, 1, 1)

    def forward(self, x):
        x = self.conv_first(x)
        x = x + self.conv_body(self.body(x))
        for up in (self.conv_up1, self.conv_up2):
            x = F.leaky_relu(up(F.interpolate(x, scale_factor=2, mode='nearest')), 0.2)
        return self.conv_last(F.leaky_relu(self.conv_hr(x), 0.2))


def half_weights(model):
    """float32 initializers stored as float16, each read through a Cast back to float32"""
    casts = []
    for init in model.graph.initializer:
        if init.data_type != onnx.TensorProto.FLOAT:
            continue
        value = numpy_helper.to_array(init)
        half = value.astype(np.float16)
        assert np.isfinite(half).all(), init.name
        name = init.name
        init.CopyFrom(numpy_helper.from_array(half, name + '_fp16'))
        casts.append(helper.make_node('Cast', [name + '_fp16'], [name], to=onnx.TensorProto.FLOAT))
    nodes = casts + list(model.graph.node)
    del model.graph.node[:]
    model.graph.node.extend(nodes)
    onnx.checker.check_model(model)
    return model


def main():
    source, outdir = sys.argv[1:]
    digest = hashlib.sha256(open(source, 'rb').read()).hexdigest()
    if digest != SHA256:
        sys.exit(f'{source}: SHA-256 {digest}, expected {SHA256}')
    net = RRDBNet()
    net.load_state_dict(torch.load(source, map_location='cpu', weights_only=True)['params_ema'])
    name = 'realesrgan-x4plus'
    free = {'input': {2: 'h', 3: 'w'}, 'output': {2: 'h4', 3: 'w4'}}
    fp32 = os.path.join(outdir, f'{name}.onnx')
    with torch.no_grad():
        torch.onnx.export(
            net.eval(), (torch.rand(1, 3, 64, 64),), fp32, input_names=['input'],
            output_names=['output'], dynamic_axes=free, opset_version=17,
            do_constant_folding=True, dynamo=False,
        )
    half = os.path.join(outdir, f'{name}_fp16.onnx')
    onnx.save(half_weights(onnx.load(fp32)), half)
    print(half, os.path.getsize(half), hashlib.sha256(open(half, 'rb').read()).hexdigest())


if __name__ == '__main__':
    main()
