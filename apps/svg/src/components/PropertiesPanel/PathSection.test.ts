// SPDX-License-Identifier: Apache-2.0
import { render as renderComponent } from '@testing-library/svelte'
import { describe, expect, it } from 'vitest'
import { createPath, createText } from '../../model/factories'
import type { Project, SceneNode } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import PathSection from './PathSection.svelte'

function projectWith(nodes: SceneNode[]): Project {
  return {
    version: 1,
    id: 'path-section-project',
    name: 'Path section test',
    width: 800,
    height: 600,
    background: '#ffffff',
    fps: 30,
    duration: 2000,
    nodes: Object.fromEntries(nodes.map((node) => [node.id, node])),
    rootIds: nodes.map((node) => node.id),
    tracks: [],
  }
}

function render(nodes: SceneNode[]): { text: string; cleanup(): void } {
  const { container, unmount } = renderComponent(PathSection, {
    props: { project: projectWith(nodes), nodes },
    context: editorContext(new Editor()),
  })
  return {
    text: container.textContent ?? '',
    cleanup: unmount,
  }
}

describe('PathSection hints', () => {
  it('asks for a path when the selection holds none', () => {
    const { text, cleanup } = render([createText({ id: 'label', text: 'hi' })])

    expect(text).toContain('Select a path to edit its nodes')
    cleanup()
  })

  it('reports data it could not parse instead of asking for a path', () => {
    const { text, cleanup } = render([createPath({ id: 'curve', d: 'not path data' })])

    expect(text).toContain('could not be parsed')
    expect(text).not.toContain('Select a path to edit its nodes')
    cleanup()
  })

  it('shows the node controls for a path it can parse', () => {
    const { text, cleanup } = render([createPath({ id: 'curve', d: 'M0 0 L10 0 L10 10' })])

    expect(text).toContain('Add node')
    expect(text).toContain('Close path')
    expect(text).not.toContain('Select a path to edit its nodes')
    cleanup()
  })

  it('a disabled Add node says how to add a point', () => {
    const nodes = [createPath({ id: 'curve', d: 'M0 0 L10 0 L10 10' })]
    const { container, unmount } = renderComponent(PathSection, {
      props: { project: projectWith(nodes), nodes },
      context: editorContext(new Editor()),
    })
    const add = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Add node',
    )!
    expect(add.disabled).toBe(true)
    expect(add.title).toBe('Double-click the path to add a point')
    unmount()
  })
})
