// SPDX-License-Identifier: Apache-2.0
// PP-OCRv6's files and the languages each recogniser reads (docs/spec/native-compute.md, OCR with
// the large model). Written by tools/convert-ppocr.py.

export const DETECTOR = 'ppocr-v6-det.onnx'
export const TURN = 'ppocr-turn.onnx'
export const CHARACTERS = 'ppocr-characters.json'

const RECOGNISERS = {
  'ppocr-v6-rec.onnx': 'eng chi_sim chi_tra jpn fra deu spa por ita nld pol ces ind msa',
  'ppocr-v5-korean-rec.onnx': 'eng kor',
  'ppocr-v5-cyrillic-rec.onnx': 'eng rus',
  'ppocr-v5-arabic-rec.onnx': 'eng ara',
  'ppocr-v5-devanagari-rec.onnx': 'eng hin',
  'ppocr-v5-thai-rec.onnx': 'eng tha',
}
export type Recogniser = keyof typeof RECOGNISERS

/** The recogniser that reads all of `langs`, or none. */
export function recogniserFor(langs: readonly string[]): Recogniser | undefined {
  return (Object.keys(RECOGNISERS) as Recogniser[]).find((file) => {
    const read = RECOGNISERS[file].split(' ')
    return langs.length > 0 && langs.every((lang) => read.includes(lang))
  })
}
