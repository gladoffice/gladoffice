// SPDX-License-Identifier: Apache-2.0
/**
 * Real `git merge`s of the editor's saved file (docs/spec/svg-editor.md, Git-friendly layout
 * and When the markup and the model disagree): two branches edit one drawing, git merges
 * the text, and the editor opens the result.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createRect } from '../model/factories'
import type { Project, RectNode } from '../model/types'
import { readSvgFile, serializeSvgFile } from './svg-file'

const IDS = ['a', 'b', 'c', 'd', 'e', 'f']

function drawing(): Project {
  const nodes = Object.fromEntries(
    IDS.map((id, index) => [
      id,
      createRect({
        id,
        name: `Box ${id}`,
        width: 40,
        height: 40,
        fill: { kind: 'solid', color: '#336699' },
        transform: { x: 20 + index * 60, y: 40 },
      }),
    ]),
  )
  return {
    schema: 1,
    id: 'drawing',
    name: 'Boxes',
    width: 400,
    height: 120,
    background: '#ffffff',
    fps: 30,
    duration: 2000,
    nodes,
    rootIds: [...IDS],
    tracks: [],
  }
}

const recolour = (project: Project, id: string, color: string): Project => ({
  ...project,
  nodes: { ...project.nodes, [id]: { ...project.nodes[id]!, fill: { kind: 'solid', color } } },
})

const withBox = (project: Project, id: string, top: boolean): Project => ({
  ...project,
  nodes: { ...project.nodes, [id]: createRect({ id, name: `New ${id}`, width: 10, height: 10 }) },
  rootIds: top ? [...project.rootIds, id] : [id, ...project.rootIds],
})

const animate = (project: Project, id: string): Project => ({
  ...project,
  tracks: [
    {
      id: 'spin',
      nodeId: id,
      property: 'rotation',
      keyframes: [
        { id: 'k0', time: 0, value: 0, easing: { kind: 'linear' } },
        { id: 'k1', time: 2000, value: 360, easing: { kind: 'linear' } },
      ],
    },
  ],
})

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

function git(...args: string[]): string {
  return execFileSync('git', args, {
    cwd: dir,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'test',
      GIT_AUTHOR_EMAIL: 'test@example.invalid',
      GIT_COMMITTER_NAME: 'test',
      GIT_COMMITTER_EMAIL: 'test@example.invalid',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
    },
  })
}

/** Commits `base` on main, `ours` on main and `theirs` on a branch, then merges the branch. */
function merge(base: Project, ours: Project, theirs: Project, strategy: string[] = []) {
  dir = mkdtempSync(join(tmpdir(), 'svg-merge-'))
  const file = join(dir, 'drawing.svg')
  const commit = (project: Project, message: string) => {
    writeFileSync(file, serializeSvgFile(project))
    git('add', 'drawing.svg')
    git('commit', '-q', '-m', message)
  }
  git('init', '-q', '-b', 'main')
  commit(base, 'base')
  git('checkout', '-q', '-b', 'theirs')
  commit(theirs, 'theirs')
  git('checkout', '-q', 'main')
  commit(ours, 'ours')
  let clean = true
  try {
    git('merge', '-q', '--no-edit', ...strategy, 'theirs')
  } catch {
    clean = false
  }
  return { clean, text: readFileSync(file, 'utf8') }
}

const fillOf = (project: Project, id: string) =>
  ((project.nodes[id] as RectNode).fill as { color: string }).color

describe('the saved file under git merge', () => {
  it('edits to different shapes merge cleanly and open from the model', () => {
    const base = drawing()
    const { clean, text } = merge(
      base,
      recolour(base, 'a', '#ff0000'),
      recolour(base, 'e', '#00ff00'),
    )
    expect(clean).toBe(true)
    const opened = readSvgFile(text, 'drawing.svg')
    expect(opened).toMatchObject({ fromMetadata: true, markupDiffers: false })
    expect(fillOf(opened.project, 'a')).toBe('#ff0000')
    expect(fillOf(opened.project, 'e')).toBe('#00ff00')
    // the merged file is exactly what the editor saves for the merged drawing
    expect(serializeSvgFile(opened.project)).toBe(text)
  })

  it('shapes added on both branches merge cleanly unless both go on top of the stack', () => {
    const base = drawing()
    const apart = merge(base, withBox(base, 'zz-top', true), withBox(base, 'aa-bottom', false))
    expect(apart.clean).toBe(true)
    const opened = readSvgFile(apart.text, 'drawing.svg')
    expect(opened).toMatchObject({ fromMetadata: true, markupDiffers: false })
    expect(opened.project.rootIds).toEqual(['aa-bottom', ...IDS, 'zz-top'])
    rmSync(dir, { recursive: true, force: true })

    // both on top: which goes above is the user's choice, and git asks for it
    const both = merge(base, withBox(base, 'x-top', true), withBox(base, 'y-top', true))
    expect(both.clean).toBe(false)
    expect(both.text).toMatch(/^<{7} /m)
  })

  it('one branch animates and the other recolours: the merged model keeps both', () => {
    const base = drawing()
    const plain = merge(base, animate(base, 'b'), recolour(base, 'e', '#00ff00'))
    expect(plain.clean).toBe(true)
    const merged = readSvgFile(plain.text, 'drawing.svg')
    expect(merged).toMatchObject({ fromMetadata: true, markupDiffers: false })
    expect(merged.project.tracks.map((track) => track.id)).toEqual(['spin'])
    expect(fillOf(merged.project, 'e')).toBe('#00ff00')
    rmSync(dir, { recursive: true, force: true })

    // Ours also moves the recoloured shape: its one artwork line conflicts, its model fields
    // do not. Git merges the JSON field by field; the artwork's conflicting hunk is taken
    // from ours (-X ours), as a user resolving the markup only would.
    const moved = (project: Project): Project => ({
      ...project,
      nodes: {
        ...project.nodes,
        e: { ...project.nodes.e!, transform: { ...project.nodes.e!.transform, y: 70 } },
      },
    })
    const { clean, text } = merge(base, animate(moved(base), 'b'), recolour(base, 'e', '#00ff00'), [
      '-X',
      'ours',
    ])
    expect(clean).toBe(true)
    const opened = readSvgFile(text, 'drawing.svg')
    // the model wins, keeping the animation, the move and the colour; the notice says so
    expect(opened).toMatchObject({ fromMetadata: true, markupDiffers: true })
    expect(opened.project.tracks.map((track) => track.id)).toEqual(['spin'])
    expect(fillOf(opened.project, 'e')).toBe('#00ff00')
    expect(opened.project.nodes.e!.transform.y).toBe(70)
    // saving rewrites the markup from the merged model, which then opens silently
    const saved = serializeSvgFile(opened.project)
    expect(saved).toContain('#00ff00')
    expect(saved).toContain('@keyframes')
    expect(readSvgFile(saved, 'drawing.svg').markupDiffers).toBe(false)
  })
})
