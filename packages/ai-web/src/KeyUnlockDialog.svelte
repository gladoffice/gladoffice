<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { modal } from '@gladoffice/ui/modal'
  import type { AiPanelStrings } from './locales/en'

  /**
   * Asks for the passphrase of the sealed key (docs/spec/ai.md, Encrypt the API key with a
   * passphrase). `check` derives the key and tries it; a wrong passphrase keeps the dialog open.
   */
  let {
    strings,
    check,
    done,
  }: {
    strings: AiPanelStrings
    check: (passphrase: string) => Promise<boolean>
    done: (unlocked: boolean) => void
  } = $props()
  const id = $props.id()
  let passphrase = $state('')
  let wrong = $state(false)
  let busy = $state(false)
  let finished = false
  const finish = (unlocked: boolean) => {
    if (finished) return
    finished = true
    passphrase = ''
    done(unlocked)
  }
  const submit = async (event: SubmitEvent) => {
    event.preventDefault()
    if (busy || !passphrase) return
    busy = true
    wrong = false
    const unlocked = await check(passphrase).catch(() => false)
    busy = false
    if (finished) return
    if (unlocked) return finish(true)
    wrong = true
    passphrase = ''
  }
</script>

<dialog
  class="key-unlock gladoffice-dialog"
  aria-labelledby="{id}-title"
  use:modal={{ onClose: () => finish(false) }}
>
  <form class="gladoffice-form" onsubmit={submit}>
    <div class="gladoffice-dialog-header">
      <h2 class="gladoffice-dialog-title" id="{id}-title">{strings.unlockTitle}</h2>
    </div>
    <p class="key-unlock-text">{strings.unlockText}</p>
    <label class="key-unlock-label" for="{id}-passphrase">{strings.passphrase}</label>
    <input
      id="{id}-passphrase"
      class="key-unlock-passphrase"
      type="password"
      autocomplete="current-password"
      spellcheck="false"
      dir="auto"
      data-autofocus
      aria-invalid={wrong}
      aria-describedby="{id}-status"
      bind:value={passphrase}
    />
    <p id="{id}-status" class="key-unlock-status" role="status">
      {wrong ? strings.unlockWrong : ''}
    </p>
    <div class="gladoffice-dialog-actions">
      <button type="button" class="key-unlock-cancel" onclick={() => finish(false)}
        >{strings.unlockCancel}</button
      >
      <button type="submit" class="key-unlock-submit gladoffice-dialog-primary" disabled={busy}
        >{strings.unlockButton}</button
      >
    </div>
  </form>
</dialog>

<style>
  .key-unlock {
    width: 420px;
  }
  .key-unlock-text {
    margin: 0 0 12px;
  }
  .key-unlock-label {
    display: block;
    margin: 0 0 4px;
    font-weight: 500;
  }
  .key-unlock-passphrase {
    width: 100%;
  }
  .key-unlock-status {
    min-height: 1lh;
    margin: 8px 0 0;
    color: var(--text-secondary);
  }
</style>
