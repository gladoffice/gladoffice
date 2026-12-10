// SPDX-License-Identifier: Apache-2.0
// The native spreadsheet engines a page started (docs/spec/native-compute.md, Sheets, Its own
// process). An editor frame that the shell removes runs no more code, so its engines'
// `dispose` never comes; the shell, which outlives the frame, ends them. Kept apart from
// native-sheets.ts so that the shell loads only this.
import { invokeNative } from './native-compute'

const ENGINES = Symbol.for('gladoffice.nativeSheetsEngines')

/** The ids of the native engines running for the page `win`, as a live set. */
export function pageSheetsEngines(win: object = globalThis): Set<string> {
  const page = win as { [ENGINES]?: Set<string> }
  return (page[ENGINES] ??= new Set())
}

const isBytes = (value: unknown): value is Uint8Array => ArrayBuffer.isView(value)

/** A call as the native frame: its JSON with byte arrays as `{$bytes: [offset, length]}`. */
export function encodeCall(meta: object): Uint8Array {
  const blobs: Uint8Array[] = []
  let offset = 0
  const json = JSON.stringify(meta, (_key, value: unknown) => {
    if (!isBytes(value)) return value
    blobs.push(value)
    offset += value.byteLength
    return { $bytes: [offset - value.byteLength, value.byteLength] }
  })
  const head = new TextEncoder().encode(json)
  const out = new Uint8Array(4 + head.byteLength + offset)
  new DataView(out.buffer).setUint32(0, head.byteLength, true)
  out.set(head, 4)
  let at = 4 + head.byteLength
  for (const blob of blobs) {
    out.set(blob, at)
    at += blob.byteLength
  }
  return out
}

/** Ends the engines `ids` (a removed frame's), each with its process. */
export async function endSheetsEngines(
  ids: Set<string>,
  call: (frame: Uint8Array) => Promise<unknown> = (frame) =>
    invokeNative('native_sheets_call', frame),
): Promise<void> {
  const ended = [...ids]
  ids.clear()
  await Promise.all(
    ended.map((engine) =>
      call(encodeCall({ engine, command: 'dispose', args: [] })).catch(() => {}),
    ),
  )
}
