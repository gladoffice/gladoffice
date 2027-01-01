// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { applySvgOps } from '../agent/svg-ops'
import { recordedMarkup } from './record'
import { recording, sample, scripted } from './testing'

const BOX = '<rect id="box" x="10" width="10" height="80"/>'
const moving = (ms: number) => sample(10 + Math.min(ms, 1000) / 10, 0)
const answer = () =>
  Promise.resolve(recording('box', moving(0), moving, { losses: ['random', 'pointer'] }))

it('the recorded drawing is at rest, its elements naming their layers, where the file had them', () => {
  const markup = recordedMarkup(
    scripted(
      '<rect id="turned" x="100" y="20" width="9" height="9" transform="rotate(30 100 20)"/>' +
        '<text id="note" x="5" y="9">a<tspan fill="red">b</tspan></text>',
    ),
  )
  // the script turns it by rotate(40 100 20), so its x and y are still there
  expect(markup).toMatch(/<rect[^>]* x="100" y="20"[^>]*data-glad-layer="turned"/)
  expect(markup).toContain('<text data-glad-layer="note"')
  expect(markup).toContain('go()')
  expect(markup).not.toContain('@keyframes')
})

it('recordScript replaces the drawing, keeps its name and says what was lost', async () => {
  const project = { ...scripted(BOX), name: 'Mine' }
  const ops = [{ op: 'recordScript' }, { op: 'setArtboard', width: 500 }]
  const result = await applySvgOps(project, ops, undefined, undefined, answer)
  if ('failure' in result) throw new Error(result.failure.error)
  expect(result.project).toMatchObject({ name: 'Mine', width: 500, duration: 1000, loop: false })
  expect(result.project.tracks.map(({ property }) => property)).toEqual(['x'])
  expect(result.records[0]!.warnings).toEqual([
    { code: 'script_record', message: 'The script is now an animation of 1 s that plays once.' },
    {
      code: 'script_record',
      message: 'What it does on a click, a key or the pointer is left out.',
    },
    { code: 'script_record', message: 'It uses random numbers: this is one run of it.' },
  ])
})

it('recordScript after another op, without a script or without a browser is refused', async () => {
  const project = scripted(BOX)
  const refusal = async (...args: Parameters<typeof applySvgOps>) => {
    const result = await applySvgOps(...args)
    return 'failure' in result ? result.failure.error : ''
  }
  const record = { op: 'recordScript' }
  const resize = { op: 'setArtboard', width: 500 }
  expect(await refusal(project, [resize, record], undefined, undefined, answer)).toContain(
    'comes first',
  )
  const plain = { ...project, preserved: undefined }
  expect(await refusal(plain, [record], undefined, undefined, answer)).toContain('no script')
  expect(await refusal(project, [record])).toContain('cannot run here')
  const forged = () => Promise.resolve({ elements: 'all' })
  expect(await refusal(project, [record], undefined, undefined, forged)).toContain(
    'could not be recorded',
  )
})
