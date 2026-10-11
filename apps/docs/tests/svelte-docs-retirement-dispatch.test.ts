// SPDX-License-Identifier: Apache-2.0
import { afterAll, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const restorePlatform = vi.hoisted(() => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'platform')
  Object.defineProperty(navigator, 'platform', { configurable: true, value: 'Linux x86_64' })
  return () => {
    if (descriptor) Object.defineProperty(navigator, 'platform', descriptor)
    else Reflect.deleteProperty(navigator, 'platform')
  }
})
afterAll(restorePlatform)
vi.mock('react', () => {
  throw new Error('Native retirement dispatch must not import React')
})

it('Docs native Ctrl+Y redoes the undone edit without changing its content', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.insertContent('Redo keyboard target')
  const edited = editor.getJSON()
  expect(view.key('KeyZ', 'z', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getText()).toBe('')
  expect(view.key('KeyY', 'y', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getJSON()).toEqual(edited)
  expect(editor.commands.undo()).toBe(true)
  expect(editor.getText()).toBe('')
})

it('Docs native Ctrl+Y respects read mode and form-field ownership', async () => {
  const view = await nativeRetirementDocs()
  const editor = view.controller.editor
  editor.commands.insertContent('Pending redo')
  editor.commands.undo()
  const before = editor.getJSON()
  const font = view.target.querySelector<HTMLInputElement>('.rb-font-family')!
  expect(view.key('KeyY', 'y', { ctrlKey: true }, font).defaultPrevented).toBe(false)
  expect(editor.getJSON()).toEqual(before)
  view.controller.setReadMode(true)
  flushSync()
  view.key('KeyY', 'y', { ctrlKey: true })
  expect(editor.getJSON()).toEqual(before)
  view.controller.setReadMode(false)
  flushSync()
  expect(view.key('KeyY', 'y', { ctrlKey: true }).defaultPrevented).toBe(true)
  expect(editor.getText()).toBe('Pending redo')
})
