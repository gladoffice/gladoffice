# SPDX-License-Identifier: Apache-2.0
# Provenance of the `larger` pack's models (ASSET-MODIFICATIONS.md); not run by the build.
# Both are exported with fp16 weights cast to float32 inside the graph, so inputs, outputs and
# arithmetic stay float32 (the native IPC refuses float16 tensors, docs/spec/native-compute.md).
# Usage: python3 -I convert-larger.py upscale <RealESRGAN_x4plus.pth> <outdir>
#        python3 -I convert-larger.py cutout <folder of ZhengPeng7/BiRefNet_lite> <outdir>
import hashlib
import os
import sys
import types

import numpy as np
import onnx
import torch
import torch.nn as nn
import torch.nn.functional as F
from onnx import helper, numpy_helper

SHA256 = {
    'RealESRGAN_x4plus.pth': '4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1',
    # revision 2ae66b9b0d60c56f52edeb37328a1fa5e425bfcc
    'model.safetensors': '4417d89795250e698c3cb0ae8df15743810065f646f48a694fdfa7ca052d0815',
    'birefnet.py': 'af8568b5be406bf4d2a68a7ed6d72e40f73b37a1fb6fc9ebd71b5b3cbcd069c9',
}


def checked(path):
    data = open(path, 'rb').read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != SHA256[os.path.basename(path)]:
        sys.exit(f'{path}: SHA-256 {digest} is not the expected one')
    return data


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


def deform_conv2d(input, offset, weight, bias=None, stride=(1, 1), padding=0, mask=None):
    """
    torchvision's, for stride 1, with GridSample: ONNX's DeformConv has no DirectML or WebGPU
    kernel. A kernel row at a time, so that memory holds one row's samples and not the kernel's
    """
    assert tuple(stride) == (1, 1)
    _, _, h, w = input.shape
    rows, cols = weight.shape[2:]
    ys = torch.arange(h, dtype=torch.float32).view(1, 1, h, 1)
    xs = torch.arange(w, dtype=torch.float32).view(1, 1, 1, w)
    across = torch.arange(cols, dtype=torch.float32).view(1, cols, 1, 1) - padding
    wide = lambda t: t.permute(0, 2, 3, 1).reshape(1, h, w * cols)
    out = 0
    for r in range(rows):
        at = slice(r * cols, (r + 1) * cols)
        y = wide(ys + (r - padding) + offset[:, 0::2][:, at])
        x = wide(xs + across + offset[:, 1::2][:, at])
        grid = torch.stack((x * (2 / (w - 1)) - 1, y * (2 / (h - 1)) - 1), -1)
        row = F.grid_sample(input, grid, 'bilinear', 'zeros', align_corners=True)
        row = row * wide(mask[:, at]).unsqueeze(1)
        out = out + F.conv2d(row, weight[:, :, r : r + 1], stride=(1, cols))
    return out if bias is None else out + bias.view(1, -1, 1, 1)


def birefnet(folder):
    """
    upstream's network from its pinned file, the libraries it names for training or for one
    call stood in for, so none of them is needed
    """

    def module(name, **names):
        sys.modules[name] = types.ModuleType(name)
        sys.modules[name].__dict__.update(names)

    def rearrange(x, pattern, hg, wg):
        assert pattern == 'b c (hg h) (wg w) -> b (c hg wg) h w', pattern
        b, c, h, w = x.shape
        x = x.view(b, c, hg, h // hg, wg, w // wg).permute(0, 1, 2, 4, 3, 5)
        return x.reshape(b, c * hg * wg, h // hg, w // wg)

    class Config:
        def __init__(self, **_):
            pass

    class Model(nn.Module):
        def __init__(self, *_):
            super().__init__()

        def post_init(self):
            pass

    module('timm')
    module('timm.layers', DropPath=nn.Identity, trunc_normal_=nn.init.trunc_normal_,
           to_2tuple=lambda v: v if isinstance(v, tuple) else (v, v))
    module('einops', rearrange=rearrange)
    module('kornia')
    module('kornia.filters', laplacian=None)
    module('transformers', PretrainedConfig=Config, PreTrainedModel=Model)
    module('torchvision')
    module('torchvision.ops', deform_conv2d=deform_conv2d)
    module('torchvision.models', **dict.fromkeys(
        ['vgg16', 'vgg16_bn', 'VGG16_Weights', 'VGG16_BN_Weights', 'resnet50', 'ResNet50_Weights']))
    module('birefnet')
    module('birefnet.BiRefNet_config', BiRefNetConfig=type('C', (Config,), {'bb_pretrained': False}))
    code = checked(os.path.join(folder, 'birefnet.py'))
    scope = {'__name__': 'birefnet.net', '__package__': 'birefnet'}
    exec(compile(code, 'birefnet.py', 'exec'), scope)
    from safetensors.torch import load
    net = scope['BiRefNet']()
    net.load_state_dict(load(checked(os.path.join(folder, 'model.safetensors'))), strict=True)

    class Mask(nn.Module):
        def __init__(self):
            super().__init__()
            self.net = net

        def forward(self, x):
            return self.net(x)[-1].sigmoid()

    return Mask()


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
    which, source, outdir = sys.argv[1:]
    if which == 'upscale':
        checked(source)
        net = RRDBNet()
        net.load_state_dict(torch.load(source, map_location='cpu', weights_only=True)['params_ema'])
        name, side = 'realesrgan-x4plus', 64
        free = {'input': {2: 'h', 3: 'w'}, 'output': {2: 'h4', 3: 'w4'}}
    else:
        net = birefnet(source)
        name, side, free = 'birefnet-lite', 1024, None
    fp32 = os.path.join(outdir, f'{name}.onnx')
    with torch.no_grad():
        torch.onnx.export(
            net.eval(), (torch.rand(1, 3, side, side),), fp32, input_names=['input'],
            output_names=['output'], dynamic_axes=free, opset_version=17,
            do_constant_folding=True, dynamo=False,
        )
    half = os.path.join(outdir, f'{name}_fp16.onnx')
    onnx.save(half_weights(onnx.load(fp32)), half)
    print(half, os.path.getsize(half), hashlib.sha256(open(half, 'rb').read()).hexdigest())


if __name__ == '__main__':
    main()
