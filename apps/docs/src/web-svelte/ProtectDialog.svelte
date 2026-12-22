<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type TFunc } from '@gladoffice/docs-core/i18n/locale'
  import { hashProtectionPassword, verifyProtectionPassword } from '@gladoffice/docx-engine'
  import {
    KEEP_PASSWORD as KEEP,
    MODE_LABEL_KEYS,
    PROTECTION_MODES,
    type ProtectionMode,
    type ProtectDialogResult,
    type ProtectDialogProps,
  } from './protection-props'
  import Dialog from './Dialog.svelte'
  import PasswordInput from './PasswordInput.svelte'
  import FieldError from './FieldError.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  let {
    writeProtection,
    protection,
    removePersonalInfo,
    onCancel,
    onApply,
    lang,
    canEdit = true,
    documentKey,
    returnFocus,
  }: ProtectDialogProps & { lang: Lang } = $props()
  const t: TFunc = (key, params) => translate(lang, key, params)
  const initial = untrack(() => ({
    writeProtection,
    protection,
    removePersonalInfo,
    documentKey,
  }))
  const securitySignature = () => JSON.stringify([writeProtection, protection, removePersonalInfo])
  const initialSignature = untrack(securitySignature)
  const stale = $derived(
    documentKey !== initial.documentKey || securitySignature() !== initialSignature,
  )
  const hadModifyPwd = !!initial.writeProtection?.hash
  const wasEnforced = !!initial.protection?.enforced
  const locked = wasEnforced && !!initial.protection?.hash
  let modifyPwd = $state(hadModifyPwd ? KEEP : '')
  let modifyPwd2 = $state(hadModifyPwd ? KEEP : '')
  let protectOn = $state(wasEnforced)
  let mode = $state<ProtectionMode>(
    PROTECTION_MODES.includes(initial.protection?.edit as ProtectionMode)
      ? (initial.protection!.edit as ProtectionMode)
      : 'trackedChanges',
  )
  let protectPwd = $state(locked ? KEEP : '')
  let unlockPwd = $state('')
  let removePersonal = $state(initial.removePersonalInfo)
  let errorKey = $state<'' | 'appEncMismatch' | 'appWrongPassword'>('')
  let failure = $state('')
  let busy = $state(false)
  let cancelled = $state(false)
  let disposed = false
  let epoch = 0
  const disabled = $derived(busy || !canEdit || stale || cancelled)
  const protectionChanged = $derived(
    protectOn !== wasEnforced ||
      (protectOn && (mode !== initial.protection?.edit || protectPwd !== (locked ? KEEP : ''))),
  )
  function clearError() {
    errorKey = ''
    failure = ''
  }
  function cancel() {
    if (cancelled) return
    cancelled = true
    epoch++
    onCancel()
  }
  $effect(() => {
    if (!canEdit || stale) epoch++
  })
  onDestroy(() => {
    disposed = true
    epoch++
  })
  async function submit() {
    if (disabled || disposed) return
    if (modifyPwd !== modifyPwd2) {
      errorKey = 'appEncMismatch'
      return
    }
    const request = ++epoch
    const current = () => !disposed && !cancelled && canEdit && !stale && epoch === request
    clearError()
    busy = true
    try {
      const result: ProtectDialogResult = {}
      if (modifyPwd !== (hadModifyPwd ? KEEP : '')) {
        const recommended = initial.writeProtection?.recommended ? { recommended: true } : {}
        result.writeProtection =
          modifyPwd === ''
            ? initial.writeProtection?.recommended
              ? { recommended: true }
              : null
            : { ...recommended, ...(await hashProtectionPassword(modifyPwd)) }
        if (!current()) return
      }
      if (protectionChanged) {
        if (locked) {
          const verified = await verifyProtectionPassword(unlockPwd, initial.protection!)
          if (!current()) return
          if (!verified) {
            errorKey = 'appWrongPassword'
            return
          }
        }
        if (!protectOn) result.protection = null
        else {
          const credentials =
            protectPwd === KEEP && initial.protection?.hash
              ? {
                  hash: initial.protection.hash,
                  salt: initial.protection.salt,
                  spinCount: initial.protection.spinCount,
                  algorithmSid: initial.protection.algorithmSid,
                }
              : protectPwd && protectPwd !== KEEP
                ? await hashProtectionPassword(protectPwd)
                : {}
          if (!current()) return
          result.protection = { edit: mode, enforced: true, ...credentials }
        }
      }
      if (removePersonal !== initial.removePersonalInfo) result.removePersonalInfo = removePersonal
      if (current()) await onApply(result)
    } catch (error) {
      if (current()) failure = error instanceof Error ? error.message : String(error)
    } finally {
      if (!disposed) busy = false
    }
  }
  function enter(event: KeyboardEvent) {
    if (event.key === 'Enter' && !isComposing(event)) {
      event.preventDefault()
      void submit()
    }
  }
</script>

<Dialog
  {lang}
  label={t('appProtectTitle')}
  class="protect-dialog gs-form"
  onClose={cancel}
  {returnFocus}
>
  <p class="modal-desc">{t('appProtectDesc')}</p>
  <h3 class="protect-section-title">{t('appProtectSecurity')}</h3>
  <div class="fld-row">
    <label class="fld"
      >{t('appProtectModifyPwd')} <span class="fld-opt">{t('appOptional')}</span>
      <PasswordInput
        value={modifyPwd}
        {lang}
        {disabled}
        maxLength={255}
        hideReveal={modifyPwd === KEEP}
        onChange={(value) => {
          if (!disabled) {
            modifyPwd = value
            clearError()
          }
        }}
        onKeyDown={enter}
      />
    </label>
    <label class="fld"
      >{t('appEncConfirmLabel')}
      <PasswordInput
        value={modifyPwd2}
        {lang}
        {disabled}
        maxLength={255}
        invalid={errorKey === 'appEncMismatch'}
        hideReveal={modifyPwd2 === KEEP}
        onChange={(value) => {
          if (!disabled) {
            modifyPwd2 = value
            clearError()
          }
        }}
        onKeyDown={enter}
      />
    </label>
  </div>
  {#if hadModifyPwd}<p class="fld-hint">{t('appProtectPwdKeepHint')}</p>{/if}
  <h3 class="protect-section-title">{t('appProtectSectionTitle')}</h3>
  <label class="protect-check"
    ><input
      type="checkbox"
      checked={protectOn}
      {disabled}
      onchange={(event) => {
        if (!disabled) {
          protectOn = event.currentTarget.checked
          clearError()
        }
      }}
    /><span class="ctl" aria-hidden="true"></span>{t('appProtectFor')}</label
  >
  <div class="protect-modes">
    {#each PROTECTION_MODES as option (option)}
      <label class="protect-check"
        ><input
          type="radio"
          name="protect-mode"
          disabled={disabled || !protectOn}
          checked={mode === option}
          onchange={() => {
            if (!disabled && protectOn) {
              mode = option
              clearError()
            }
          }}
        /><span class="ctl" aria-hidden="true"></span>{t(MODE_LABEL_KEYS[option])}</label
      >
    {/each}
  </div>
  {#if protectOn}
    <label class="fld"
      >{t('appProtectPwdOptional')} <span class="fld-opt">{t('appOptionalBlank')}</span>
      <PasswordInput
        value={protectPwd}
        {lang}
        {disabled}
        maxLength={255}
        hideReveal={protectPwd === KEEP}
        onChange={(value) => {
          if (!disabled) {
            protectPwd = value
            clearError()
          }
        }}
        onKeyDown={enter}
      />
    </label>
  {/if}
  {#if locked && protectionChanged}
    <label class="fld"
      >{t('appProtectUnlockPwd')}
      <PasswordInput
        value={unlockPwd}
        {lang}
        {disabled}
        invalid={errorKey === 'appWrongPassword'}
        onChange={(value) => {
          if (!disabled) {
            unlockPwd = value
            clearError()
          }
        }}
        onKeyDown={enter}
      />
    </label>
  {/if}
  <h3 class="protect-section-title">{t('appProtectPrivacy')}</h3>
  <label class="protect-check"
    ><input
      type="checkbox"
      checked={removePersonal}
      {disabled}
      onchange={(event) => {
        if (!disabled) {
          removePersonal = event.currentTarget.checked
          clearError()
        }
      }}
    /><span class="ctl" aria-hidden="true"></span>{t('appProtectRemovePersonal')}</label
  >
  {#if errorKey}<FieldError>{t(errorKey)}</FieldError>{/if}
  {#if failure}<FieldError>{t('appProtectFailed', { error: failure })}</FieldError>{/if}
  <div class="gladoffice-dialog-actions">
    <button onclick={cancel}>{t('appCancel')}</button><button
      class="gladoffice-dialog-primary"
      {disabled}
      onclick={() => void submit()}>{t('appOk')}</button
    >
  </div>
</Dialog>
