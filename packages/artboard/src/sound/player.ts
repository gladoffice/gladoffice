// SPDX-License-Identifier: Apache-2.0
/**
 * Plays transition and effect sounds (docs/spec/sound-effects.md, Playing in Present): one
 * `AudioContext`, made when a sound is first needed; built-in sounds rendered by the
 * synthesizer at the context's rate (loaded lazily, `@gladoffice/music-core/sfx`), imported
 * ones decoded; each kept as an `AudioBuffer` by its key. Sounds overlap; nothing stops one
 * early. Muted, nothing is rendered or played.
 */
import type { EffectSound } from '../types'
import { dataUrlBytes, isEffectSound, soundKey } from './sounds'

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

export interface SoundPlayer {
  muted: boolean
  /** play a sound now (or as soon as it is ready, unless that is more than half a second late) */
  play(sound: EffectSound | undefined): void
  /** render or decode sounds before they are played */
  prepare(sounds: Iterable<EffectSound>): void
  /** stop using audio */
  close(): void
}

type Sfx = typeof import('@gladoffice/music-core/sfx')

export interface SoundPlayerOptions {
  context?: () => AudioLike
  sfx?: () => Promise<Pick<Sfx, 'renderSfx' | 'isRecorded' | 'sfxFileUrl' | 'fetchSfxFile'>>
  now?: () => number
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
            if (sfx.isRecorded(sound)) {
              // a recording: its Opus file, else the WAV where Opus does not decode
              const decode = async (kind: 'ogg' | 'wav') => {
                const bytes = await sfx.fetchSfxFile(sfx.sfxFileUrl(sound, kind)!)
                return ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer)
              }
              return await decode('ogg').catch(() => decode('wav'))
            }
            const samples = sfx.renderSfx(sound, ctx.sampleRate)
            const out = ctx.createBuffer(1, samples.length, ctx.sampleRate)
            out.copyToChannel(samples as Float32Array<ArrayBuffer>, 0)
            return out
          }
          const bytes = dataUrlBytes(sound.src)
          return await ctx.decodeAudioData(bytes.buffer.slice(0) as ArrayBuffer)
        } catch {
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
        } catch {
          // a closed context plays nothing
        }
      })
    },
    prepare(sounds) {
      if (player.muted) return
      for (const s of sounds) if (isEffectSound(s)) void buffer(s)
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
