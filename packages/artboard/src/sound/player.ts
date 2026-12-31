// SPDX-License-Identifier: Apache-2.0
/**
 * Plays transition and effect sounds (docs/spec/sound-effects.md, Playing in Present): one
 * `AudioContext`, made when a sound is first needed; built-in sounds rendered by the
 * synthesizer at 48 kHz (loaded lazily, `@gladoffice/music-core/sfx`), imported
 * ones decoded; each kept as an `AudioBuffer` by its key. Sounds overlap; nothing stops one
 * early. Muted, nothing is rendered or played.
 */
import type { EffectSound } from '../types'
import type { SfxId } from '@gladoffice/music-core/sfx-ids'
import { dataUrlBytes } from '@gladoffice/platform/base64'
import { SFX_RATE, idleSlice, isEffectSound, soundKey } from './sounds'
import { effectSounding } from '../media/audible'

/** what the player needs of Web Audio (a test gives its own) */
export interface AudioLike {
  readonly sampleRate: number
  readonly state: string
  resume(): Promise<void>
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer>
  createBufferSource(): AudioBufferSourceNode
  readonly destination: AudioNode
  close?(): Promise<void>
}

interface SoundPlayer {
  muted: boolean
  /** play a sound now (or as soon as it is ready, unless that is more than half a second late) */
  play(sound: EffectSound | undefined): void
  /**
   * render or decode sounds before they are played, in idle time: a show passes the sounds
   * of the page it shows and of the next (`nearSounds`), never the whole deck at once
   */
  prepare(sounds: Iterable<EffectSound>): void
  /** stop using audio */
  close(): void
}

type Sfx = typeof import('@gladoffice/music-core/sfx')

interface SoundPlayerOptions {
  context?: () => AudioLike
  sfx?: () => Promise<Pick<Sfx, 'sfxSamples'>>
  now?: () => number
  /** runs work when the browser is idle */
  idle?: (f: () => void) => void
}

/** how late a sound may still start after it was asked for */
const LATE_MS = 500

export function createSoundPlayer(options: SoundPlayerOptions = {}): SoundPlayer {
  const makeContext =
    options.context ??
    (() =>
      new (
        globalThis.AudioContext ??
        (globalThis as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      )() as AudioLike)
  const loadSfx = options.sfx ?? (() => import('@gladoffice/music-core/sfx'))
  const now = options.now ?? (() => Date.now())
  const idle = options.idle ?? idleSlice
  let context: AudioLike | null = null
  let failed = false
  const buffers = new Map<string, Promise<AudioBuffer | null>>()

  const audio = (): AudioLike | null => {
    if (context || failed) return context
    try {
      context = makeContext()
    } catch {
      failed = true
    }
    return context
  }

  const buffer = (sound: EffectSound): Promise<AudioBuffer | null> | null => {
    const ctx = audio()
    if (!ctx) return null
    const key = soundKey(sound)
    let found = buffers.get(key)
    if (!found) {
      found = (async () => {
        try {
          if (typeof sound === 'string') {
            const sfx = await loadSfx()
            // at one rate for every context, so what was rendered ahead (warmSounds) is reused
            const samples = await sfx.sfxSamples(sound, SFX_RATE)
            const out = ctx.createBuffer(1, samples.length, SFX_RATE)
            out.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
            return out
          }
          const bytes = dataUrlBytes(sound.src)
          return await ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer)
        } catch {
          // its recipe did not load (offline): the next play tries again
          if (typeof sound === 'string') buffers.delete(key)
          return null
        }
      })()
      buffers.set(key, found)
    }
    return found
  }

  const player: SoundPlayer = {
    muted: false,
    play(sound) {
      if (player.muted || !sound || !isEffectSound(sound)) return
      const asked = now()
      const ready = buffer(sound)
      if (!ready) return
      const ctx = context!
      if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined)
      void ready.then((b) => {
        if (!b || player.muted || now() - asked > LATE_MS) return
        try {
          const source = ctx.createBufferSource()
          source.buffer = b
          source.connect(ctx.destination)
          source.start()
          // the shell's tab shows a speaker while it sounds (docs/spec/shell.md, Tabs › Playing)
          source.onended = effectSounding()
        } catch {
          // a closed context plays nothing
        }
      })
    },
    prepare(sounds) {
      if (player.muted) return
      const list = [...sounds]
      if (!list.length) return
      // the context now, in the window of the moment (the presenter's audience window); only
      // the rendering and decoding wait for idle time
      audio()
      idle(() => {
        if (!player.muted) for (const s of list) if (isEffectSound(s)) void buffer(s)
      })
    },
    close() {
      buffers.clear()
      void context?.close?.().catch(() => undefined)
      context = null
    },
  }
  return player
}

/** the editor's ▶ button: one player for the session (sounds never play while editing otherwise) */
let preview: SoundPlayer | null = null
export function previewSound(sound: EffectSound): void {
  preview ??= createSoundPlayer()
  preview.play(sound)
}

/**
 * Renders the built-in sounds among `sounds` ahead of their moment (docs/spec/sound-effects.md,
 * Ready before they play): one a slice of idle time, into the sound code's cache, which the
 * players read. The sound code loads only when there is a built-in sound.
 */
export function warmSounds(
  sounds: Iterable<EffectSound>,
  {
    sfx = () => import('@gladoffice/music-core/sfx'),
    idle = idleSlice,
  }: {
    sfx?: () => Promise<Pick<Sfx, 'sfxSamples'>>
    idle?: (f: () => void) => void
  } = {},
): void {
  const ids = [...sounds].filter((s): s is SfxId => typeof s === 'string' && isEffectSound(s))
  if (!ids.length) return
  void sfx()
    .then((m) => {
      for (const id of ids) idle(() => void m.sfxSamples(id, SFX_RATE).catch(() => undefined))
    })
    .catch(() => undefined)
}
