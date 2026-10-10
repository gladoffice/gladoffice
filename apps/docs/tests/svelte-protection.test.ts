// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { DocProtection } from '@gladoffice/docx-engine'
import Protect from '../src/web-svelte/ProtectDialog.svelte'
import Password from '../src/web-svelte/PasswordDialog.svelte'
import PasswordInput from '../src/web-svelte/PasswordInput.svelte'
import { createComponentProps } from '../src/web-svelte/component-props.svelte'

const cryptoOps = vi.hoisted(() => ({ hash: vi.fn(), verify: vi.fn() }))
vi.mock('@gladoffice/docx-engine', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  hashProtectionPassword: cryptoOps.hash,
  verifyProtectionPassword: cryptoOps.verify,
}))
vi.mock('react', () => {
  throw new Error('Svelte protection must not load React')
})
const creds = { hash: 'existing-hash', salt: 'existing-salt', spinCount: 1000, algorithmSid: 14 }
const disposers: (() => void | Promise<void>)[] = []
beforeEach(() => {
  cryptoOps.hash.mockReset().mockResolvedValue(creds)
  cryptoOps.verify.mockReset().mockResolvedValue(true)
})
afterEach(async () => {
  for (const dispose of disposers.splice(0)) await dispose()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function input(element: HTMLInputElement, value: string) {
  element.value = value
  element.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function key(element: HTMLElement, value: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', {
    key: value,
    bubbles: true,
    cancelable: true,
    ...init,
  })
  element.dispatchEvent(event)
  flushSync()
  return event
}
function protect(overrides: Partial<ComponentProps<typeof Protect>> = {}) {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.textContent = 'Protect'
  opener.focus()
  const props = createComponentProps({
    encrypted: false,
    writeProtection: null,
    protection: null,
    removePersonalInfo: false,
    lang: 'en',
    canEdit: true,
    documentKey: {},
    onCancel: vi.fn(),
    onApply: vi.fn(),
    ...overrides,
  }) as ComponentProps<typeof Protect>
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Protect, { target, props })
  flushSync()
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  disposers.unshift(dispose)
  const fields = () => [...target.querySelectorAll<HTMLInputElement>('.pwd-wrap input')]
  const apply = async () => {
    target.querySelector<HTMLButtonElement>('.btn-primary')!.click()
    await tick()
    await tick()
  }
  const check = async (index: number) => {
    target.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')[index]!.click()
    await tick()
  }
  const mode = async (index: number) => {
    target.querySelectorAll<HTMLInputElement>('input[type="radio"]')[index]!.click()
    await tick()
  }
  return { props, target, fields, apply, check, mode, dispose, opener }
}
it('Docs protection keeps the same document editable across adapter prop updates', async () => {
  const documentKey = { id: 'same-document' }
  const ui = protect({ documentKey })
  expect(ui.fields()[0].disabled).toBe(false)
  input(ui.fields()[0], 'keep-draft')
  flushSync(() => Object.assign(ui.props, { documentKey, canEdit: true, lang: 'en' }))
  expect(ui.fields()[0].disabled).toBe(false)
  expect(ui.fields()[0].value).toBe('keep-draft')
  flushSync(() => Object.assign(ui.props, { documentKey: { id: 'other-document' } }))
  expect(ui.fields()[0].disabled).toBe(true)
})

function password() {
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const props: ComponentProps<typeof Password> = createComponentProps({
    lang: 'en',
    title: 'Password',
    body: 'Open document',
    label: 'Password field',
    value: '',
    error: '',
    busy: false,
    submitLabel: 'OK',
    cancelLabel: 'Cancel',
    onChange: (value: string) => {
      props.value = value
    },
    onSubmit: vi.fn(),
    onCancel: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(Password, { target, props })
  flushSync()
  let disposed = false
  const dispose = async () => {
    if (!disposed) {
      disposed = true
      await unmount(component)
    }
  }
  disposers.unshift(dispose)
  return { props, target, field: target.querySelector<HTMLInputElement>('input')!, opener, dispose }
}

it('Docs Svelte protection preserves unchanged passwords and read-only recommendation', async () => {
  const ui = protect({
    encrypted: true,
    writeProtection: { ...creds, recommended: true },
    protection: { edit: 'comments', enforced: true, ...creds },
  })
  expect(ui.target.querySelectorAll('.pwd-eye')).toHaveLength(0)
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenLastCalledWith({})
  input(ui.fields()[2]!, '')
  input(ui.fields()[3]!, '')
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenLastCalledWith({ writeProtection: { recommended: true } })
  input(ui.fields()[0]!, '')
  input(ui.fields()[1]!, '')
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenLastCalledWith({
    openPassword: null,
    writeProtection: { recommended: true },
  })
  expect(cryptoOps.hash).not.toHaveBeenCalled()
  expect(cryptoOps.verify).not.toHaveBeenCalled()
})

it('Docs Svelte protection validates confirmation and offers every restriction mode', async () => {
  const ui = protect()
  input(ui.fields()[0]!, 'open')
  input(ui.fields()[1]!, 'different')
  await ui.apply()
  expect(ui.props.onApply).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
    translate('en', 'appEncMismatch'),
  )
  input(ui.fields()[1]!, 'open')
  expect(ui.target.querySelector('[role="alert"]')).toBeNull()
  await ui.check(0)
  await ui.check(1)
  for (const [index, edit] of ['trackedChanges', 'comments', 'readOnly', 'forms'].entries()) {
    await ui.mode(index)
    await ui.apply()
    expect(ui.props.onApply).toHaveBeenLastCalledWith({
      openPassword: 'open',
      protection: { edit, enforced: true },
      removePersonalInfo: true,
    })
  }
  const primary = ui.target.querySelector<HTMLButtonElement>('.btn-primary')!
  ui.props.canEdit = false
  await tick()
  expect(primary.disabled).toBe(true)
  key(ui.fields()[0]!, 'Enter')
  expect(ui.props.onApply).toHaveBeenCalledTimes(4)
})

it('Docs Svelte protection verifies changes and preserves existing restriction credentials', async () => {
  const protection: DocProtection = { edit: 'readOnly', enforced: true, ...creds }
  const ui = protect({ protection })
  await ui.mode(0)
  input(ui.fields().at(-1)!, 'wrong')
  cryptoOps.verify.mockResolvedValueOnce(false)
  await ui.apply()
  expect(ui.props.onApply).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
    translate('en', 'appWrongPassword'),
  )
  input(ui.fields().at(-1)!, 'correct')
  await ui.apply()
  expect(cryptoOps.verify).toHaveBeenLastCalledWith('correct', expect.objectContaining(protection))
  expect(ui.props.onApply).toHaveBeenLastCalledWith({
    protection: { ...creds, edit: 'trackedChanges', enforced: true },
  })
  expect(cryptoOps.hash).not.toHaveBeenCalled()
  await ui.check(0)
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenLastCalledWith({ protection: null })
})

it.each(['cancel', 'dispose', 'permission'] as const)(
  'Docs Svelte protection ignores late hashing after cancel disposal or permission loss: %s',
  async (reason) => {
    const ui = protect()
    const pending = deferred<typeof creds>()
    cryptoOps.hash.mockReturnValueOnce(pending.promise)
    input(ui.fields()[2]!, 'new modify password')
    input(ui.fields()[3]!, 'new modify password')
    await ui.apply()
    expect(ui.fields().every((field) => field.disabled)).toBe(true)
    await ui.apply()
    expect(cryptoOps.hash).toHaveBeenCalledOnce()
    if (reason === 'cancel')
      ui.target.querySelector<HTMLButtonElement>('.modal-actions button')!.click()
    if (reason === 'dispose') await ui.dispose()
    if (reason === 'permission') {
      ui.props.canEdit = false
      await tick()
      ui.props.canEdit = true
      await tick()
    }
    pending.resolve(creds)
    await tick()
    await tick()
    expect(ui.props.onApply).not.toHaveBeenCalled()
  },
)

it('Docs Svelte protection ignores late verification after document replacement', async () => {
  const ui = protect({ protection: { edit: 'readOnly', enforced: true, ...creds } })
  const pending = deferred<boolean>()
  cryptoOps.verify.mockReturnValueOnce(pending.promise)
  await ui.check(0)
  input(ui.fields().at(-1)!, 'correct')
  await ui.apply()
  ui.props.documentKey = {}
  await tick()
  pending.resolve(true)
  await tick()
  await tick()
  expect(ui.props.onApply).not.toHaveBeenCalled()
})

it('Docs Svelte protection preserves drafts focus and errors across all UI languages', async () => {
  const ui = protect()
  input(ui.fields()[0]!, 'unfinished')
  await ui.apply()
  const field = ui.fields()[0]!
  field.focus()
  field.setSelectionRange(2, 5)
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(document.activeElement).toBe(field)
    expect(field.value).toBe('unfinished')
    expect(field.selectionStart).toBe(2)
    expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
      translate(lang, 'appEncMismatch'),
    )
    expect(ui.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'appProtectTitle'),
    )
  }
})

it('Docs Svelte protection handles crypto failures and permits retry', async () => {
  const ui = protect()
  cryptoOps.hash.mockRejectedValueOnce(new Error('Hash unavailable'))
  input(ui.fields()[2]!, 'modify')
  input(ui.fields()[3]!, 'modify')
  await ui.apply()
  expect(ui.props.onApply).not.toHaveBeenCalled()
  expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain('Hash unavailable')
  expect(ui.target.querySelector<HTMLButtonElement>('.btn-primary')!.disabled).toBe(false)
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenCalledWith({ writeProtection: creds })
})

it('Docs Svelte password prompt guards empty busy and composition submissions', async () => {
  const ui = password()
  key(ui.field, 'Enter')
  expect(ui.props.onSubmit).not.toHaveBeenCalled()
  input(ui.field, 'password')
  key(ui.field, 'Enter', { isComposing: true })
  expect(ui.props.onSubmit).not.toHaveBeenCalled()
  ui.props.busy = true
  await tick()
  key(ui.field, 'Enter')
  expect(ui.props.onSubmit).not.toHaveBeenCalled()
  ui.props.busy = false
  await tick()
  const pending = deferred<void>()
  ui.props.onSubmit = vi.fn(() => pending.promise)
  key(ui.field, 'Enter')
  key(ui.field, 'Enter')
  expect(ui.props.onSubmit).toHaveBeenCalledOnce()
  expect(ui.field.disabled).toBe(true)
  pending.resolve()
  await tick()
  await tick()
  expect(ui.field.disabled).toBe(false)
})

it('Docs Svelte password prompt traps focus cancels and restores its opener', async () => {
  const ui = password()
  expect(document.activeElement).toBe(ui.field)
  input(ui.field, 'secret')
  ui.target.querySelector<HTMLButtonElement>('.btn-primary')!.focus()
  expect(key(document.activeElement as HTMLElement, 'Tab').defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(ui.field)
  key(ui.field, 'Escape')
  expect(ui.props.onCancel).toHaveBeenCalledOnce()
  await ui.dispose()
  expect(document.activeElement).toBe(ui.opener)
})

it('Docs Svelte password reveal preserves caret and cleans up pending work', async () => {
  let restore: FrameRequestCallback | undefined
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((callback: FrameRequestCallback) => {
      restore = callback
      return 42
    }),
  )
  const cancel = vi.fn()
  vi.stubGlobal('cancelAnimationFrame', cancel)
  const props: ComponentProps<typeof PasswordInput> = createComponentProps({
    value: 'secret text',
    lang: 'en',
    disabled: false,
    hideReveal: false,
    onChange: vi.fn(),
  })
  const target = document.body.appendChild(document.createElement('div'))
  const component = mount(PasswordInput, { target, props })
  flushSync()
  const field = target.querySelector<HTMLInputElement>('input')!
  field.focus()
  field.setSelectionRange(2, 5)
  target.querySelector<HTMLButtonElement>('button')!.click()
  await tick()
  expect(field.type).toBe('text')
  expect(document.activeElement).toBe(field)
  expect(field.selectionStart).toBe(2)
  expect(field.selectionEnd).toBe(5)
  for (const lang of LANGS) {
    props.lang = lang
    await tick()
    expect(document.activeElement).toBe(field)
    expect(field.type).toBe('text')
    expect(target.querySelector('button')?.getAttribute('aria-label')).toBe(
      translate(lang, 'appPwdHide'),
    )
  }
  props.hideReveal = true
  await tick()
  expect(field.type).toBe('password')
  expect(target.querySelector('button')).toBeNull()
  await unmount(component)
  expect(cancel).toHaveBeenCalledWith(42)
  restore?.(0)
  expect(document.activeElement).not.toBe(field)
})

it('Docs Svelte protection hashes replacement passwords and retains recommendation', async () => {
  const ui = protect({ writeProtection: { ...creds, recommended: true } })
  input(ui.fields()[2]!, 'new modify')
  input(ui.fields()[3]!, 'new modify')
  await ui.check(0)
  input(ui.fields()[4]!, 'new restriction')
  await ui.apply()
  expect(cryptoOps.hash.mock.calls).toEqual([['new modify'], ['new restriction']])
  expect(ui.props.onApply).toHaveBeenLastCalledWith({
    writeProtection: { recommended: true, ...creds },
    protection: { edit: 'trackedChanges', enforced: true, ...creds },
  })
})

it('Docs Svelte protection removes plain modify credentials and refuses a changed security snapshot', async () => {
  const ui = protect({ writeProtection: creds })
  input(ui.fields()[2]!, '')
  input(ui.fields()[3]!, '')
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenLastCalledWith({ writeProtection: null })
  ui.props.protection = { edit: 'forms', enforced: true }
  await tick()
  await ui.apply()
  expect(ui.props.onApply).toHaveBeenCalledOnce()
})

it('Docs Svelte password prompt retains controlled drafts and reveal state across languages', async () => {
  const ui = password()
  input(ui.field, 'draft password')
  ui.field.focus()
  ui.field.setSelectionRange(1, 5)
  ui.target.querySelector<HTMLButtonElement>('.pwd-eye')!.click()
  await tick()
  for (const lang of LANGS) {
    Object.assign(ui.props, {
      lang,
      title: translate(lang, 'appModifyPwdTitle'),
      body: translate(lang, 'appModifyPwdBody', { name: 'draft.docx' }),
      label: translate(lang, 'appDocPwdLabel'),
      error: translate(lang, 'appDocPwdWrong'),
      submitLabel: translate(lang, 'appOk'),
      cancelLabel: translate(lang, 'appOpenReadOnly'),
    })
    await tick()
    expect(document.activeElement).toBe(ui.field)
    expect(ui.field.value).toBe('draft password')
    expect(ui.field.type).toBe('text')
    expect(ui.field.selectionStart).toBe(1)
    expect(ui.target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(
      translate(lang, 'appModifyPwdTitle'),
    )
  }
})

it('Docs Svelte password prompt reports async failures and ignores cancellation completion', async () => {
  const ui = password()
  input(ui.field, 'password')
  ui.props.onSubmit = vi.fn().mockRejectedValue(new Error('Verification unavailable'))
  key(ui.field, 'Enter')
  await tick()
  await tick()
  expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
    translate('en', 'appPasswordFailed', { error: 'Verification unavailable' }),
  )
  const pending = deferred<void>()
  ui.props.onSubmit = vi.fn(() => pending.promise)
  key(ui.field, 'Enter')
  key(ui.field, 'Escape')
  expect(ui.props.onCancel).toHaveBeenCalledOnce()
  pending.reject(new Error('Late failure'))
  await tick()
  await tick()
  expect(ui.target.querySelector('[role="alert"]')).toBeNull()
  await ui.dispose()
})

it('Docs Svelte protection awaits application and displays host failures without closing', async () => {
  const pending = deferred<void>()
  const onApply = vi.fn().mockReturnValueOnce(pending.promise).mockResolvedValue(undefined)
  const ui = protect({ onApply })
  await ui.check(1)
  await ui.apply()
  expect(ui.target.querySelector<HTMLButtonElement>('.btn-primary')!.disabled).toBe(true)
  expect(ui.props.onCancel).not.toHaveBeenCalled()
  pending.reject(new Error('Host refused the password'))
  await tick()
  await tick()
  expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
    translate('en', 'appProtectFailed', { error: 'Host refused the password' }),
  )
  expect(ui.target.querySelector<HTMLButtonElement>('.btn-primary')!.disabled).toBe(false)
  await ui.apply()
  expect(onApply).toHaveBeenCalledTimes(2)
  expect(onApply).toHaveBeenLastCalledWith({ removePersonalInfo: true })
  expect(ui.target.querySelector('[role="alert"]')).toBeNull()
})

it('Docs Svelte protection relabels unavailable encryption failures across all UI languages', async () => {
  const failure = Object.assign(new Error('A host message captured before the language changed'), {
    code: 'password-encryption-unavailable',
  })
  const ui = protect({ onApply: vi.fn().mockRejectedValue(failure) })
  input(ui.fields()[0]!, 'Keep this draft')
  input(ui.fields()[1]!, 'Keep this draft')
  await ui.apply()
  const field = ui.fields()[0]!
  field.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.target.querySelector('[role="alert"]')?.textContent).toContain(
      translate(lang, 'appProtectFailed', {
        error: translate(lang, 'appProtectPasswordUnavailable'),
      }),
    )
    expect(field.value).toBe('Keep this draft')
    expect(document.activeElement).toBe(field)
  }
})
