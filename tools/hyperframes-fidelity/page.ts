// SPDX-License-Identifier: Apache-2.0
// The browser half of the HyperFrames fidelity harness (run.mjs): builds the sample video
// documents and exports each one twice, as our MP4 (export/video) and as our HyperFrames
// zip (export/hyperframes), with the same code the Export dialog runs.
import { ensureDocumentFonts } from '../../packages/artboard/src/fonts/loader'
import { createModel3d } from '../../packages/artboard/src/model3d/camera'
import { exportHyperFrames } from '../../packages/artboard/src/export/hyperframes/index'
import { exportVideo } from '../../packages/artboard/src/export/video/index'
import {
  createDocument,
  createPage,
  createShape,
  createText,
} from '../../packages/artboard/src/utils/factory'
import type { ArtboardDocument, ElementAnimation } from '../../packages/artboard/src/types'
import '../../packages/artboard/src/styles.css'

const W = 640
const H = 360

const fx = (effect: string, extra: Partial<ElementAnimation> = {}) =>
  ({ effect, duration: 800, delay: 0, trigger: 'auto', order: 0, ...extra }) as ElementAnimation

function video(name: string, scenes: number[]): ArtboardDocument {
  const doc = createDocument({ name, width: W, height: H })
  doc.kind = 'video'
  doc.pages = scenes.map((ms) => ({ ...createPage('#f4efe6'), advanceAfter: ms }))
  return doc
}

const title = (text: string, extra: Parameters<typeof createText>[0] = {}) =>
  createText({
    text,
    x: 40,
    y: 230,
    width: 560,
    height: 60,
    fontSize: 44,
    fontWeight: 700,
    color: '#1d2a44',
    ...extra,
  })

/** `seconds` of a 440 Hz tone at 48 kHz, 16-bit mono WAV, as a data URL */
function toneWav(seconds: number): string {
  const rate = 48_000
  const n = Math.round(rate * seconds)
  const buf = new DataView(new ArrayBuffer(44 + n * 2))
  const text = (at: number, s: string) =>
    [...s].forEach((c, i) => buf.setUint8(at + i, c.charCodeAt(0)))
  text(0, 'RIFF')
  buf.setUint32(4, 36 + n * 2, true)
  text(8, 'WAVEfmt ')
  buf.setUint32(16, 16, true)
  buf.setUint16(20, 1, true)
  buf.setUint16(22, 1, true)
  buf.setUint32(24, rate, true)
  buf.setUint32(28, rate * 2, true)
  buf.setUint16(32, 2, true)
  buf.setUint16(34, 16, true)
  text(36, 'data')
  buf.setUint32(40, n * 2, true)
  for (let i = 0; i < n; i++)
    buf.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 0.5 * 32767), true)
  let bin = ''
  const bytes = new Uint8Array(buf.buffer)
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:audio/wav;base64,${btoa(bin)}`
}

/** the samples (README-free: run.mjs's header lists what each covers) */
const SAMPLES: Record<string, (glb?: string) => ArtboardDocument> = {
  // a shape and a title fade in, the shape fades out near the end
  fade() {
    const doc = video('Fade', [3000])
    doc.pages[0]!.elements = [
      createShape({
        id: 'disc',
        shapeId: 'circle',
        x: 240,
        y: 40,
        width: 160,
        height: 160,
        fill: '#e4572e',
        animations: [fx('fade'), fx('fade-out', { delay: 2000, duration: 600, order: 1 })],
      }),
      title('Fade in, fade out', { id: 'title', animations: [fx('fade', { delay: 300 })] }),
    ]
    return doc
  },
  // fly-in entrances, then a fade transition into a second scene
  move() {
    const doc = video('Move', [2000, 1500])
    doc.pages[0]!.elements = [
      createShape({
        id: 'bar',
        x: 60,
        y: 60,
        width: 520,
        height: 120,
        fill: '#2e86ab',
        animations: [fx('fly-left', { duration: 1000 })],
      }),
      title('Moving in', { id: 'title', animations: [fx('fly-up', { delay: 400 })] }),
    ]
    doc.pages[1]!.background = '#1d2a44'
    doc.pages[1]!.transition = { effect: 'fade', duration: 500 }
    doc.pages[1]!.elements = [title('Second scene', { id: 't2', color: '#f4efe6' })]
    return doc
  },
  // two caption cues over a still scene
  captions() {
    const doc = video('Captions', [3000])
    doc.pages[0]!.elements = [
      createShape({ id: 'box', x: 220, y: 60, width: 200, height: 120, fill: '#76b041' }),
    ]
    doc.captions = {
      cues: [
        { id: 'c1', start: 250, end: 1400, text: 'The first caption' },
        { id: 'c2', start: 1600, end: 2800, text: 'A second, longer caption line' },
      ],
    }
    return doc
  },
  // a tone on the music lane from 0.5 s to 2.5 s, with fades
  audio() {
    const doc = video('Audio', [3000])
    doc.pages[0]!.elements = [title('Sound', { id: 'title' })]
    doc.audio = [
      {
        id: 'tone',
        track: 'music',
        src: toneWav(2),
        name: 'Tone',
        start: 500,
        duration: 2000,
        volume: 0.8,
        fadeIn: 200,
        fadeOut: 300,
      },
    ]
    return doc
  },
  // a moving cube (a GLB made by the 3D core, e2e/web/scripts/moving-cube.ts)
  model3d(glb) {
    const doc = video('3D', [2000])
    doc.pages[0]!.elements = [
      {
        ...createModel3d({
          src: `data:model/gltf-binary;base64,${glb}`,
          bounds: { center: [0, 0.5, 0], radius: 1.6 },
          x: 120,
          y: 20,
          width: 400,
          height: 320,
          view: 'front',
          name: 'Moving cube',
          // a blank poster: the app makes one on insert; without one the HTML shows a stand-in
          poster: blankPng(),
        }),
        id: 'cube',
      },
    ]
    return doc
  },
}

/** a transparent 1 × 1 PNG */
function blankPng(): string {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  return canvas.toDataURL('image/png')
}

async function base64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

declare global {
  interface Window {
    __samples: string[]
    __fidelity: (
      name: string,
      opts?: { glb?: string; fps?: number },
    ) => Promise<{ video: string; ext: string; notes: string[]; zip: string; lossy: string[] }>
  }
}

window.__samples = Object.keys(SAMPLES)
window.__fidelity = async (name, { glb, fps = 30 } = {}) => {
  const doc = SAMPLES[name]!(glb)
  await ensureDocumentFonts(doc)
  const ours = await exportVideo(
    doc,
    {
      format: 'mp4',
      resolution: 'page',
      fps,
      perPage: 5000,
      pages: doc.pages.map((_, i) => i),
      sound: true,
      captions: true,
    },
    { onProgress() {} },
  )
  const hf = await exportHyperFrames(doc)
  return {
    video: await base64(ours.blob),
    ext: ours.ext,
    notes: ours.notes,
    zip: await base64(hf.blob),
    lossy: hf.lossy.map((l) => JSON.stringify(l)),
  }
}
