// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  verifyProtectionPassword,
  type DocProtection,
  type WriteProtection,
} from '@gladoffice/docx-engine'
import type { TFunc } from '@gladoffice/docs-core/i18n/locale'
import {
  PASSWORD_ENCRYPTION_UNAVAILABLE,
  type ProtectDialogResult,
} from '../web-svelte/protection-props'
import type { DocState } from './doc-state'

export interface ModifyPasswordPrompt {
  /** A new object for each opened prompt; retain it across value and error updates. */
  requestKey: object
  value: string
  errorKey: '' | 'appDocPwdWrong'
}

export interface ProtectionActionsContext {
  /** Stable for one parent lifetime; replaced when a different parent owns the context. */
  lifetime: object
  doc: DocState | null
  editor: { readonly isDestroyed: boolean } | null
  readMode: boolean
  modifyPwdPrompt: ModifyPasswordPrompt | null
  showProtectDialog: boolean
  writeProtection: WriteProtection | null
  dirtyRef: { current: boolean }
  passwordFailureMessage(): string
  t: TFunc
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
  let modifyRequest: object | null = null
  const live = (ctx: ProtectionActionsContext) => !disposed && !ctx.editor?.isDestroyed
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
    modifyRequest = null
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
    if (!live(ctx) || !ctx.doc || ctx.readMode || !ctx.showProtectDialog) return
    // The browser cannot write an encrypted DOCX: an open password is refused whole.
    if (result.openPassword !== undefined)
      throw Object.assign(new Error(ctx.passwordFailureMessage()), {
        code: PASSWORD_ENCRYPTION_UNAVAILABLE,
      })
    let changed = false
    if (result.writeProtection !== undefined) {
      ctx.setWriteProtection(result.writeProtection)
      ctx.setWriteProtectionDirty(true)
      // A password configured by the current user must not lock that user out.
      ctx.setModifyUnlocked(true)
      changed = true
    }
    if (result.protection !== undefined) {
      ctx.setProtection(result.protection)
      ctx.setProtectionDirty(true)
      changed = true
    }
    if (result.removePersonalInfo !== undefined) {
      ctx.setRemovePersonalInfo(result.removePersonalInfo)
      ctx.setRemovePersonalInfoDirty(true)
      changed = true
    }
    if (changed) {
      ctx.dirtyRef.current = true
      ctx.setStatus(ctx.t('appProtectUpdated'))
    }
    ctx.setShowProtectDialog(false)
  }
  function cancelProtect() {
    const ctx = getCurrentContext()
    if (live(ctx)) ctx.setShowProtectDialog(false)
  }
  return {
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
