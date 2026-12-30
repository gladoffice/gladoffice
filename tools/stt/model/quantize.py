# SPDX-License-Identifier: Apache-2.0
"""Make the shipped variants of export.py's fp32 graphs.

Usage: python3 -I quantize.py <onnx-dir>/<model> <out-dir>/<model> int8|fp16
  int8  dynamic int8 weights (onnxruntime.quantization), the web and CPU variant
  fp16  float16 weights and compute with fp32 inputs and outputs, the GPU variant
"""
import os
import shutil
import sys

import onnx
from onnxruntime.quantization import QuantType, quantize_dynamic


def int8(src, dst):
    # MatMul and Gather (the token embedding, read by both the embedding and the logits)
    quantize_dynamic(src, dst, weight_type=QuantType.QInt8, op_types_to_quantize=['MatMul', 'Gather', 'Conv'])


def fp16(src, dst):
    from onnxconverter_common import float16  # dev-time only, not needed for int8
    model = float16.convert_float_to_float16(onnx.load(src), keep_io_types=True)
    onnx.save(model, dst)


def main():
    src, dst, kind = sys.argv[1], sys.argv[2], sys.argv[3]
    os.makedirs(dst, exist_ok=True)
    for graph in ('encoder.onnx', 'decoder.onnx'):
        (int8 if kind == 'int8' else fp16)(os.path.join(src, graph), os.path.join(dst, graph))
        print(graph, os.path.getsize(os.path.join(dst, graph)))
    shutil.copy(os.path.join(src, 'config.json'), os.path.join(dst, 'config.json'))


if __name__ == '__main__':
    main()
