// SPDX-License-Identifier: Apache-2.0
/**
 * A Record melody take (docs/spec/music/hum.md, Record melody): the microphone, opened only
 * now, captured as mono PCM in one AudioContext with the metronome's clicks, so the clicks
 * and the samples share one clock and the first bar's beat 1 is known in the take's time.
 */
import { clickBeats, clickSamples, type TimeSig } from '@gladoffice/music-core'
import { writableTimeSig } from '@gladoffice/music-core/hum'
import { openMicrophone, releaseMicrophone } from '@gladoffice/platform/microphone'
import { openSound } from '@gladoffice/platform/sound-output'

interface HumSetting {
  /** quarter notes per minute */
  bpm: number
  timeSig: TimeSig
  /** bars of count-in, at least 1 */
  countIn: number
}

export interface HumAudio {
  samples: Float32Array
  sampleRate: number
  /** seconds into `samples` of beat 1 of the first bar after the count-in */
  downbeat: number
}

export interface HumTake {
  /**
   * count-in beats still to come (0 once the take has started), seconds sung, and whether
   * the take ended itself at its limit (then `stop` hands back all of it)
   */
  position(): { beatsLeft: number; seconds: number; ended: boolean }
  /** the input's loudness now, 0 to 1 */
  level(): number
  /** end the take and hand back what was recorded */
  stop(): HumAudio
  /** end the take and drop it */
  cancel(): void
}

/** the longest take: about 10 MB of samples at 48 kHz */
export const MAX_TAKE_SECONDS = 120
const BLOCK = 4096
/** the first click comes this long after the take opens, so it is not cut short */
const LEAD = 0.2

/** the length of a bar in quarter notes */
const barQuarters = ([n, d]: TimeSig) => (n * 4) / d

/** One bar of clicks, looped: beat 1 accented, the click unit of the meter. */
function barOfClicks(context: AudioContext, bpm: number, timeSig: TimeSig): AudioBuffer {
  const spq = 60 / bpm
  const rate = context.sampleRate
  const length = Math.round(barQuarters(timeSig) * spq * rate)
  const buffer = context.createBuffer(1, length, rate)
  const out = buffer.getChannelData(0)
  const unit = clickBeats(timeSig)
  for (let k = 0; k * unit < barQuarters(timeSig) - 1e-9; k++) {
    const click = clickSamples(k === 0, 1, rate)
    const at = Math.round(k * unit * spq * rate)
    out.set(click.subarray(0, Math.max(0, Math.min(click.length, length - at))), at)
  }
  return buffer
}

/**
 * Open the microphone and start the count-in. Rejects as `openMicrophone` does when the
 * microphone is refused or missing; a failure after it opened releases it again. The take
 * ends by itself `MAX_TAKE_SECONDS` after the downbeat, in the capture itself, so a page
 * that draws no frames (a tab in the background) does not keep the microphone or grow.
 */
export async function startHumTake(setting: HumSetting): Promise<HumTake> {
  // a tempo or meter the take could not be clicked or written in never opens the microphone
  if (!(setting.bpm > 0 && writableTimeSig(setting.timeSig)))
    throw new RangeError(`No count-in at ${setting.bpm} BPM in ${setting.timeSig.join('/')}.`)
  // echo cancellation keeps the clicks out of the take; the other two bend a held note
  const stream = await openMicrophone({
    echoCancellation: true,
    noiseSuppression: false,
    autoGainControl: false,
  })
  let context: AudioContext | undefined
  try {
    context = new AudioContext()
    await openSound(context)
    return capture(stream, context, setting)
  } catch (error) {
    releaseMicrophone(stream)
    void context?.close().catch(() => {})
    throw error
  }
}

function capture(stream: MediaStream, context: AudioContext, setting: HumSetting): HumTake {
  const rate = context.sampleRate
  const spq = 60 / setting.bpm
  const barSeconds = barQuarters(setting.timeSig) * spq
  const unitSeconds = clickBeats(setting.timeSig) * spq
  const countIn = Math.max(1, Math.round(setting.countIn))
  const clickBar = barOfClicks(context, setting.bpm, setting.timeSig)
  const start = context.currentTime + LEAD
  const downbeatAt = start + countIn * barSeconds
  // a click is heard this much after it is played, and the singer follows what is heard.
  // It is read until the downbeat is played and kept from then on (an output switched in the
  // count-in, wired to Bluetooth, counts): the cue, the limit and the take's origin all use it.
  // The first read at or after the played downbeat freezes it, whoever reads it (the cue,
  // the capture, Stop), so the take starts where the dialog showed it starting.
  let latched: number | undefined
  const heardLate = () => {
    if (latched !== undefined) return latched
    const now = context.outputLatency || context.baseLatency || 0
    if (context.currentTime >= downbeatAt) latched = now
    return now
  }
  const endAt = () => downbeatAt + heardLate() + MAX_TAKE_SECONDS
  // one beat of the count-in is kept (a note sung a little early): a click, at least a quarter
  const kept = Math.max(unitSeconds, spq)

  const source = context.createMediaStreamSource(stream)
  // a ScriptProcessor (not a worklet module) keeps the take one plain file, loaded on use
  const processor = context.createScriptProcessor(BLOCK, 1, 1)
  const clicks = context.createBufferSource()
  const chunks: Float32Array[] = []
  let firstSample: number | undefined
  let loudness = 0
  let ended = false
  let endedAt = 0
  const end = () => {
    ended = true
    endedAt = context.currentTime
    processor.onaudioprocess = null
    try {
      clicks.stop()
    } catch {
      // never started
    }
    source.disconnect()
    processor.disconnect()
    releaseMicrophone(stream)
    void context.close().catch(() => {})
  }
  processor.onaudioprocess = (event) => {
    const input = event.inputBuffer.getChannelData(0)
    // the block just captured ended about now
    const now = context.currentTime
    firstSample ??= now - input.length / rate
    // the block that crosses the limit is kept only up to it
    const over = Math.max(0, Math.round((now - endAt()) * rate))
    chunks.push(input.slice(0, Math.max(0, input.length - over)))
    let sum = 0
    for (const v of input) sum += v * v
    // a normal voice's RMS is about 0.05 to 0.3: scaled so it fills most of the meter
    loudness = Math.min(1, Math.sqrt(sum / input.length) * 4)
    if (now >= endAt()) end()
  }
  try {
    source.connect(processor)
    // a processor runs only while connected to the output; its output is silent
    processor.connect(context.destination)
    clicks.buffer = clickBar
    clicks.loop = true
    clicks.connect(context.destination)
    clicks.start(start)
  } catch (error) {
    processor.onaudioprocess = null
    source.disconnect()
    processor.disconnect()
    throw error
  }
  return {
    position() {
      const now = ended ? endedAt : context.currentTime
      // counted from the first click as the singer hears it: the lead before it is no beat,
      // and the take shows as started only at the downbeat they hear
      const late = heardLate()
      const left = Math.ceil((downbeatAt + late - Math.max(now, start + late)) / unitSeconds - 1e-6)
      return {
        beatsLeft: Math.max(0, left),
        seconds: ended ? MAX_TAKE_SECONDS : Math.max(0, now - downbeatAt - late),
        ended,
      }
    },
    level: () => (ended ? 0 : loudness),
    stop() {
      if (!ended) end()
      // the count-in is no part of the take: only its last beat stays, so a long count-in
      // never counts against the analysis limit
      const downbeat = downbeatAt + heardLate() - (firstSample ?? start)
      const cut = Math.max(0, Math.floor((downbeat - kept) * rate))
      let skip = cut
      let length = -cut
      for (const c of chunks) length += c.length
      const samples = new Float32Array(Math.max(0, length))
      let at = 0
      for (const c of chunks) {
        const from = Math.min(skip, c.length)
        skip -= from
        samples.set(c.subarray(from), at)
        at += c.length - from
      }
      return { samples, sampleRate: rate, downbeat: downbeat - cut / rate }
    },
    cancel() {
      if (!ended) end()
      chunks.length = 0
    },
  }
}
