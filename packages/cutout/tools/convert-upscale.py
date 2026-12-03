# SPDX-License-Identifier: Apache-2.0
# Provenance of assets/realesr-general-x4v3_fp16.onnx (ASSET-MODIFICATIONS.md); not run by the build.
# Convert realesr-general-x4v3.pth (SRVGGNetCompact) to ONNX: fp32 and fp16-storage variants.
# Usage: python3 -I convert.py <pth> <outdir>
import sys
import torch
import torch.nn as nn
import torch.nn.functional as F


class Conv(nn.Module):
    def __init__(self, w, b, half):
        super().__init__()
        dtype = torch.float16 if half else torch.float32
        self.register_buffer('w', w.to(dtype))
        self.register_buffer('b', b.to(dtype))
        self.half = half

    def forward(self, x):
        w, b = (self.w.float(), self.b.float()) if self.half else (self.w, self.b)
        return F.conv2d(x, w, b, padding=1)


class PReLU(nn.Module):
    def __init__(self, a, half):
        super().__init__()
        self.register_buffer('a', a.to(torch.float16 if half else torch.float32).view(1, -1, 1, 1))
        self.half = half

    def forward(self, x):
        a = self.a.float() if self.half else self.a
        return torch.where(x >= 0, x, x * a)


class Net(nn.Module):
    def __init__(self, sd, half):
        super().__init__()
        layers = []
        i = 0
        while f'body.{i}.weight' in sd:
            w = sd[f'body.{i}.weight']
            if w.dim() == 4:
                layers.append(Conv(w, sd[f'body.{i}.bias'], half))
            else:
                layers.append(PReLU(w, half))
            i += 1
        self.body = nn.ModuleList(layers)

    def forward(self, x):
        out = x
        for layer in self.body:
            out = layer(out)
        out = F.pixel_shuffle(out, 4)
        return out + F.interpolate(x, scale_factor=4, mode='nearest')


def main():
    pth, outdir = sys.argv[1], sys.argv[2]
    raw = torch.load(pth, map_location='cpu', weights_only=True)
    sd = raw.get('params', raw)
    print('layers', len([k for k in sd if k.endswith('weight')]), 'params', sum(v.numel() for v in sd.values()))
    for half in (False, True):
        net = Net(sd, half).eval()
        x = torch.rand(1, 3, 64, 64)
        name = f'{outdir}/realesr-general-x4v3{"_fp16" if half else ""}.onnx'
        torch.onnx.export(
            net, (x,), name, input_names=['input'], output_names=['output'],
            dynamic_axes={'input': {2: 'h', 3: 'w'}, 'output': {2: 'h4', 3: 'w4'}},
            opset_version=17, do_constant_folding=not half, dynamo=False,
        )
        print('wrote', name)


main()
