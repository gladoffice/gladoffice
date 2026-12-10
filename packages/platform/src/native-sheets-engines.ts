// SPDX-License-Identifier: Apache-2.0
// The native spreadsheet engines a page started (docs/spec/native-compute.md, Sheets, Its own
// process). An editor frame that the shell removes runs no more code, so its engines'
// `dispose` never comes; the shell, which outlives the frame, ends them. Kept apart from
// native-sheets.ts so that the shell loads only this; the bridge itself loads when an engine
// ends, since the shell's first load carries this module (the 150 KB initial JavaScript).

const ENGINES = Symbol.for('gladoffice.nativeSheetsEngines')

/** The ids of the native engines running for the page `win`, as a live set. */
export function pageSheetsEngines(win: object = globalThis): Set<string> {
  const page = win as { [ENGINES]?: Set<string> }
  return (page[ENGINES] ??= new Set())
}

/** Ends the engines `ids` (a removed frame's), each with its process. */
export async function endSheetsEngines(
  ids: Set<string>,
  call?: (frame: Uint8Array) => Promise<unknown>,
): Promise<void> {
  const ended = [...ids]
  ids.clear()
  if (!ended.length) return
  // callers do not wait (`void`): a bridge that cannot load ends nothing, quietly
  const bridge = await import('./native-compute').catch(() => null)
  if (!bridge) return
  const { encodeCall, invokeNative } = bridge
  const send = call ?? ((frame: Uint8Array) => invokeNative('native_sheets_call', frame))
  await Promise.all(
    ended.map((engine) =>
      send(encodeCall({ engine, command: 'dispose', args: [] })).catch(() => {}),
    ),
  )
}
