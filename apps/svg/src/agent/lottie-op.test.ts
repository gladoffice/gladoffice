// SPDX-License-Identifier: Apache-2.0
// svg_apply's importLottie (docs/spec/svg-editor.md, AI, Assets): File › Import Lottie as an op.
import { bytesToDataUrl } from '@gladoffice/platform/base64'
import { describe, expect, it } from 'vitest'
import { toDotLottie } from '../dotlottie'
import { exportLottie } from '../io/lottie-export'
import { createBlankProject } from '../model/factories'
import type { Project } from '../model/types'
import { applySvgOps } from './svg-ops'

const dataUrl = (bytes: Uint8Array) => bytesToDataUrl(bytes, 'application/octet-stream')

/** a ball moving right over one second, as Lottie JSON */
async function ballLottie(): Promise<Record<string, unknown>> {
  const r = await applySvgOps({ ...createBlankProject(), width: 400, height: 300 }, [
    { op: 'addEllipse', id: 'ball', cx: 50, cy: 150, rx: 20, ry: 20, fill: '#ff8800' },
    { op: 'setTiming', duration: 1000 },
    {
      op: 'setKeys',
      node: 'ball',
      property: 'x',
      keys: [
        { time: 0, value: 50 },
        { time: 1000, value: 350 },
      ],
    },
  ])
  if ('failure' in r) throw new Error(r.failure.error)
  return exportLottie(r.project).lottie
}

function imported(result: Awaited<ReturnType<typeof applySvgOps>>): Project {
  if ('failure' in result) throw new Error(result.failure.error)
  return result.project
}

describe('importLottie', () => {
  it('replaces the drawing with a Lottie JSON or dotLottie file, keeping its name; later ops edit it', async () => {
    const lottie = await ballLottie()
    const json = new TextEncoder().encode(JSON.stringify(lottie))
    const before = { ...createBlankProject(), name: 'Mine' }
    const fromJson = imported(
      await applySvgOps(before, [
        { op: 'importLottie', file: dataUrl(json) },
        { op: 'setArtboard', background: '#112233' },
      ]),
    )
    expect(fromJson).toMatchObject({ name: 'Mine', width: 400, height: 300, duration: 1000 })
    expect(fromJson.background).toBe('#112233')
    expect(Object.keys(fromJson.nodes).length).toBeGreaterThan(0)
    expect(fromJson.tracks.some((track) => track.keyframes.length >= 2)).toBe(true)

    const zip = toDotLottie([{ id: 'ball', json: lottie }])
    const fromZip = imported(
      await applySvgOps(before, [{ op: 'importLottie', file: dataUrl(zip) }]),
    )
    expect(fromZip.width).toBe(400)
    expect(Object.keys(fromZip.nodes)).toEqual(Object.keys(fromJson.nodes))
  })

  it('refuses a file that is no Lottie and a file not read in', async () => {
    const bad = await applySvgOps(createBlankProject(), [
      { op: 'importLottie', file: dataUrl(new TextEncoder().encode('{"v":"5"}')) },
    ])
    expect(bad).toMatchObject({ failure: { index: 0, error: /cannot be imported as a Lottie/ } })
    const unread = await applySvgOps(createBlankProject(), [
      { op: 'importLottie', file: 'anim.json' },
    ])
    expect(unread).toMatchObject({ failure: { index: 0, error: /attachment:<index>/ } })
  })
})
