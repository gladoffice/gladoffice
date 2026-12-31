# SPDX-License-Identifier: Apache-2.0
# Provenance of the `larger` pack's ppocr-* files (ASSET-MODIFICATIONS.md); not run by the build.
# Takes PaddlePaddle's official ONNX files (Apache-2.0, pinned SHA-256) and moves the first and
# last steps into each graph, so that only bytes cross the desktop app's port
# (docs/spec/native-compute.md, OCR with the large model). No weight changes.
# Usage: python3 -I convert-ppocr.py <folder with <repository>/inference.{onnx,yml}> <out>
import hashlib
import json
import pathlib
import sys

import numpy as np
import onnx
import yaml
from onnx import TensorProto, helper, numpy_helper

# output name: (huggingface.co/PaddlePaddle/<repository>, revision, inference.onnx's SHA-256)
SOURCES = {
    'ppocr-turn': ('PP-LCNet_x1_0_doc_ori_onnx', '7330ab7039123e46af2dc03154b9969aa412c61d', 'af9a0a4f317ff0709ce752067807f819cb15d883f8ecad89f28df1c6ee2d9c92'),
    'ppocr-v6-det': ('PP-OCRv6_medium_det_onnx', '61323801669c338b7891481ec7bac61ce31b576a', 'eb13b44b25bb36f89528b68720af8a61d9cf381176107f465db1757b65d086e1'),
    'ppocr-v6-rec': ('PP-OCRv6_medium_rec_onnx', '50c7eacafc52fa7bcf4194e8cd08e46f8558504b', '9c09abf0957f7968c7586464b7397b84ad2387a0497a351af40e9acc71b673ba'),
    'ppocr-v5-korean-rec': ('korean_PP-OCRv5_mobile_rec_onnx', '5c6f574b8e2230adf4287b33e736d71b9fabd28e', '92f0b7785e64fc9090106a241cf4c1eb97472824558272751b88a2a4476d3a08'),
    'ppocr-v5-cyrillic-rec': ('cyrillic_PP-OCRv5_mobile_rec_onnx', '2cef88145434beb8afa9dd82d77d799eb1ad7b29', '5371ee1ddaa7983cc62d0818d99e982b6804638c85e4f960d59a574094e172e5'),
    'ppocr-v5-arabic-rec': ('arabic_PP-OCRv5_mobile_rec_onnx', '14aaedcd75825982689ecf5cd64ab33ee083215a', '799113ebf267fbe742deb99eb36e8d42c9ddc5291ceacf92add41b4d52a59110'),
    'ppocr-v5-devanagari-rec': ('devanagari_PP-OCRv5_mobile_rec_onnx', '251aec19e36739540d35e2cc943f6aa7503b98e5', 'cb789212ce96c69d3e74728ae4309d179281d68cb3945d0616b67cafab41c986'),
    'ppocr-v5-thai-rec': ('th_PP-OCRv5_mobile_rec_onnx', '1d4adbbafb1034a2fd6618498575b81ea7b69f69', '27618be66018f8598ac0a526a593f9f1cebf794e7eded93428e8fb016e537f5f'),
}
# ImageNet's, in the order the detector and the turn model were given (inference.yml)
MEAN, STD = [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]


def convert(name, model):
    graph = model.graph
    source, target = graph.input[0].name, graph.output[0].name
    rec = name.endswith('-rec')
    mean, std = ([0.5] * 3, [0.5] * 3) if rec else (MEAN, STD)
    constant = lambda key, value: graph.initializer.append(numpy_helper.from_array(value, key))
    # pixels arrive as RGB, which the turn model was given; the others were trained on OpenCV's BGR
    order = [0, 1, 2] if name == 'ppocr-turn' else [2, 1, 0]
    constant('glad_order', np.array(order, np.int64))
    constant('glad_mean', np.array(mean, np.float32) * 255)
    constant('glad_scale', 1 / (np.array(std, np.float32) * 255))
    first = [
        helper.make_node('Gather', ['pixels', 'glad_order'], ['glad_1'], axis=3),
        helper.make_node('Cast', ['glad_1'], ['glad_2'], to=TensorProto.FLOAT),
        helper.make_node('Sub', ['glad_2', 'glad_mean'], ['glad_3']),
        helper.make_node('Mul', ['glad_3', 'glad_scale'], ['glad_4']),
        helper.make_node('Transpose', ['glad_4'], [source], perm=[0, 3, 1, 2]),
    ]
    info = helper.make_tensor_value_info
    if rec:
        last = [
            helper.make_node('ArgMax', [target], ['glad_5'], axis=2, keepdims=0),
            helper.make_node('Cast', ['glad_5'], ['best'], to=TensorProto.INT32),
            helper.make_node('ReduceMax', [target], ['probability'], axes=[2], keepdims=0),
        ]
        outputs = [
            info('best', TensorProto.INT32, ['n', 't']),
            info('probability', TensorProto.FLOAT, ['n', 't']),
        ]
    elif name == 'ppocr-turn':
        last = [helper.make_node('Identity', [target], ['turns'])]
        outputs = [info('turns', TensorProto.FLOAT, ['n', 4])]
    else:
        constant('glad_255', np.array(255, np.float32))
        last = [
            helper.make_node('Mul', [target, 'glad_255'], ['glad_5']),
            helper.make_node('Cast', ['glad_5'], ['map'], to=TensorProto.UINT8),
        ]
        outputs = [info('map', TensorProto.UINT8, ['n', 1, 'h', 'w'])]
    nodes = first + list(graph.node) + last
    del graph.node[:], graph.input[:], graph.output[:]
    graph.node.extend(nodes)
    graph.input.append(info('pixels', TensorProto.UINT8, ['n', 'h', 'w', 3]))
    graph.output.extend(outputs)
    # before version 4 every constant had to be an input as well
    model.ir_version = max(model.ir_version, 4)
    model.producer_name = 'GladOffice convert-ppocr.py, from ' + SOURCES[name][0]
    onnx.checker.check_model(model)
    return model


def main(folder, out):
    out.mkdir(parents=True, exist_ok=True)
    characters = {}
    for name, (repository, revision, sha256) in SOURCES.items():
        data = (folder / repository / 'inference.onnx').read_bytes()
        if hashlib.sha256(data).hexdigest() != sha256:
            sys.exit(f'{repository}@{revision}: inference.onnx is not the pinned file')
        onnx.save(convert(name, onnx.load_from_string(data)), out / f'{name}.onnx')
        if name.endswith('-rec'):
            config = yaml.safe_load((folder / repository / 'inference.yml').read_text('utf-8'))
            listed = [str(c) for c in config['PostProcess']['character_dict']]
            assert all(len(c) == 1 for c in listed), repository
            characters[f'{name}.onnx'] = ''.join(listed)
    text = json.dumps(characters, ensure_ascii=False)
    (out / 'ppocr-characters.json').write_text(text, 'utf-8')
    for file in sorted(out.glob('ppocr-*')):
        print(hashlib.sha256(file.read_bytes()).hexdigest(), file.stat().st_size, file.name)


main(pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]))
