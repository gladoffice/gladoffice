// SPDX-License-Identifier: Apache-2.0
// QR codes read from a picture (docs/spec/tools.md, QR code), by ZXing-C++ as WebAssembly.

/** RGBA, as a canvas gives it and as the CLI decodes a file */
export interface Picture {
  data: Uint8ClampedArray
  width: number
  height: number
}

/** the texts of the codes in a picture, in the reader's order; empty when there is none */
export type ReadQr = (picture: Picture) => Promise<string[]>

/**
 * A reader with the WebAssembly file that the caller brings: its address, or its bytes. Left
 * alone, the library would fetch it from a CDN.
 */
export async function qrReader(wasm: string | ArrayBuffer): Promise<ReadQr> {
  const { prepareZXingModule, purgeZXingModule, readBarcodes } = await import('zxing-wasm/reader')
  try {
    await prepareZXingModule({
      overrides: typeof wasm === 'string' ? { locateFile: () => wasm } : { wasmBinary: wasm },
      fireImmediately: true,
    })
  } catch (error) {
    // it keeps the failed load, and the next call would get that one
    purgeZXingModule()
    throw error
  }
  const read = async (picture: Picture) => {
    const found = await readBarcodes(picture as ImageData, {
      formats: ['QRCode'],
      textMode: 'Plain',
    })
    return [...new Set(found.map(({ text }) => text))]
  }
  return async (picture) => {
    const texts = await read(picture)
    // grain, as of a picture taken in the dark, is gone at half the size
    return texts.length || Math.min(picture.width, picture.height) < 50
      ? texts
      : read(half(picture))
  }
}

function half({ data, width, height }: Picture): Picture {
  const [w, h] = [width >> 1, height >> 1]
  const out = new Uint8ClampedArray(w * h * 4)
  const below = width * 4
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w * 4; x++) {
      const at = y * 2 * below + (x >> 2) * 8 + (x & 3)
      out[y * w * 4 + x] =
        (data[at]! + data[at + 4]! + data[at + below]! + data[at + below + 4]!) / 4
    }
  return { data: out, width: w, height: h }
}
