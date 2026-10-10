// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: extract protection actions and fence asynchronous work to its owning document and prompt.
import {
  verifyProtectionPassword,
  type DocProtection,
  type WriteProtection,
} from '@gladoffice/docx-engine'
import type { DesktopApi, OpenFileResult } from '@gladoffice/docs-core/shared/ipc'
import type { TFunc } from '@gladoffice/docs-core/i18n/locale'
import {
  PASSWORD_ENCRYPTION_UNAVAILABLE,
  type ProtectDialogResult,
} from '../web-svelte/protection-props'
import type { DocState } from './doc-state'

export interface OpenPasswordPrompt {
  /** A new object for each opened prompt; retain it across value, busy and error updates. */
  requestKey: object
  path: string
  name: string
  value: string
  errorKey: '' | 'appDocPwdWrong' | 'appDocPwdUnsupported'
  busy: boolean
}
export interface ModifyPasswordPrompt {
  requestKey: object
  value: string
  errorKey: '' | 'appDocPwdWrong'
}

type StateUpdate<T> = T | ((previous: T) => T)
export interface ProtectionActionsContext {
  /** Stable for one parent lifetime; replaced when a different parent owns the context. */
  lifetime: object
  doc: DocState | null
  editor: { readonly isDestroyed: boolean } | null
  tornDown: boolean
  readMode: boolean
  docPwdPrompt: OpenPasswordPrompt | null
  modifyPwdPrompt: ModifyPasswordPrompt | null
  showProtectDialog: boolean
  writeProtection: WriteProtection | null
  protection: DocProtection | null
  removePersonalInfo: boolean
  dirtyRef: { current: boolean }
  openDocxDecrypt: DesktopApi['openDocxDecrypt']
  confirmDocumentReplace: DesktopApi['confirmDocumentReplace']
  setDocPassword: DesktopApi['setDocPassword']
  commitOpenedFile(result: OpenFileResult): Promise<void>
  resetFile(): Promise<void>
  passwordFailureMessage(): string
  t: TFunc
  setDoc(next: StateUpdate<DocState | null>): void
  setDocPwdPrompt(prompt: OpenPasswordPrompt | null): void
  setModifyPwdPrompt(prompt: ModifyPasswordPrompt | null): void
  setShowProtectDialog(open: boolean): void
  setWriteProtection(value: WriteProtection | null): void
  setWriteProtectionDirty(value: boolean): void
  setModifyUnlocked(value: boolean): void
  setProtection(value: DocProtection | null): void
  setProtectionDirty(value: boolean): void
  setRemovePersonalInfo(value: boolean): void
  setRemovePersonalInfoDirty(value: boolean): void
  setStatus(value: string): void
}

/** Call invalidate synchronously before replacing a document or opening a different prompt. */
export function createProtectionActions(getCurrentContext: () => ProtectionActionsContext) {
  let disposed = false
  let openRequest: object | null = null
  let modifyRequest: object | null = null
  let protectRequest: object | null = null
  const live = (ctx: ProtectionActionsContext) =>
    !disposed && !ctx.tornDown && !ctx.editor?.isDestroyed
  function capture(ctx: ProtectionActionsContext) {
    const { lifetime, doc, editor } = ctx
    return () => {
      const current = getCurrentContext()
      return (
        live(current) &&
        current.lifetime === lifetime &&
        current.doc === doc &&
        current.editor === editor
      )
    }
  }
  function invalidate() {
    openRequest = null
    modifyRequest = null
    protectRequest = null
  }
  async function submitOpenPassword() {
    const ctx = getCurrentContext()
    const prompt = ctx.docPwdPrompt
    if (!live(ctx) || !prompt || prompt.busy || !prompt.value || openRequest) return
    const request = (openRequest = {})
    const alive = capture(ctx)
    const current = () => {
      const next = getCurrentContext().docPwdPrompt
      return (
        openRequest === request &&
        alive() &&
        next?.requestKey === prompt.requestKey &&
        next.value === prompt.value &&
        next.path === prompt.path
      )
    }
    ctx.setDocPwdPrompt({ ...prompt, busy: true, errorKey: '' })
    try {
      const result = await ctx.openDocxDecrypt(prompt.path, prompt.value)
      if (!current()) return
      if (result.ok) {
        // The encrypted-file open deferred its replace guard until decryption succeeded.
        const confirmed = await getCurrentContext().confirmDocumentReplace()
        if (!current()) return
        const latest = getCurrentContext()
        if (!confirmed) {
          latest.setDocPwdPrompt({ ...latest.docPwdPrompt!, busy: false })
          return
        }
        latest.setDocPwdPrompt(null)
        await latest.commitOpenedFile(result.result)
      } else {
        getCurrentContext().setDocPwdPrompt({
          ...prompt,
          value: result.reason === 'wrong-password' ? '' : prompt.value,
          busy: false,
          errorKey: result.reason === 'wrong-password' ? 'appDocPwdWrong' : 'appDocPwdUnsupported',
        })
      }
    } catch (error) {
      if (current()) {
        const latest = getCurrentContext()
        latest.setDocPwdPrompt({ ...latest.docPwdPrompt!, busy: false })
        throw error
      }
    } finally {
      if (openRequest === request) openRequest = null
    }
  }
  function cancelOpenPassword() {
    openRequest = null
    const ctx = getCurrentContext()
    if (!live(ctx)) return
    ctx.setDocPwdPrompt(null)
    // A cancelled startup open lands on a blank document, instead of remaining on Opening.
    if (!ctx.doc) void ctx.resetFile()
  }
  async function submitModifyPassword() {
    const ctx = getCurrentContext()
    const prompt = ctx.modifyPwdPrompt
    const credentials = ctx.writeProtection
    if (!live(ctx) || !ctx.doc || ctx.readMode || !prompt?.value || !credentials || modifyRequest)
      return
    const request = (modifyRequest = {})
    const alive = capture(ctx)
    const current = () => {
      const latest = getCurrentContext()
      const next = latest.modifyPwdPrompt
      return (
        modifyRequest === request &&
        alive() &&
        !latest.readMode &&
        latest.writeProtection === credentials &&
        next?.requestKey === prompt.requestKey &&
        next.value === prompt.value
      )
    }
    try {
      const verified = await verifyProtectionPassword(prompt.value, credentials)
      if (!current()) return
      const latest = getCurrentContext()
      if (verified) {
        latest.setModifyUnlocked(true)
        latest.setModifyPwdPrompt(null)
      } else latest.setModifyPwdPrompt({ ...prompt, value: '', errorKey: 'appDocPwdWrong' })
    } catch (error) {
      if (current()) throw error
    } finally {
      if (modifyRequest === request) modifyRequest = null
    }
  }
  function cancelModifyPassword() {
    modifyRequest = null
    const ctx = getCurrentContext()
    if (live(ctx)) ctx.setModifyPwdPrompt(null)
  }
  async function apply(result: ProtectDialogResult) {
    const ctx = getCurrentContext()
    if (!live(ctx) || !ctx.doc || ctx.readMode || !ctx.showProtectDialog || protectRequest) return
    const request = (protectRequest = {})
    const alive = capture(ctx)
    const { doc, writeProtection, protection, removePersonalInfo } = ctx
    const current = () => {
      const latest = getCurrentContext()
      return (
        protectRequest === request &&
        alive() &&
        !latest.readMode &&
        latest.showProtectDialog &&
        latest.writeProtection === writeProtection &&
        latest.protection === protection &&
        latest.removePersonalInfo === removePersonalInfo
      )
    }
    try {
      if (result.openPassword !== undefined) {
        const response = await ctx.setDocPassword(doc.filePath, result.openPassword)
        if (!current()) return
        if (!response.ok)
          throw Object.assign(new Error(getCurrentContext().passwordFailureMessage()), {
            code: PASSWORD_ENCRYPTION_UNAVAILABLE,
          })
      }
      if (!current()) return
      const latest = getCurrentContext()
      let changed = false
      if (result.openPassword !== undefined) {
        latest.setDoc((previous) =>
          previous === doc ? { ...previous, encrypted: !!result.openPassword } : previous,
        )
        changed = true
      }
      if (result.writeProtection !== undefined) {
        latest.setWriteProtection(result.writeProtection)
        latest.setWriteProtectionDirty(true)
        // A password configured by the current user must not lock that user out.
        latest.setModifyUnlocked(true)
        changed = true
      }
      if (result.protection !== undefined) {
        latest.setProtection(result.protection)
        latest.setProtectionDirty(true)
        changed = true
      }
      if (result.removePersonalInfo !== undefined) {
        latest.setRemovePersonalInfo(result.removePersonalInfo)
        latest.setRemovePersonalInfoDirty(true)
        changed = true
      }
      if (changed) {
        latest.dirtyRef.current = true
        latest.setStatus(latest.t('appProtectUpdated'))
      }
      latest.setShowProtectDialog(false)
    } catch (error) {
      if (current()) throw error
    } finally {
      if (protectRequest === request) protectRequest = null
    }
  }
  function cancelProtect() {
    protectRequest = null
    const ctx = getCurrentContext()
    if (live(ctx)) ctx.setShowProtectDialog(false)
  }
  return {
    submitOpenPassword,
    cancelOpenPassword,
    submitModifyPassword,
    cancelModifyPassword,
    apply,
    cancelProtect,
    invalidate,
    dispose() {
      disposed = true
      invalidate()
    },
  }
}
