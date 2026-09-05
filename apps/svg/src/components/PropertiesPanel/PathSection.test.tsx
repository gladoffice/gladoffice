import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import { createPath, createText } from '../../model/factories'
import type { Project, SceneNode } from '../../model/types'
import { useNodeEditStore } from '../../store/node-edit'
import { PathSection } from './PathSection'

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
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  flushSync(() => {
    root.render(<PathSection project={projectWith(nodes)} nodes={nodes} />)
  })
  return {
    text: container.textContent ?? '',
    cleanup() {
      flushSync(() => root.unmount())
      container.remove()
    },
  }
}

describe('PathSection hints', () => {
  it('asks for a path when the selection holds none', () => {
    useNodeEditStore.getState().clear()

    const { text, cleanup } = render([createText({ id: 'label', text: 'hi' })])

    expect(text).toContain('Select a path to edit its nodes')
    cleanup()
  })

  it('reports data it could not parse instead of asking for a path', () => {
    useNodeEditStore.getState().clear()

    const { text, cleanup } = render([createPath({ id: 'curve', d: 'not path data' })])

    expect(text).toContain('could not be parsed')
    expect(text).not.toContain('Select a path to edit its nodes')
    cleanup()
  })

  it('shows the node controls for a path it can parse', () => {
    useNodeEditStore.getState().clear()

    const { text, cleanup } = render([createPath({ id: 'curve', d: 'M0 0 L10 0 L10 10' })])

    expect(text).toContain('Add node')
    expect(text).toContain('Close path')
    expect(text).not.toContain('Select a path to edit its nodes')
    cleanup()
  })
})
