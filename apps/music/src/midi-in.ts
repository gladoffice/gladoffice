// SPDX-License-Identifier: Apache-2.0
import type { Address, MusicController } from './controller.svelte'
import { addChordNote, type EditResult } from './entry'
import { isTextField } from './zoom'

type Note = { type: 'on' | 'off'; pitch: number; vel: number }
export type Listener = (note: Note & { time: number }, held: boolean) => boolean

export function parseMidi(data: Uint8Array): Note | null {
  if (data.length !== 3) return null
  const command = data[0] >> 4
  if (command !== 8 && command !== 9) return null
  const vel = data[2] / 127
  return { type: command === 9 && vel ? 'on' : 'off', pitch: data[1], vel }
}

export async function openMidi(hear: Listener, connected: (yes: boolean) => void) {
  const access = await navigator.requestMIDIAccess()
  // An unplugged keyboard cannot send the releases for its held keys.
  const inputs = new Map<MIDIInput, Set<number>>()
  function receive(this: MIDIInput, event: MIDIMessageEvent) {
    const data = event.data!
    const note = parseMidi(data)
    if (!note) return
    const keys = inputs.get(this)!
    const key = ((data[0] & 15) << 7) | note.pitch
    const held = [...inputs.values()].some((set) => set.size)
    const accepted = hear({ ...note, time: event.timeStamp }, held)
    if (note.type === 'off') keys.delete(key)
    else if (accepted) keys.add(key)
  }
  function refresh() {
    const current = new Set(access.inputs.values())
    for (const input of inputs.keys()) {
      if (current.has(input)) continue
      input.removeEventListener('midimessage', receive)
      inputs.delete(input)
    }
    for (const input of current) {
      if (inputs.has(input)) continue
      inputs.set(input, new Set())
      input.addEventListener('midimessage', receive)
    }
    connected(inputs.size > 0)
  }
  access.addEventListener('statechange', refresh)
  refresh()
  return {
    close() {
      access.removeEventListener('statechange', refresh)
      for (const input of inputs.keys()) input.removeEventListener('midimessage', receive)
    },
  }
}

export function stepEntry(
  controller: MusicController,
  front: () => boolean,
  cursor: () => Address | undefined,
  write: (at: Address, pitch: number) => boolean,
  run: (edit: EditResult) => boolean,
): Listener {
  let at: Address | undefined
  let track: string
  return ({ type, pitch }, held) => {
    if (type === 'off') return false
    const focus = document.activeElement
    if (
      !front() ||
      document.hidden ||
      !controller.track ||
      controller.readOnly ||
      controller.lockedElsewhere ||
      controller.taking ||
      focus?.closest('dialog, [role="dialog"], [aria-modal="true"]') ||
      (focus instanceof HTMLElement && isTextField(focus))
    )
      return false
    if (!held || !at || track !== controller.track) {
      track = controller.track
      at = cursor()
      return !!at && write(at, pitch)
    } else {
      const edit = addChordNote(controller.doc, track, at, pitch)
      if (edit) run({ ops: edit.ops, pitches: edit.pitches })
      return true
    }
  }
}
