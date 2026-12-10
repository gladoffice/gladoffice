# SPDX-License-Identifier: Apache-2.0
# The network classes below are from NAFNet's basicsr/models/archs/NAFNet_arch.py, MIT,
# Copyright (c) 2022 megvii-model (packages/cutout/assets/denoise/LICENSE-NAFNet).
# Provenance of the denoise pack's nafnet-sidd-w32_fp16.onnx (ASSET-MODIFICATIONS.md); not run by
# the build. Downloads upstream's NAFNet-SIDD-width32 checkpoint (pinned SHA-256), rebuilds the
# network from upstream's Apache-2.0 code (basicsr/models/archs/NAFNet_arch.py, written out here so no
# upstream Python runs) and exports ONNX with fp16 weights cast to float32 inside the graph, so
# inputs, outputs and arithmetic stay float32 (LayerNorm in fp16 drifts; the native IPC refuses
# float16 tensors, docs/spec/native-compute.md).
# Usage: python3 -I convert-nafnet.py <workdir> [<checkpoint already downloaded>]
import hashlib
import os
import sys
import urllib.request

import numpy as np
import onnx
import torch
import torch.nn as nn
import torch.nn.functional as F
from onnx import helper, numpy_helper

# upstream README, table "NAFNet-SIDD-width32" (github.com/megvii-research/NAFNet)
URL = 'https://drive.usercontent.google.com/download?id=1lsByk21Xw-6aW7epCwOQxvm6HYCQZPHZ&export=download&confirm=t'
SHA256 = '89c70e808d1783b6c07911306e106aaf0d4f7f3da8c61078b99ff7f8929a26f4'
# options/test/SIDD/NAFNet-width32.yml
WIDTH, ENC, MIDDLE, DEC = 32, [2, 2, 4, 8], 12, [2, 2, 2, 2]
NAME = 'nafnet-sidd-w32'


class LayerNorm2d(nn.Module):
    def __init__(self, c):
        super().__init__()
        self.weight = nn.Parameter(torch.ones(c))
        self.bias = nn.Parameter(torch.zeros(c))

    def forward(self, x):
        mu = x.mean(1, keepdim=True)
        var = (x - mu).pow(2).mean(1, keepdim=True)
        y = (x - mu) / (var + 1e-6).sqrt()
        return self.weight.view(1, -1, 1, 1) * y + self.bias.view(1, -1, 1, 1)


def gate(x):
    a, b = x.chunk(2, dim=1)
    return a * b


class Block(nn.Module):
    def __init__(self, c):
        super().__init__()
        dw = c * 2
        self.conv1 = nn.Conv2d(c, dw, 1)
        self.conv2 = nn.Conv2d(dw, dw, 3, padding=1, groups=dw)
        self.conv3 = nn.Conv2d(dw // 2, c, 1)
        self.sca = nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Conv2d(dw // 2, dw // 2, 1))
        self.conv4 = nn.Conv2d(c, 2 * c, 1)
        self.conv5 = nn.Conv2d(c, c, 1)
        self.norm1 = LayerNorm2d(c)
        self.norm2 = LayerNorm2d(c)
        self.beta = nn.Parameter(torch.zeros(1, c, 1, 1))
        self.gamma = nn.Parameter(torch.zeros(1, c, 1, 1))

    def forward(self, inp):
        x = gate(self.conv2(self.conv1(self.norm1(inp))))
        x = self.conv3(x * self.sca(x))
        y = inp + x * self.beta
        x = self.conv5(gate(self.conv4(self.norm2(y))))
        return y + x * self.gamma


class NAFNet(nn.Module):
    """Input height and width must be multiples of 16; the page pads (src/upscale-tiles.ts)."""

    def __init__(self):
        super().__init__()
        self.intro = nn.Conv2d(3, WIDTH, 3, padding=1)
        self.ending = nn.Conv2d(WIDTH, 3, 3, padding=1)
        self.encoders, self.downs, self.ups, self.decoders = (nn.ModuleList() for _ in range(4))
        c = WIDTH
        for n in ENC:
            self.encoders.append(nn.Sequential(*[Block(c) for _ in range(n)]))
            self.downs.append(nn.Conv2d(c, 2 * c, 2, 2))
            c *= 2
        self.middle_blks = nn.Sequential(*[Block(c) for _ in range(MIDDLE)])
        for n in DEC:
            self.ups.append(nn.Sequential(nn.Conv2d(c, c * 2, 1, bias=False), nn.PixelShuffle(2)))
            c //= 2
            self.decoders.append(nn.Sequential(*[Block(c) for _ in range(n)]))

    def forward(self, inp):
        x = self.intro(inp)
        skips = []
        for encoder, down in zip(self.encoders, self.downs):
            x = encoder(x)
            skips.append(x)
            x = down(x)
        x = self.middle_blks(x)
        for decoder, up, skip in zip(self.decoders, self.ups, reversed(skips)):
            x = decoder(up(x) + skip)
        return self.ending(x) + inp


def fetch(workdir):
    path = os.path.join(workdir, 'NAFNet-SIDD-width32.pth')
    if not os.path.exists(path):
        urllib.request.urlretrieve(URL, path)
    digest = hashlib.sha256(open(path, 'rb').read()).hexdigest()
    if digest != SHA256:
        sys.exit(f'{path}: SHA-256 {digest}, expected {SHA256}')
    return path


def half_weights(model):
    """float32 initializers stored as float16, each read through a Cast back to float32"""
    graph = model.graph
    casts = []
    for init in graph.initializer:
        if init.data_type != onnx.TensorProto.FLOAT:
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
    workdir = sys.argv[1]
    os.makedirs(workdir, exist_ok=True)
    pth = sys.argv[2] if len(sys.argv) > 2 else fetch(workdir)
    sd = torch.load(pth, map_location='cpu', weights_only=True)['params']
    net = NAFNet().eval()
    net.load_state_dict(sd, strict=True)
    print('params', sum(v.numel() for v in sd.values()))
    fp32 = os.path.join(workdir, f'{NAME}.onnx')
    torch.onnx.export(
        net, (torch.rand(1, 3, 64, 64),), fp32, input_names=['input'], output_names=['output'],
        dynamic_axes={'input': {2: 'h', 3: 'w'}, 'output': {2: 'h', 3: 'w'}},
        opset_version=17, do_constant_folding=True, dynamo=False,
    )
    half = half_weights(onnx.load(fp32))
    onnx.checker.check_model(half)
    out = os.path.join(workdir, f'{NAME}_fp16.onnx')
    onnx.save(half, out)
    print('wrote', fp32, out, os.path.getsize(out))


main()
