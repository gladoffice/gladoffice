// SPDX-License-Identifier: Apache-2.0
// One tool of the Tools page on an empty page, and its controls used as a person does.
import { fireEvent } from '@testing-library/dom'
import { mount, tick, unmount, type Component } from 'svelte'

let close: (() => Promise<void>) | undefined

/** Shows a tool; returns what closes it. */
export function show(tool: Component): () => Promise<void> {
  const component = mount(tool, { target: document.body })
  return (close = async () => {
    close = undefined
    await unmount(component)
  })
}
export async function cleanup(): Promise<void> {
  await close?.()
  document.body.replaceChildren()
}

export async function click(target: Element): Promise<void> {
  fireEvent.click(target)
  await tick()
}
export async function input(target: Element, value: string): Promise<void> {
  fireEvent.input(target, { target: { value } })
  await tick()
}
export async function keyDown(target: Element, key: string): Promise<void> {
  fireEvent.keyDown(target, { key })
  await tick()
}
