// SPDX-License-Identifier: Apache-2.0
// The one way from the page to the main process (docs/spec/desktop-electron.md, IPC calls):
// who may call, which command, with which arguments; then the addon or the main process's
// own handler serves it.
import { COMMANDS, checkCall } from './commands'

/** The calling frame, as `event.senderFrame` and `event.sender` describe it. */
export interface Caller {
  /** the call comes from the main window's web contents */
  mainWindow: boolean
  /** the call comes from that window's top frame */
  top: boolean
  /** the calling frame's origin; 'null' for a sandboxed frame */
  origin: string | undefined
}

type Serve = (...args: unknown[]) => unknown

export interface GateOptions {
  origin: string
  addon: Record<string, unknown>
  // the arguments are checked against COMMANDS before a handler sees them
  electron: Record<string, (...args: never[]) => unknown>
}

export type Answer = { ok: unknown } | { error: string }

export function makeGate({ origin, addon, electron }: GateOptions) {
  return async (caller: Caller, command: unknown, args: unknown, body: unknown) => {
    if (!caller.mainWindow || caller.origin !== origin)
      throw new Error('Refused: not the app window')
    if (typeof command !== 'string') throw new Error('Unknown command')
    const values = checkCall(command, args, body)
    const known = COMMANDS[command]!
    if (known.top && !caller.top) throw new Error(`Refused: ${command} is the shell's alone`)
    const serve = known.electron ? electron[command] : addon[command]
    if (typeof serve !== 'function') throw new Error(`Unknown command: ${command}`)
    return (serve as Serve)(...values)
  }
}

/** The answer the preload unwraps, so a refusal reaches the page as its own text. */
export async function answer(work: () => Promise<unknown>): Promise<Answer> {
  try {
    return { ok: await work() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}
