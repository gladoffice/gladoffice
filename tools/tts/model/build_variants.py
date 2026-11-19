# SPDX-License-Identifier: Apache-2.0
"""Build the Kokoro v1.1-zh variants from the downloaded ONNX files.

Usage: <venv>/bin/python -I build_variants.py <build-dir> [variant ...]
Reads <build-dir>/dl/onnx/*.onnx, writes <build-dir>/model/<variant>.onnx.

Variants (see README.md for the reasoning and every graph edit):
  fp32       the upstream fp32 graph (reference)
  q8         onnx-community's dynamic int8 graph (model_quantized.onnx)
Every variant gets edit 1 (strip_docs): node doc_strings removed.
  q8-own     onnxruntime quantize_dynamic on fp32 (size comparison only)
  q4-mmnb    MatMulNBits int4 (block 32) on MatMul, then dynamic int8 on the rest (comparison only)
  q4         weight-only int4: every large fp32 weight stored as packed 4-bit values with one
             fp16 scale per 32 weights, unpacked by plain opset-17 ops that onnxruntime
             constant-folds at session creation (the network then runs in fp32)
  q4b64      as q4 with 64-weight blocks
  q8w        as q4 with int8 values (one byte per weight)
"""
import os
import shutil
import sys

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper

MIN_ELEMS = 4096  # smaller tensors (biases, norms, tiny convs) stay fp32


def strip_docs(path):
    """Edit 1: drop every node doc_string (the exporter's Python stack traces, ~14 MB, with the
    exporter's local paths). Metadata only; the computation is unchanged."""
    m = onnx.load(path)

    def walk(graph):
        graph.doc_string = ""
        for n in graph.node:
            n.doc_string = ""
            for a in n.attribute:
                if a.type == onnx.AttributeProto.GRAPH:
                    walk(a.g)
                for sub in a.graphs:
                    walk(sub)

    walk(m.graph)
    m.doc_string = ""
    onnx.save(m, path)


def quant_blocks(w, bits, block):
    """Symmetric per-block quantization with a small clipping search (minimum squared error)."""
    flat = w.astype(np.float32).ravel()
    n = flat.size
    nb = -(-n // block)
    x = np.zeros(nb * block, np.float32)
    x[:n] = flat
    x = x.reshape(nb, block)
    qmax = (1 << (bits - 1)) - 1  # 7 or 127
    amax = np.abs(x).max(axis=1, keepdims=True)
    amax[amax == 0] = 1e-8
    best_err = None
    best_q = best_s = None
    for r in (1.0, 0.95, 0.9, 0.85, 0.8, 0.75) if bits == 4 else (1.0,):
        s = (amax * r / qmax).astype(np.float16).astype(np.float32)
        s[s == 0] = np.float32(np.finfo(np.float16).tiny)
        q = np.clip(np.round(x / s), -qmax - 1, qmax)
        err = ((q * s - x) ** 2).sum(axis=1, keepdims=True)
        if best_err is None:
            best_err, best_q, best_s = err, q, s
        else:
            better = err < best_err
            best_err = np.where(better, err, best_err)
            best_q = np.where(better, q, best_q)
            best_s = np.where(better, s, best_s)
    return best_q.astype(np.int8), best_s.astype(np.float16), n


def weight_only(src, dst, bits, block):
    m = onnx.load(src)
    g = m.graph
    consts = {}

    def const(name, arr):
        if name not in consts:
            consts[name] = numpy_helper.from_array(np.asarray(arr), name)
            g.initializer.append(consts[name])
        return name

    keep, new_nodes = [], []
    stats = dict(tensors=0, weights=0)
    for t in list(g.initializer):
        if t.data_type != TensorProto.FLOAT or int(np.prod(t.dims)) < MIN_ELEMS:
            keep.append(t)
            continue
        w = numpy_helper.to_array(t)
        q, s, n = quant_blocks(w, bits, block)
        stats["tensors"] += 1
        stats["weights"] += n
        base = t.name + "__wq"
        if bits == 4:
            u = (q.astype(np.int16) + 8).astype(np.uint8).ravel()  # 0..15
            packed = (u[0::2] << 4) | u[1::2]
            qi = numpy_helper.from_array(packed, base + "_packed")
        else:
            qi = numpy_helper.from_array(q, base + "_int8")
        si = numpy_helper.from_array(s, base + "_scale")
        keep += [qi, si]
        o = lambda k: f"{base}_{k}"
        nodes = [helper.make_node("Cast", [qi.name], [o("i32")], to=TensorProto.INT32)]
        if bits == 4:
            nodes += [
                helper.make_node("Div", [o("i32"), const("wq_c16", np.array([16], np.int32))], [o("hi")]),
                helper.make_node("Mod", [o("i32"), const("wq_c16", np.array([16], np.int32))], [o("lo")]),
                helper.make_node("Unsqueeze", [o("hi"), const("wq_ax1", np.array([1], np.int64))], [o("hi2")]),
                helper.make_node("Unsqueeze", [o("lo"), const("wq_ax1", np.array([1], np.int64))], [o("lo2")]),
                helper.make_node("Concat", [o("hi2"), o("lo2")], [o("u")], axis=1),
                helper.make_node("Cast", [o("u")], [o("uf")], to=TensorProto.FLOAT),
                helper.make_node("Sub", [o("uf"), const("wq_c8f", np.array([8], np.float32))], [o("qf")]),
            ]
        else:
            nodes += [helper.make_node("Cast", [o("i32")], [o("qf")], to=TensorProto.FLOAT)]
        nb = s.shape[0]
        nodes += [
            helper.make_node("Reshape", [o("qf"), const(f"wq_shape_{nb}x{block}", np.array([nb, block], np.int64))], [o("qb")]),
            helper.make_node("Cast", [si.name], [o("sf")], to=TensorProto.FLOAT),
            helper.make_node("Mul", [o("qb"), o("sf")], [o("deq")]),
            helper.make_node("Reshape", [o("deq"), const("wq_flat", np.array([-1], np.int64))], [o("flat")]),
            helper.make_node("Slice", [o("flat"), const("wq_zero", np.array([0], np.int64)), const(f"wq_n{n}", np.array([n], np.int64))], [o("cut")]),
            helper.make_node("Reshape", [o("cut"), const("wq_shape_" + "x".join(map(str, t.dims)), np.array(list(t.dims), np.int64))], [t.name]),
        ]
        new_nodes += nodes
    del g.initializer[:]
    g.initializer.extend(keep + [c for c in consts.values() if c not in keep])
    # Dequantization nodes first, then the original graph (topological order).
    old = list(g.node)
    del g.node[:]
    g.node.extend(new_nodes + old)
    onnx.checker.check_model(m)
    onnx.save(m, dst)
    print(f"{os.path.basename(dst)}: {stats['tensors']} tensors, {stats['weights']} weights quantized")


def main():
    root = os.path.abspath(sys.argv[1])
    want = sys.argv[2:] or ["fp32", "q8", "q4"]
    dl = os.path.join(root, "dl", "onnx")
    out = os.path.join(root, "model")
    os.makedirs(out, exist_ok=True)
    fp32 = os.path.join(dl, "model.onnx")
    for v in want:
        dst = os.path.join(out, v + ".onnx")
        if v == "fp32":
            shutil.copyfile(fp32, dst)
        elif v == "q8":
            shutil.copyfile(os.path.join(dl, "model_quantized.onnx"), dst)
        elif v == "q8-own":
            from onnxruntime.quantization import QuantType, quantize_dynamic

            quantize_dynamic(fp32, dst, weight_type=QuantType.QInt8)
        elif v == "q4-mmnb":
            from onnxruntime.quantization import QuantType, quantize_dynamic
            from onnxruntime.quantization.matmul_nbits_quantizer import MatMulNBitsQuantizer

            q = MatMulNBitsQuantizer(onnx.load(fp32), block_size=32, is_symmetric=True)
            q.process()
            mid = dst + ".mid.onnx"
            q.model.save_model_to_file(mid, False)
            mm = onnx.load(mid)
            print("MatMulNBits nodes:", sum(n.op_type == "MatMulNBits" for n in mm.graph.node))
            quantize_dynamic(mid, dst, weight_type=QuantType.QInt8)
            os.remove(mid)
        elif v == "q4":
            weight_only(fp32, dst, 4, 32)
        elif v == "q4b64":
            weight_only(fp32, dst, 4, 64)
        elif v == "q8w":
            weight_only(fp32, dst, 8, 32)
        else:
            raise SystemExit("unknown variant " + v)
        strip_docs(dst)
        print(v, os.path.getsize(dst))


if __name__ == "__main__":
    main()
