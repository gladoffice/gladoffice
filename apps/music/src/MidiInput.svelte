<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { getAbortSignal, untrack } from 'svelte'
  import { loadLateOps, type VoiceNo } from '@gladoffice/music-core'
  import { takeNotes, type PlayedKey } from '@gladoffice/music-core/record-take'
  import type { Address, MusicController } from './controller.svelte'
  import type { EditResult } from './entry'
  import { secondsAtBar } from './loop'
  import { readMetronome, readRecordGrid } from './metronome'
  import { openMidi, stepEntry, type Listener } from './midi-in'
  import type { Player } from './player.svelte'
  import { arrangementOf } from './score-read'
  import { playFailed, type MusicMessage } from './strings'

  /**
   * The MIDI keyboard while its toggle is on (docs/spec/music/editor.md, MIDI keyboard and
   * Recording): its keys write at the cursor, or go into the take that runs.
   */
  let {
    controller,
    player,
    lang,
    voice,
    currentBar,
    takeName,
    cursor,
    write,
    run,
    apply,
    sound,
    stopLoop,
    say,
    // eslint-disable-next-line no-useless-assignment -- read by the parent
    notice = $bindable(),
  }: {
    controller: MusicController
    player: Player
    lang: string
    voice: VoiceNo
    currentBar: { section: string; bar: number } | null
    /** the take in words, for the question before the tab closes on it */
    takeName: string
    cursor: () => Address | undefined
    write: (at: Address, pitch: number) => boolean
    run: (edit: EditResult) => boolean
    apply: (ops: unknown[]) => boolean
    sound: (pitches: number[]) => void
    stopLoop: () => void
    say: (message: MusicMessage | null) => void
    notice: MusicMessage | null
  } = $props()

  // the ops it sends are in its own chunk
  void loadLateOps()

  // svelte-ignore state_referenced_locally
  const step = stepEntry(
    controller,
    () => player.front,
    () => cursor(),
    (at, pitch) => write(at, pitch),
    (edit) => run(edit),
  )
  type Held = PlayedKey & { time: number }
  let keys: Held[] = []
  const held = new Map<number, Held>()
  /** where the song was when the key went up; after its end, as far on as it was held */
  const release = (key: Held, time: number) =>
    (key.end = player.positionAt(time) ?? key.start + ((time - key.time) / 1000) * player.pace)

  const hear: Listener = (note, others) => {
    if (!controller.recording) return step(note, others)
    const { type, pitch, vel, time } = note
    const before = held.get(pitch)
    if (before) release(before, time)
    held.delete(pitch)
    if (type === 'on') {
      const start = player.positionAt(time)
      if (start === null) return false
      const key = { pitch, vel, start, end: start, time }
      keys.push(key)
      held.set(pitch, key)
      sound([pitch])
    }
    return false
  }

  $effect(() => {
    const signal = getAbortSignal()
    say(null)
    openMidi(hear, (connected) => {
      if (!signal.aborted) notice = connected ? null : { key: 'midiNone' }
    }).then(
      (input) => {
        if (signal.aborted) input.close()
        else signal.addEventListener('abort', input.close)
      },
      () => {
        if (signal.aborted) return
        controller.midiKeyboard = false
        say({ key: 'midiRefused' })
      },
    )
    return () => (notice = null)
  })

  let dropped = false
  /** Plays from the selected bar with a count-in; what it returns ends the take. */
  function record(): () => void {
    const { doc, opened, track } = controller
    const at = currentBar
    const into = voice
    const from =
      (at && secondsAtBar(arrangementOf(doc), at.section, at.bar, 0, player.position())) ?? 0
    controller.taking = takeName
    keys = []
    held.clear()
    dropped = false
    say(null)
    stopLoop()
    player.setMetronome({ on: true, countIn: readMetronome().countIn || 1 })
    player.play(from).catch((error) => playFailed(error, lang, player, say))
    player.recording = true
    return () => {
      const now = performance.now()
      for (const key of held.values()) release(key, now)
      controller.recording = false
      controller.taking = null
      player.recording = false
      if (player.playing) player.pause()
      player.setMetronome(readMetronome())
      if (dropped || opened !== controller.opened) return
      const grid = readRecordGrid()
      const { ops, skipped } = takeNotes(doc, keys, { track, voice: into, grid, from })
      if ((!ops.length || apply(ops)) && skipped)
        say({ key: 'takeSkipped', params: { count: skipped } })
    }
  }
  $effect(() => {
    if (!controller.recording) return
    const end = untrack(record)
    return () => untrack(end)
  })
  // Pause, Stop and the end of the song end the take
  $effect(() => {
    if (!player.playing) controller.recording = false
  })
</script>

<svelte:window
  onkeydowncapture={(event) => {
    if (event.key !== 'Escape' || !controller.recording) return
    event.preventDefault()
    event.stopPropagation()
    dropped = true
    controller.recording = false
  }}
/>
