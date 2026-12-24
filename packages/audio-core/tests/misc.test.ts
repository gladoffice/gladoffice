// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { encodeFlacFile } from '../src/flac'
import { peaks } from '../src/peaks'
import { remap, resample } from '../src/resample'
import { readFileSync } from 'node:fs'
import { mp3Gapless, mp3Kbps, mp3Trim, sniffBits, sniffCodec, sniffRate } from '../src/sniff'
import { writeWav } from '../src/wav'
import { frequency, sine } from './helpers'

describe('peaks, resampling and the header sniffer', () => {
  it('peaks give each column its lowest and highest sample', () => {
    const x = new Float32Array(100_000)
    x[10] = -0.5
    x[60_000] = 0.75
    const p = peaks([{ source: [x], offset: 0, length: x.length, at: 1000 }], 0, 101_000, 10)
    expect(p[0]).toBe(-0.5)
    expect(p[13]).toBe(0.75)
    expect(p[4]).toBe(0)
  })

  it('resampling keeps the frequency and remap mixes down', () => {
    const [y] = resample([sine(1000, 1, 44100)], 44100, 48000)
    expect(y!.length).toBe(48000)
    expect(frequency(y!, 48000, 1000, 47000)).toBeCloseTo(1000, 0)
    const [mono] = remap([Float32Array.of(1, 0), Float32Array.of(0, 1)], 1)
    expect([...mono!]).toEqual([0.5, 0.5])
    expect(remap([Float32Array.of(1)], 2)).toHaveLength(2)
  })

  it('surround mixes down to stereo with the centre and surrounds at -3 dB and no LFE', () => {
    const g = Math.SQRT1_2
    /** one frame per channel, channel i holding `values[i]` */
    const frame = (values: number[]) => values.map((v) => Float32Array.of(v))
    const stereo = (values: number[]) => remap(frame(values), 2).map((c) => c[0]!)
    // 5.1: L R C LFE Ls Rs
    expect(stereo([0, 0, 1, 0, 0, 0])).toEqual([g, g].map(Math.fround))
    expect(stereo([0, 0, 0, 1, 0, 0])).toEqual([0, 0])
    expect(stereo([1, 0, 0, 0, 1, 0])[0]).toBeCloseTo(1 + g, 6)
    expect(stereo([0, 1, 0, 0, 0, 1])).toEqual([0, Math.fround(1 + g)])
    // 7.1: L R C LFE Lb Rb Ls Rs
    expect(stereo([0, 0, 1, 1, 0, 0, 0, 0])).toEqual([g, g].map(Math.fround))
    const left = stereo([0, 0, 0, 0, 1, 0, 1, 0])
    expect(left[0]).toBeCloseTo(2 * g, 6)
    expect(left[1]).toBe(0)
    expect(stereo([0, 0, 0, 0, 0, 1, 0, 1])[1]).toBeCloseTo(2 * g, 6)
    // the buffers are not changed
    const source = frame([1, 1, 1, 1, 1, 1])
    remap(source, 2)
    expect(source.map((c) => c[0])).toEqual([1, 1, 1, 1, 1, 1])
  })

  it('the sniffer reads the rate of WAV, FLAC and MP3 headers', () => {
    const one = [new Float32Array(100)]
    expect(sniffRate(writeWav(one, 22050))).toBe(22050)
    expect(sniffRate(encodeFlacFile(one, 44100))).toBe(44100)
    // MPEG 1 layer III, 128 kbit/s, 48 kHz: frames of 384 bytes, after a 2-byte ID3 tag
    const mp3 = new Uint8Array(12 + 2 * 384)
    mp3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 2], 0)
    for (const at of [12, 12 + 384]) mp3.set([0xff, 0xfb, 0x94, 0x64], at)
    expect(sniffRate(mp3)).toBe(48000)
    expect(sniffRate(new Uint8Array(64))).toBeUndefined()
  })
  it('an AAC file (ADTS) gives its own rate, never a chance match further in', () => {
    /** three ADTS frames of 40 bytes, each with bytes that read as an MP3's 22.05 kHz header */
    const adts = (index: number) => {
      const b = new Uint8Array(120)
      for (let at = 0; at < 120; at += 40) {
        b.set([0xff, 0xf1, 0x40 | (index << 2), 0x40, 40 >> 3, 0x1f, 0xfc], at)
        b.set([0xff, 0xf3, 0x80, 0xc0], at + 20)
      }
      return b
    }
    expect(sniffRate(adts(4))).toBe(44100)
    expect(sniffRate(adts(0))).toBe(96000)
    const id3 = Uint8Array.of(0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 2, 0, 0)
    expect(sniffRate(Uint8Array.from([...id3, ...adts(3)]))).toBe(48000)
    // a recorded stream starts in the middle of a frame
    expect(sniffRate(adts(3).subarray(15))).toBe(48000)
    // 24 kHz and less may be the core of an HE-AAC that plays at twice the rate
    expect(sniffRate(adts(6))).toBeUndefined()
    expect(sniffRate(adts(6), true)).toBe(24000)
  })
  it('an M4A above 65,535 Hz gives the rate its track counts time in', () => {
    // ISO 14496-12: a sample entry's rate is 16.16 fixed point, so 96 kHz is written as 0
    const m4a = (entry: number, timescale: number) => {
      const b = new Uint8Array(160)
      const view = new DataView(b.buffer)
      b.set(new TextEncoder().encode('ftypM4A '), 4)
      b.set(new TextEncoder().encode('mdhd'), 24)
      view.setUint32(24 + 16, timescale)
      b.set(new TextEncoder().encode('mp4a'), 80)
      view.setUint16(80 + 28, entry)
      return b
    }
    expect(sniffRate(m4a(44100, 44100))).toBe(44100)
    expect(sniffRate(m4a(0, 96000))).toBe(96000)
    expect(sniffRate(m4a(0, 600))).toBeUndefined()
    // an HE-AAC's entry may hold its core's rate, half the sound's
    expect(sniffRate(m4a(24000, 48000))).toBeUndefined()
    expect(sniffRate(m4a(24000, 48000), true)).toBe(24000)
  })
  it("an MP3's bitrate is its first frame's, or its Xing average", () => {
    const frame = (header: number[], at = 0) => {
      const b = new Uint8Array(512)
      b.set(header, at)
      return b
    }
    // MPEG 1 layer III, 128 kbit/s, 44.1 kHz, after a 2-byte ID3 tag
    const cbr = frame([0xff, 0xfb, 0x90, 0x00], 12)
    cbr.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 2], 0)
    expect(mp3Kbps(cbr)).toBe(128)
    // a voice memo: MPEG 2 layer III, 64 kbit/s, 22.05 kHz, mono
    expect(mp3Kbps(frame([0xff, 0xf3, 0x80, 0xc0]))).toBe(64)
    // VBR: 100 frames of 1,152 samples at 44.1 kHz in 52,245 bytes average 160 kbit/s
    const vbr = frame([0xff, 0xfb, 0x90, 0x00])
    vbr.set(
      [...'Xing'].map((c) => c.charCodeAt(0)),
      36,
    )
    const view = new DataView(vbr.buffer)
    view.setUint32(40, 3)
    view.setUint32(44, 100)
    view.setUint32(48, 52_245)
    expect(mp3Kbps(vbr)).toBe(160)
    // CBR with an Info tag in a 128 kbit/s frame of 417 bytes: the audio after it is 96
    const info = frame([0xff, 0xfb, 0x90, 0x00])
    info.set(
      [...'Info'].map((c) => c.charCodeAt(0)),
      36,
    )
    info.set([0xff, 0xfb, 0x70, 0x00], 417)
    expect(mp3Kbps(info)).toBe(96)
    // snapped to the nearest rate of the file's own MPEG version: an MPEG 1 average of 173
    // is 160; MPEG 2's 24 and 8 stay (MPEG 1 has neither), and an MPEG 2 average of 151 is 144
    view.setUint32(48, 56_490)
    expect(mp3Kbps(vbr)).toBe(160)
    expect(mp3Kbps(frame([0xff, 0xf3, 0x30, 0xc0]))).toBe(24)
    expect(mp3Kbps(frame([0xff, 0xf3, 0x10, 0xc0]))).toBe(8)
    // 100 mono frames of 576 samples at 22.05 kHz in 49,307 bytes
    const lsf = frame([0xff, 0xf3, 0x80, 0xc0])
    lsf.set(
      [...'Xing'].map((c) => c.charCodeAt(0)),
      13,
    )
    const lsfView = new DataView(lsf.buffer)
    lsfView.setUint32(17, 3)
    lsfView.setUint32(21, 100)
    lsfView.setUint32(25, 49_307)
    expect(mp3Kbps(lsf)).toBe(144)
    expect(mp3Kbps(new Uint8Array(64))).toBeUndefined()
    expect(mp3Kbps(writeWav([new Float32Array(100)], 8000))).toBeUndefined()
  })
  it("the sniffer reads an MP3's encoder delay and padding from its LAME tag", () => {
    // 1 s at 8 kHz from ffmpeg's LAME: 16 frames of 576 samples, 576 of delay, 640 of padding
    const mp3 = new Uint8Array(
      readFileSync(
        new URL('../../../e2e/fixtures/conversion-matrix/viewers/tone.mp3', import.meta.url),
      ),
    )
    expect(mp3Gapless(mp3)).toEqual({ total: 9216, skip: 576 + 529, keep: 8000 })
    expect(mp3Gapless(new Uint8Array(64))).toBeUndefined()
    expect(mp3Gapless(writeWav([new Float32Array(100)], 8000))).toBeUndefined()
  })
  it('an MP3 is trimmed only when the decoder kept every frame', () => {
    // lengths measured in Chromium 151, Firefox 153 and WebKit 26.5 (1 s at 44.1 kHz, 40 frames)
    const lame = { total: 46080, skip: 576 + 529, keep: 44100 } // libmp3lame: delay 576, padding 1404
    const remux = { total: 46080, skip: 576 + 529, keep: 45504 } // ffmpeg -c copy out of MP4: Lavf, padding 0
    // WebKit gives every frame: cut to the sound the tag names
    expect(mp3Trim(46080, lame)).toEqual([1105, 1105 + 44100])
    expect(mp3Trim(46080, remux)).toEqual([1105, 46080])
    // Chromium already trimmed a LAME file
    expect(mp3Trim(44100, lame)).toBeUndefined()
    // Chromium trimmed the remux (delay and 529 at the start, 529 more at the end)
    expect(mp3Trim(44975, remux)).toBeUndefined()
    // Firefox trimmed only the decoder's 529 samples of the remux
    expect(mp3Trim(45551, remux)).toBeUndefined()
    // and does the same with a remux whose tag names more padding: still not to be cut again
    expect(mp3Trim(46080 - 529, { total: 46080, skip: 1105, keep: 44100 })).toBeUndefined()
  })
  it('the sniffer reads the bit depth of FLAC and WAV and the codec of Ogg and MP4', () => {
    const one = [new Float32Array(100)]
    expect(sniffBits(encodeFlacFile(one, 44100, 24))).toBe(24)
    expect(sniffBits(encodeFlacFile(one, 44100, 16))).toBe(16)
    expect(sniffBits(writeWav(one, 44100, 24))).toBe(24)
    expect(sniffBits(writeWav(one, 44100, 16))).toBe(16)
    expect(sniffBits(new Uint8Array(64))).toBeUndefined()
    const ascii = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0))
    /** an Ogg page whose one packet is the identification header */
    const ogg = (packet: Uint8Array) => {
      const page = new Uint8Array(28 + packet.length + 16)
      page.set(ascii('OggS'))
      page[5] = 2
      page[26] = 1
      page[27] = packet.length
      page.set(packet, 28)
      return page
    }
    expect(sniffCodec(ogg(ascii('OpusHead\x01\x02\0\0\x80\xbb\0\0\0\0\0')))).toBe('Opus')
    expect(sniffCodec(ogg(ascii('\x01vorbis\0\0\0\0\x02\x44\xac\0\0')))).toBe('Vorbis')
    expect(sniffCodec(ogg(ascii('\x7fFLAC\x01\0\0\x01fLaC')))).toBe('FLAC')
    expect(sniffCodec(ogg(ascii('Speex   1.2')))).toBe('Speex')
    /** an MP4 with one audio sample entry */
    const mp4 = (entry: string) => {
      const b = new Uint8Array(96)
      b.set(ascii('\0\0\0\x10ftypM4A \0\0\0\0'))
      b.set(ascii('\0\0\0\x40stsd\0\0\0\0\0\0\0\x01\0\0\0\x30' + entry), 20)
      return b
    }
    // review r12: an mp4a entry is AAC only by its esds objectTypeIndication (MP3 in MP4 is mp4a)
    expect(sniffCodec(mp4('mp4a'))).not.toBe('AAC')
    /** an MP4 whose mp4a entry has an esds with this objectTypeIndication */
    const esds = (type: number) => {
      const b = new Uint8Array(128)
      b.set(ascii('\0\0\0\x10ftypM4A \0\0\0\0'))
      b.set(ascii('\0\0\0\x60stsd\0\0\0\0\0\0\0\x01\0\0\0\x50mp4a'), 20)
      // the entry's 28 bytes of audio fields, then esds: ES_Descriptor (ES_ID, flags 0),
      // DecoderConfigDescriptor with the object type
      b.set(ascii('\0\0\0\x20esds\0\0\0\0\x03\x80\x80\x80\x14\0\x01\0\x04\x80\x80\x80\x0c'), 72)
      b[97] = type
      return b
    }
    expect(sniffCodec(esds(0x40))).toBe('AAC')
    expect(sniffCodec(esds(0x6b))).toBe('MP3')
    expect(sniffCodec(esds(0x69))).toBe('MP3')
    expect(sniffCodec(esds(0xa5))).toBe('MPEG-4 audio of object type 0xa5')
    expect(sniffCodec(mp4('alac'))).toBe('ALAC')
    expect(sniffCodec(mp4('fLaC'))).toBe('FLAC')
    expect(sniffCodec(writeWav(one, 44100))).toBeUndefined()
  })
})
