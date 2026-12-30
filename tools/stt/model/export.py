# SPDX-License-Identifier: Apache-2.0
"""Export OpenAI Whisper checkpoints to the two ONNX graphs @gladoffice/stt runs.

Usage: python3 -I export.py <dl-dir> <out-dir> <model> [--fp16]
  <dl-dir>  what fetch.py downloaded (checked against its SHA-256 pins)
  <model>   base | small | large-v3-turbo

Writes <out-dir>/<model>/{encoder.onnx, decoder.onnx, config.json} in fp32 (quantize.py
makes the shipped int8 or fp16 files). Our own module mirrors openai/whisper's model.py so the
checkpoint loads without the whisper package; the graphs differ from it only in what they
return (README.md, Graph interface).
"""
import base64
import gzip
import json
import math
import os
import sys

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

# `-I` leaves the script's own folder off the path; only fetch.py is imported from it
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch import ALIGNMENT_HEADS, verify  # noqa: E402


class Attention(nn.Module):
    def __init__(self, sd, p, heads):
        super().__init__()
        self.heads = heads
        self.q = nn.Linear(*sd[f'{p}.query.weight'].shape[::-1])
        self.k = nn.Linear(*sd[f'{p}.key.weight'].shape[::-1], bias=False)
        self.v = nn.Linear(*sd[f'{p}.value.weight'].shape[::-1])
        self.o = nn.Linear(*sd[f'{p}.out.weight'].shape[::-1])
        for name, mod in (('query', self.q), ('key', self.k), ('value', self.v), ('out', self.o)):
            mod.weight.data = sd[f'{p}.{name}.weight'].float()
            if mod.bias is not None:
                mod.bias.data = sd[f'{p}.{name}.bias'].float()

    def split(self, x):
        b, n, d = x.shape
        return x.view(b, n, self.heads, d // self.heads).permute(0, 2, 1, 3)

    def attend(self, q, k, v, mask=None):
        # whisper scales q and k by d_head^-0.25 each; the alignment heads read these logits
        scale = (q.shape[-1]) ** -0.25
        qk = (q * scale) @ (k * scale).transpose(-1, -2)
        if mask is not None:
            qk = qk + mask
        w = F.softmax(qk.float(), dim=-1)
        out = (w @ v).permute(0, 2, 1, 3).flatten(start_dim=2)
        return self.o(out), qk


def layer_norm(sd, p):
    ln = nn.LayerNorm(sd[f'{p}.weight'].shape[0])
    ln.weight.data = sd[f'{p}.weight'].float()
    ln.bias.data = sd[f'{p}.bias'].float()
    return ln


def mlp(sd, p):
    a = nn.Linear(*sd[f'{p}.0.weight'].shape[::-1])
    b = nn.Linear(*sd[f'{p}.2.weight'].shape[::-1])
    a.weight.data, a.bias.data = sd[f'{p}.0.weight'].float(), sd[f'{p}.0.bias'].float()
    b.weight.data, b.bias.data = sd[f'{p}.2.weight'].float(), sd[f'{p}.2.bias'].float()
    return nn.Sequential(a, nn.GELU(), b)


class EncoderBlock(nn.Module):
    def __init__(self, sd, p, heads):
        super().__init__()
        self.attn = Attention(sd, f'{p}.attn', heads)
        self.attn_ln = layer_norm(sd, f'{p}.attn_ln')
        self.mlp = mlp(sd, f'{p}.mlp')
        self.mlp_ln = layer_norm(sd, f'{p}.mlp_ln')

    def forward(self, x):
        h = self.attn_ln(x)
        a = self.attn
        x = x + a.attend(a.split(a.q(h)), a.split(a.k(h)), a.split(a.v(h)))[0]
        return x + self.mlp(self.mlp_ln(x))


class Encoder(nn.Module):
    """mel [1, n_mels, 3000] -> every decoder layer's cross-attention keys and values"""

    def __init__(self, sd, dims):
        super().__init__()
        self.conv1 = nn.Conv1d(dims['n_mels'], dims['n_audio_state'], 3, padding=1)
        self.conv2 = nn.Conv1d(dims['n_audio_state'], dims['n_audio_state'], 3, stride=2, padding=1)
        for name, conv in (('conv1', self.conv1), ('conv2', self.conv2)):
            conv.weight.data = sd[f'encoder.{name}.weight'].float()
            conv.bias.data = sd[f'encoder.{name}.bias'].float()
        self.register_buffer('pos', sd['encoder.positional_embedding'].float())
        heads = dims['n_audio_head']
        self.blocks = nn.ModuleList(
            EncoderBlock(sd, f'encoder.blocks.{i}', heads) for i in range(dims['n_audio_layer'])
        )
        self.ln_post = layer_norm(sd, 'encoder.ln_post')
        # the cross-attention projections run once per window here, not once per token
        n = dims['n_text_layer']
        self.cross = nn.ModuleList(
            Attention(sd, f'decoder.blocks.{i}.cross_attn', dims['n_text_head']) for i in range(n)
        )

    def forward(self, mel):
        x = F.gelu(self.conv1(mel))
        x = F.gelu(self.conv2(x)).permute(0, 2, 1) + self.pos
        for block in self.blocks:
            x = block(x)
        x = self.ln_post(x)
        k = torch.stack([c.k(x) for c in self.cross])
        v = torch.stack([c.v(x) for c in self.cross])
        return k, v


class DecoderBlock(nn.Module):
    def __init__(self, sd, p, heads):
        super().__init__()
        self.attn = Attention(sd, f'{p}.attn', heads)
        self.attn_ln = layer_norm(sd, f'{p}.attn_ln')
        self.cross = Attention(sd, f'{p}.cross_attn', heads)
        self.cross_ln = layer_norm(sd, f'{p}.cross_attn_ln')
        self.mlp = mlp(sd, f'{p}.mlp')
        self.mlp_ln = layer_norm(sd, f'{p}.mlp_ln')


class Decoder(nn.Module):
    """tokens + self-attention cache + cross keys/values -> last logits, grown cache, alignment qk"""

    def __init__(self, sd, dims, heads_mask):
        super().__init__()
        self.emb = nn.Parameter(sd['decoder.token_embedding.weight'].float())
        self.register_buffer('pos', sd['decoder.positional_embedding'].float())
        heads = dims['n_text_head']
        self.blocks = nn.ModuleList(
            DecoderBlock(sd, f'decoder.blocks.{i}', heads) for i in range(dims['n_text_layer'])
        )
        self.ln = layer_norm(sd, 'decoder.ln')
        self.align = [(int(l), int(h)) for l, h in zip(*np.nonzero(heads_mask))]

    def forward(self, tokens, self_k, self_v, cross_k, cross_v):
        past = self_k.shape[2]
        n = tokens.shape[1]
        steps = torch.arange(n) + past
        x = self.emb[tokens] + self.pos[steps]
        # a new token sees every cached one and the new ones up to itself
        keys = torch.arange(n + past)
        mask = torch.where(keys[None, :] > steps[:, None], float('-inf'), 0.0)
        new_k, new_v, qks = [], [], {}
        for i, block in enumerate(self.blocks):
            h = block.attn_ln(x)
            a = block.attn
            k = torch.cat([self_k[i], a.k(h)], dim=1)
            v = torch.cat([self_v[i], a.v(h)], dim=1)
            new_k.append(k)
            new_v.append(v)
            x = x + a.attend(a.split(a.q(h)), a.split(k), a.split(v), mask)[0]
            c = block.cross
            out, qk = c.attend(c.split(c.q(block.cross_ln(x))), c.split(cross_k[i]), c.split(cross_v[i]))
            qks[i] = qk[0]
            x = x + out
            x = x + block.mlp(block.mlp_ln(x))
        x = self.ln(x[:, -1:, :])
        logits = (x @ self.emb.t())[:, 0, :]
        qk = torch.stack([qks[l][h] for l, h in self.align])
        return logits, torch.stack(new_k), torch.stack(new_v), qk


def heads_mask(name, dims):
    raw = gzip.decompress(base64.b85decode(ALIGNMENT_HEADS[name]))
    return np.frombuffer(raw, dtype=bool).reshape(dims['n_text_layer'], dims['n_text_head'])


def main():
    dl, out, name = sys.argv[1], sys.argv[2], sys.argv[3]
    verify(dl, f'{name}.pt')
    ck = torch.load(os.path.join(dl, f'{name}.pt'), map_location='cpu', weights_only=True)
    dims, sd = ck['dims'], ck['model_state_dict']
    mask = heads_mask(name, dims)
    enc, dec = Encoder(sd, dims).eval(), Decoder(sd, dims, mask).eval()
    folder = os.path.join(out, name)
    os.makedirs(folder, exist_ok=True)
    L, D = dims['n_text_layer'], dims['n_text_state']
    mel = torch.zeros(1, dims['n_mels'], 3000)
    with torch.no_grad():
        torch.onnx.export(
            enc, (mel,), os.path.join(folder, 'encoder.onnx'), dynamo=False, opset_version=17,
            input_names=['mel'], output_names=['cross_k', 'cross_v'],
        )
        ck_, cv_ = enc(mel)
        tokens = torch.tensor([[50258, 50259]], dtype=torch.int64)
        sk = torch.zeros(L, 1, 3, D)
        torch.onnx.export(
            dec, (tokens, sk, sk, ck_, cv_), os.path.join(folder, 'decoder.onnx'),
            dynamo=False, opset_version=17,
            input_names=['tokens', 'self_k', 'self_v', 'cross_k', 'cross_v'],
            output_names=['logits', 'new_self_k', 'new_self_v', 'alignment'],
            dynamic_axes={
                'tokens': {1: 'n'}, 'self_k': {2: 'past'}, 'self_v': {2: 'past'},
                'new_self_k': {2: 'total'}, 'new_self_v': {2: 'total'}, 'alignment': {1: 'n'},
            },
        )
    config = {
        'model': name,
        'n_mels': dims['n_mels'],
        'n_vocab': dims['n_vocab'],
        'n_text_ctx': dims['n_text_ctx'],
        'n_text_layer': L,
        'n_text_state': D,
        'alignment_heads': len(dec.align),
    }
    with open(os.path.join(folder, 'config.json'), 'w') as f:
        json.dump(config, f, indent=1)
    print(name, config)


if __name__ == '__main__':
    main()
