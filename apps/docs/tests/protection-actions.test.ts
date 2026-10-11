// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'
import type { DocState } from '../src/renderer/doc-state'
import {
  createProtectionActions,
  type ProtectionActionsContext,
} from '../src/renderer/protection-actions'

const verify = vi.hoisted(() => vi.fn())
vi.mock('@gladoffice/docx-engine', () => ({ verifyProtectionPassword: verify }))
vi.mock('react', () => {
  throw new Error('Protection actions must not load React')
})
beforeEach(() => verify.mockReset().mockResolvedValue(true))
function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
function setup() {
  const mutations = {
    setModifyPwdPrompt: vi.fn<ProtectionActionsContext['setModifyPwdPrompt']>((prompt) => {
      ctx.modifyPwdPrompt = prompt
    }),
    setShowProtectDialog: vi.fn<ProtectionActionsContext['setShowProtectDialog']>((open) => {
      ctx.showProtectDialog = open
    }),
    setWriteProtection: vi.fn(),
    setWriteProtectionDirty: vi.fn(),
    setModifyUnlocked: vi.fn(),
    setProtection: vi.fn(),
    setProtectionDirty: vi.fn(),
    setRemovePersonalInfo: vi.fn(),
    setRemovePersonalInfoDirty: vi.fn(),
    setStatus: vi.fn(),
  }
  const ctx: ProtectionActionsContext = {
    lifetime: {},
    doc: { filePath: '/original.docx' } as DocState,
    editor: { isDestroyed: false },
    readMode: false,
    modifyPwdPrompt: { requestKey: {}, value: 'secret', errorKey: '' },
    showProtectDialog: true,
    writeProtection: { hash: 'hash', salt: 'salt' },
    dirtyRef: { current: false },
    passwordFailureMessage: () => 'Password encryption is unavailable for this document.',
    t: (key) => key,
    ...mutations,
  }
  return { ctx, mutations, actions: createProtectionActions(() => ctx) }
}

it('Docs protection actions fence password verification after opening read-only', async () => {
  const { ctx, actions } = setup()
  const verification = deferred<boolean>()
  verify.mockReturnValueOnce(verification.promise)
  const pending = actions.submitModifyPassword()
  await actions.submitModifyPassword()
  expect(verify).toHaveBeenCalledOnce()
  vi.mocked(ctx.setModifyPwdPrompt).mockImplementation(() => {})
  actions.cancelModifyPassword()
  verification.resolve(true)
  await pending
  expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
})

it('Docs protection actions preserve modify prompt keys on wrong passwords and surface crypto failures', async () => {
  const { ctx, actions } = setup()
  const requestKey = ctx.modifyPwdPrompt!.requestKey
  verify.mockResolvedValueOnce(false)
  await actions.submitModifyPassword()
  expect(ctx.modifyPwdPrompt).toEqual({ requestKey, value: '', errorKey: 'appDocPwdWrong' })
  ctx.modifyPwdPrompt = { ...ctx.modifyPwdPrompt!, value: 'retry', errorKey: '' }
  verify.mockRejectedValueOnce(new Error('crypto failed'))
  await expect(actions.submitModifyPassword()).rejects.toThrow('crypto failed')
  expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
  await actions.submitModifyPassword()
  expect(ctx.setModifyUnlocked).toHaveBeenCalledWith(true)
  expect(ctx.modifyPwdPrompt).toBeNull()
})

it.each(['doc', 'editor', 'destroyed', 'lifetime', 'dispose', 'invalidate'] as const)(
  'Docs protection actions ignore stale verification after document replacement or teardown: %s',
  async (change) => {
    const { ctx, actions } = setup()
    const verification = deferred<boolean>()
    verify.mockReturnValueOnce(verification.promise)
    const pending = actions.submitModifyPassword()
    if (change === 'doc') ctx.doc = { ...ctx.doc! }
    if (change === 'editor') ctx.editor = { isDestroyed: false }
    if (change === 'destroyed') Object.assign(ctx.editor!, { isDestroyed: true })
    if (change === 'lifetime') ctx.lifetime = {}
    if (change === 'dispose') actions.dispose()
    if (change === 'invalidate') actions.invalidate()
    verification.resolve(true)
    await pending
    expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
    expect(ctx.setModifyPwdPrompt).not.toHaveBeenCalled()
  },
)

it('Docs protection actions commit all requested settings at once', async () => {
  const { ctx, actions } = setup()
  await actions.apply({ writeProtection: null, protection: null, removePersonalInfo: true })
  expect(ctx.setWriteProtection).toHaveBeenCalledWith(null)
  expect(ctx.setWriteProtectionDirty).toHaveBeenCalledWith(true)
  expect(ctx.setModifyUnlocked).toHaveBeenCalledWith(true)
  expect(ctx.setProtection).toHaveBeenCalledWith(null)
  expect(ctx.setProtectionDirty).toHaveBeenCalledWith(true)
  expect(ctx.setRemovePersonalInfo).toHaveBeenCalledWith(true)
  expect(ctx.setRemovePersonalInfoDirty).toHaveBeenCalledWith(true)
  expect(ctx.dirtyRef.current).toBe(true)
  expect(ctx.setStatus).toHaveBeenCalledWith('appProtectUpdated')
  expect(ctx.setShowProtectDialog).toHaveBeenCalledWith(false)
})

it('Docs protection actions reject unsupported encryption without partial changes and permit retry', async () => {
  const { ctx, actions, mutations } = setup()
  for (const openPassword of ['new', null]) {
    await expect(
      actions.apply({ openPassword, protection: null, removePersonalInfo: true }),
    ).rejects.toMatchObject({
      message: ctx.passwordFailureMessage(),
      code: 'password-encryption-unavailable',
    })
  }
  for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  expect(ctx.dirtyRef.current).toBe(false)
  await actions.apply({ protection: null, removePersonalInfo: true })
  expect(ctx.setProtection).toHaveBeenCalledOnce()
})

it('Docs protection actions allow removing configured editing restrictions', async () => {
  const { ctx, actions } = setup()
  await actions.apply({ protection: null })
  expect(ctx.setProtection).toHaveBeenCalledWith(null)
})

it.each(['readMode', 'noDoc', 'closed', 'destroyed'] as const)(
  'Docs protection actions refuse application when %s',
  async (state) => {
    const { ctx, actions, mutations } = setup()
    if (state === 'readMode') ctx.readMode = true
    if (state === 'noDoc') ctx.doc = null
    if (state === 'closed') ctx.showProtectDialog = false
    if (state === 'destroyed') Object.assign(ctx.editor!, { isDestroyed: true })
    await actions.apply({ openPassword: 'new', protection: null })
    for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  },
)

it('Docs protection actions fence pending modify work when its document changes', async () => {
  const { ctx, actions } = setup()
  const wait = deferred<boolean>()
  verify.mockReturnValue(wait.promise)
  const pending = actions.submitModifyPassword()
  ctx.doc = { ...ctx.doc! }
  wait.resolve(true)
  await pending
  expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
})

it.each(['prompt', 'value', 'credentials'] as const)(
  'Docs protection actions fence modify verification when %s changes',
  async (change) => {
    const { ctx, actions } = setup()
    const wait = deferred<boolean>()
    verify.mockReturnValue(wait.promise)
    const pending = actions.submitModifyPassword()
    if (change === 'prompt') ctx.modifyPwdPrompt = { ...ctx.modifyPwdPrompt!, requestKey: {} }
    if (change === 'value') ctx.modifyPwdPrompt = { ...ctx.modifyPwdPrompt!, value: 'changed' }
    if (change === 'credentials') ctx.writeProtection = { hash: 'replacement' }
    wait.resolve(true)
    await pending
    expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
  },
)

it('Docs protection actions close an unchanged dialog without dirtying the document', async () => {
  const { ctx, actions } = setup()
  await actions.apply({})
  expect(ctx.setShowProtectDialog).toHaveBeenCalledWith(false)
  expect(ctx.setStatus).not.toHaveBeenCalled()
  expect(ctx.dirtyRef.current).toBe(false)
})
