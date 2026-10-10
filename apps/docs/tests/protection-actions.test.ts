// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'
import type { OpenFileResult } from '@gladoffice/docs-core/shared/ipc'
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
const file = { path: '/opened.docx', dataUrl: 'data:application/zip;base64,AA==' } as OpenFileResult
function setup() {
  const mutations = {
    setDoc: vi.fn<ProtectionActionsContext['setDoc']>((next) => {
      ctx.doc = typeof next === 'function' ? next(ctx.doc) : next
    }),
    setDocPwdPrompt: vi.fn<ProtectionActionsContext['setDocPwdPrompt']>((prompt) => {
      ctx.docPwdPrompt = prompt
    }),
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
    doc: { filePath: '/original.docx', encrypted: false } as DocState,
    editor: { isDestroyed: false },
    tornDown: false,
    readMode: false,
    docPwdPrompt: {
      requestKey: {},
      path: '/locked.docx',
      name: 'locked.docx',
      value: 'secret',
      errorKey: '',
      busy: false,
    },
    modifyPwdPrompt: { requestKey: {}, value: 'secret', errorKey: '' },
    showProtectDialog: true,
    writeProtection: { hash: 'hash', salt: 'salt' },
    protection: { enforced: true, edit: 'readOnly' },
    removePersonalInfo: false,
    dirtyRef: { current: false },
    openDocxDecrypt: vi.fn().mockResolvedValue({ ok: true, result: file }),
    confirmDocumentReplace: vi.fn().mockResolvedValue(true),
    commitOpenedFile: vi.fn().mockResolvedValue(undefined),
    resetFile: vi.fn().mockResolvedValue(undefined),
    setDocPassword: vi.fn().mockResolvedValue({ ok: true }),
    passwordFailureMessage: () => 'Password encryption is unavailable for this document.',
    t: (key) => key,
    ...mutations,
  }
  return { ctx, mutations, actions: createProtectionActions(() => ctx) }
}

it('Docs protection actions fence decryption across cancellation and replacement confirmation', async () => {
  const { ctx, actions } = setup()
  const decrypt = deferred<Awaited<ReturnType<typeof ctx.openDocxDecrypt>>>()
  vi.mocked(ctx.openDocxDecrypt).mockReturnValue(decrypt.promise)
  const pending = actions.submitOpenPassword()
  expect(ctx.docPwdPrompt?.busy).toBe(true)
  // Cancellation takes effect even when a framework has not rendered the closed prompt yet.
  vi.mocked(ctx.setDocPwdPrompt).mockImplementation(() => {})
  actions.cancelOpenPassword()
  decrypt.resolve({ ok: true, result: file })
  await pending
  expect(ctx.confirmDocumentReplace).not.toHaveBeenCalled()
  expect(ctx.commitOpenedFile).not.toHaveBeenCalled()
  expect(ctx.resetFile).not.toHaveBeenCalled()
})

it('Docs protection actions recheck cancellation after the replacement confirmation', async () => {
  const { ctx, actions } = setup()
  const confirm = deferred<boolean>()
  vi.mocked(ctx.confirmDocumentReplace).mockReturnValue(confirm.promise)
  const pending = actions.submitOpenPassword()
  await Promise.resolve()
  expect(ctx.confirmDocumentReplace).toHaveBeenCalledOnce()
  actions.cancelOpenPassword()
  confirm.resolve(true)
  await pending
  expect(ctx.commitOpenedFile).not.toHaveBeenCalled()
})

it('Docs protection actions preserve prompt identity through busy and error updates', async () => {
  const { ctx, actions } = setup()
  const key = ctx.docPwdPrompt!.requestKey
  vi.mocked(ctx.confirmDocumentReplace).mockResolvedValueOnce(false)
  await actions.submitOpenPassword()
  expect(ctx.docPwdPrompt).toMatchObject({ requestKey: key, value: 'secret', busy: false })
  expect(ctx.commitOpenedFile).not.toHaveBeenCalled()
  vi.mocked(ctx.openDocxDecrypt).mockResolvedValueOnce({ ok: false, reason: 'wrong-password' })
  await actions.submitOpenPassword()
  expect(ctx.docPwdPrompt).toMatchObject({
    requestKey: key,
    value: '',
    errorKey: 'appDocPwdWrong',
    busy: false,
  })
  ctx.docPwdPrompt = { ...ctx.docPwdPrompt!, value: 'retry' }
  await actions.submitOpenPassword()
  expect(ctx.docPwdPrompt).toBeNull()
  expect(ctx.commitOpenedFile).toHaveBeenCalledWith(file)
})

it('Docs protection actions retain unsupported passwords and recover from host exceptions', async () => {
  const { ctx, actions } = setup()
  vi.mocked(ctx.openDocxDecrypt).mockResolvedValueOnce({ ok: false, reason: 'unsupported' })
  await actions.submitOpenPassword()
  expect(ctx.docPwdPrompt).toMatchObject({
    value: 'secret',
    errorKey: 'appDocPwdUnsupported',
    busy: false,
  })
  vi.mocked(ctx.openDocxDecrypt).mockRejectedValueOnce(new Error('decrypt failed'))
  await expect(actions.submitOpenPassword()).rejects.toThrow('decrypt failed')
  expect(ctx.docPwdPrompt?.busy).toBe(false)
  await actions.submitOpenPassword()
  expect(ctx.commitOpenedFile).toHaveBeenCalledOnce()
})

it.each(['prompt', 'value'] as const)(
  'Docs protection actions ignore a changed open-password %s',
  async (change) => {
    const { ctx, actions } = setup()
    const decrypt = deferred<Awaited<ReturnType<typeof ctx.openDocxDecrypt>>>()
    vi.mocked(ctx.openDocxDecrypt).mockReturnValue(decrypt.promise)
    const pending = actions.submitOpenPassword()
    ctx.docPwdPrompt = {
      ...ctx.docPwdPrompt!,
      ...(change === 'prompt' ? { requestKey: {} } : { value: 'changed' }),
      busy: false,
    }
    decrypt.resolve({ ok: false, reason: 'wrong-password' })
    await pending
    expect(ctx.docPwdPrompt?.value).toBe(change === 'value' ? 'changed' : 'secret')
    expect(ctx.docPwdPrompt?.errorKey).toBe('')
  },
)

it('Docs protection actions cancel a boot open into a blank document and reject duplicate submissions', async () => {
  const { ctx, actions } = setup()
  ctx.doc = null
  const decrypt = deferred<Awaited<ReturnType<typeof ctx.openDocxDecrypt>>>()
  vi.mocked(ctx.openDocxDecrypt).mockReturnValue(decrypt.promise)
  const pending = actions.submitOpenPassword()
  await actions.submitOpenPassword()
  expect(ctx.openDocxDecrypt).toHaveBeenCalledOnce()
  actions.cancelOpenPassword()
  expect(ctx.resetFile).toHaveBeenCalledOnce()
  decrypt.reject(new Error('late failure'))
  await expect(pending).resolves.toBeUndefined()
})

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

it.each(['doc', 'editor', 'destroyed', 'tornDown', 'lifetime', 'dispose', 'invalidate'] as const)(
  'Docs protection actions ignore stale results after document replacement or teardown: %s',
  async (change) => {
    const { ctx, actions, mutations } = setup()
    const pendingHost = deferred<{ ok: boolean }>()
    vi.mocked(ctx.setDocPassword).mockReturnValue(pendingHost.promise)
    const pending = actions.apply({
      openPassword: 'new',
      protection: null,
      removePersonalInfo: true,
    })
    if (change === 'doc') ctx.doc = { ...ctx.doc! }
    if (change === 'editor') ctx.editor = { isDestroyed: false }
    if (change === 'destroyed') Object.assign(ctx.editor!, { isDestroyed: true })
    if (change === 'tornDown') ctx.tornDown = true
    if (change === 'lifetime') ctx.lifetime = {}
    if (change === 'dispose') actions.dispose()
    if (change === 'invalidate') actions.invalidate()
    pendingHost.resolve({ ok: true })
    await pending
    expect(ctx.dirtyRef.current).toBe(false)
    for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  },
)

it('Docs protection actions commit all requested settings only after host success', async () => {
  const { ctx, actions, mutations } = setup()
  const host = deferred<{ ok: boolean }>()
  vi.mocked(ctx.setDocPassword).mockReturnValue(host.promise)
  const pending = actions.apply({
    openPassword: null,
    writeProtection: null,
    protection: null,
    removePersonalInfo: true,
  })
  await actions.apply({ removePersonalInfo: false })
  for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  host.resolve({ ok: true })
  await pending
  expect(ctx.setDocPassword).toHaveBeenCalledWith('/original.docx', null)
  expect(ctx.setDocPassword).toHaveBeenCalledOnce()
  expect(ctx.doc?.encrypted).toBe(false)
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
  vi.mocked(ctx.setDocPassword).mockResolvedValueOnce({ ok: false })
  const result = { openPassword: 'new', protection: null, removePersonalInfo: true }
  await expect(actions.apply(result)).rejects.toMatchObject({
    message: ctx.passwordFailureMessage(),
    code: 'password-encryption-unavailable',
  })
  for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  expect(ctx.dirtyRef.current).toBe(false)
  await actions.apply(result)
  expect(ctx.setProtection).toHaveBeenCalledOnce()
  expect(ctx.doc?.encrypted).toBe(true)
})

it('Docs protection actions cancel application synchronously and ignore a late host exception', async () => {
  const { ctx, actions } = setup()
  const host = deferred<{ ok: boolean }>()
  vi.mocked(ctx.setDocPassword).mockReturnValue(host.promise)
  const pending = actions.apply({ openPassword: 'new', protection: null })
  vi.mocked(ctx.setShowProtectDialog).mockImplementation(() => {})
  actions.cancelProtect()
  host.reject(new Error('late host exception'))
  await expect(pending).resolves.toBeUndefined()
  expect(ctx.setProtection).not.toHaveBeenCalled()
})

it('Docs protection actions allow removing configured editing restrictions', async () => {
  const { ctx, actions } = setup()
  await actions.apply({ protection: null })
  expect(ctx.setProtection).toHaveBeenCalledWith(null)
  expect(ctx.setDocPassword).not.toHaveBeenCalled()
})

it.each(['readMode', 'noDoc', 'closed'] as const)(
  'Docs protection actions refuse application when %s',
  async (state) => {
    const { ctx, actions, mutations } = setup()
    if (state === 'readMode') ctx.readMode = true
    if (state === 'noDoc') ctx.doc = null
    if (state === 'closed') ctx.showProtectDialog = false
    await actions.apply({ openPassword: 'new', protection: null })
    expect(ctx.setDocPassword).not.toHaveBeenCalled()
    for (const mutation of Object.values(mutations)) expect(mutation).not.toHaveBeenCalled()
  },
)

it.each(['open', 'modify'] as const)(
  'Docs protection actions fence pending %s work when its document changes',
  async (kind) => {
    const { ctx, actions } = setup()
    const wait = deferred<boolean>()
    vi.mocked(ctx.openDocxDecrypt).mockImplementation(async () => {
      await wait.promise
      return { ok: true, result: file }
    })
    verify.mockReturnValue(wait.promise)
    const pending = kind === 'open' ? actions.submitOpenPassword() : actions.submitModifyPassword()
    ctx.doc = { ...ctx.doc! }
    wait.resolve(true)
    await pending
    expect(ctx.confirmDocumentReplace).not.toHaveBeenCalled()
    expect(ctx.commitOpenedFile).not.toHaveBeenCalled()
    expect(ctx.setModifyUnlocked).not.toHaveBeenCalled()
  },
)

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

it.each(['readMode', 'protection'] as const)(
  'Docs protection actions fence pending application when %s changes',
  async (change) => {
    const { ctx, actions } = setup()
    const host = deferred<{ ok: boolean }>()
    vi.mocked(ctx.setDocPassword).mockReturnValue(host.promise)
    const pending = actions.apply({ openPassword: 'new', protection: null })
    if (change === 'readMode') ctx.readMode = true
    else ctx.protection = { edit: 'comments', enforced: true }
    host.resolve({ ok: true })
    await pending
    expect(ctx.setProtection).not.toHaveBeenCalled()
    expect(ctx.setDoc).not.toHaveBeenCalled()
    expect(ctx.setShowProtectDialog).not.toHaveBeenCalled()
  },
)

it('Docs protection actions close an unchanged dialog without dirtying the document', async () => {
  const { ctx, actions } = setup()
  await actions.apply({})
  expect(ctx.setShowProtectDialog).toHaveBeenCalledWith(false)
  expect(ctx.setStatus).not.toHaveBeenCalled()
  expect(ctx.dirtyRef.current).toBe(false)
})
