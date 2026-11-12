// SPDX-License-Identifier: Apache-2.0
/**
 * A DXF file as its group codes and values (docs/spec/viewers.md, CAD drawing › Reads):
 * ASCII (a code line, then a value line) and binary (the `AutoCAD Binary DXF` sentinel,
 * then little-endian codes and typed values). Text is read in the file's code page:
 * UTF-8 when it is valid UTF-8 (every file from AutoCAD 2007 on), else `$DWGCODEPAGE`,
 * else the platform's legacy text reader guesses, loaded only for such a file.
 */

export type Value = string | number

export interface Groups {
  codes: number[]
  values: Value[]
}

const SENTINEL = 'AutoCAD Binary DXF\r\n\x1a\0'

/** whether a group code carries a number (not a string or a binary chunk) */
export function isNumeric(code: number): boolean {
  return (
    (code >= 10 && code <= 99) ||
    (code >= 110 && code <= 299) ||
    (code >= 370 && code <= 409) ||
    (code >= 420 && code <= 429) ||
    (code >= 440 && code <= 469) ||
    (code >= 1010 && code <= 1071)
  )
}

type Kind = 'string' | 'double' | 'int16' | 'int32' | 'int64' | 'bool' | 'binary'

/** how a binary DXF stores a group code's value */
function kindOf(code: number): Kind {
  if (code >= 10 && code <= 59) return 'double'
  if (code >= 60 && code <= 79) return 'int16'
  if (code >= 90 && code <= 99) return 'int32'
  if (code >= 110 && code <= 149) return 'double'
  if (code >= 160 && code <= 169) return 'int64'
  if (code >= 170 && code <= 179) return 'int16'
  if (code >= 210 && code <= 239) return 'double'
  if (code >= 270 && code <= 289) return 'int16'
  if (code >= 290 && code <= 299) return 'bool'
  if (code >= 310 && code <= 319) return 'binary'
  if (code >= 370 && code <= 389) return 'int16'
  if (code >= 400 && code <= 409) return 'int16'
  if (code >= 420 && code <= 429) return 'int32'
  if (code >= 440 && code <= 459) return 'int32'
  if (code >= 460 && code <= 469) return 'double'
  if (code === 1004) return 'binary'
  if (code >= 1010 && code <= 1059) return 'double'
  if (code >= 1060 && code <= 1070) return 'int16'
  if (code === 1071) return 'int32'
  return 'string'
}

/** `$DWGCODEPAGE` values and the encodings TextDecoder knows them by */
const CODE_PAGES: Record<string, string> = {
  ansi_874: 'windows-874',
  ansi_932: 'shift_jis',
  ansi_936: 'gbk',
  ansi_949: 'euc-kr',
  ansi_950: 'big5',
  ansi_1250: 'windows-1250',
  ansi_1251: 'windows-1251',
  ansi_1252: 'windows-1252',
  ansi_1253: 'windows-1253',
  ansi_1254: 'windows-1254',
  ansi_1255: 'windows-1255',
  ansi_1256: 'windows-1256',
  ansi_1257: 'windows-1257',
  ansi_1258: 'windows-1258',
  dos437: 'ibm866',
  dos850: 'windows-1252',
  dos866: 'ibm866',
  dos932: 'shift_jis',
  dos936: 'gbk',
  dos949: 'euc-kr',
  dos950: 'big5',
  big5: 'big5',
  gb2312: 'gbk',
  ksc5601: 'euc-kr',
  'iso8859-1': 'iso-8859-1',
}

function decoderFor(codePage: string | undefined): TextDecoder | null {
  const label = codePage && CODE_PAGES[codePage.trim().toLowerCase()]
  if (!label) return null
  try {
    return new TextDecoder(label)
  } catch {
    return null
  }
}

export function isBinaryDxf(bytes: Uint8Array): boolean {
  if (bytes.length < SENTINEL.length) return false
  for (let i = 0; i < SENTINEL.length; i++) if (bytes[i] !== SENTINEL.charCodeAt(i)) return false
  return true
}

/** the groups of a DXF file, ASCII or binary */
export async function readGroups(bytes: Uint8Array): Promise<Groups> {
  return isBinaryDxf(bytes) ? readBinary(bytes) : readAscii(await decodeAscii(bytes))
}

/** an ASCII file's text in its code page */
async function decodeAscii(bytes: Uint8Array): Promise<string> {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    // not UTF-8: the header, which is ASCII, names the code page
  }
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 256 * 1024))
  const named = /\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n([^\r\n]*)/.exec(head)?.[1]
  const decoder = decoderFor(named)
  if (decoder) return decoder.decode(bytes)
  const { detectLegacyEncoding } = await import('@gladoffice/platform/text-legacy')
  return new TextDecoder(detectLegacyEncoding(bytes)).decode(bytes)
}

function readAscii(text: string): Groups {
  const lines = text.split(/\r?\n/)
  const codes: number[] = []
  const values: Value[] = []
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt(lines[i]!, 10)
    if (!Number.isFinite(code)) throw new Error(`Line ${i + 1} is not a group code.`)
    const raw = lines[i + 1]!
    codes.push(code)
    values.push(isNumeric(code) ? Number.parseFloat(raw) : raw.trim())
    if (code === 0 && values[values.length - 1] === 'EOF') break
  }
  return { codes, values }
}

function readBinary(bytes: Uint8Array): Groups {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let at = SENTINEL.length
  // R12 wrote one-byte group codes: the first group (0 SECTION) then has its string right
  // after a single code byte
  const wide = bytes[at + 1] !== 0x53
  let decoder = new TextDecoder('latin1')
  let version = ''
  const codes: number[] = []
  const values: Value[] = []
  const end = bytes.length
  const need = (n: number) => {
    if (at + n > end) throw new Error('The binary DXF ends in the middle of a group.')
  }
  const readString = () => {
    const stop = bytes.indexOf(0, at)
    if (stop < 0) throw new Error('The binary DXF ends in the middle of a string.')
    const text = decoder.decode(bytes.subarray(at, stop))
    at = stop + 1
    return text
  }
  while (at < end) {
    let code: number
    if (wide) {
      need(2)
      code = view.getUint16(at, true)
      at += 2
    } else {
      need(1)
      code = bytes[at++]!
      if (code === 255) {
        need(2)
        code = view.getUint16(at, true)
        at += 2
      }
    }
    let value: Value
    switch (kindOf(code)) {
      case 'double':
        need(8)
        value = view.getFloat64(at, true)
        at += 8
        break
      case 'int16':
        need(2)
        value = view.getInt16(at, true)
        at += 2
        break
      case 'int32':
        need(4)
        value = view.getInt32(at, true)
        at += 4
        break
      case 'int64':
        need(8)
        value = Number(view.getBigInt64(at, true))
        at += 8
        break
      case 'bool':
        need(1)
        value = bytes[at++]!
        break
      case 'binary': {
        need(1)
        const length = bytes[at++]!
        need(length)
        at += length
        value = ''
        break
      }
      default:
        value = readString()
    }
    codes.push(code)
    values.push(value)
    // the header names the encoding before any text that needs it
    const previous = values[values.length - 2]
    if (code === 1 && previous === '$ACADVER') {
      version = String(value)
      if (version >= 'AC1021') decoder = new TextDecoder('utf-8')
    }
    if (code === 3 && previous === '$DWGCODEPAGE' && version < 'AC1021')
      decoder = decoderFor(String(value)) ?? decoder
    if (code === 0 && value === 'EOF') break
  }
  return { codes, values }
}
