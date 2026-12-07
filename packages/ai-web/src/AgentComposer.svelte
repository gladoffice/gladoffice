<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The prompt form, split out of AgentPanel.svelte: the panel's stylesheet styles it. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type { AgentPanelAction, AgentPanelProps, AgentPanelSnapshot } from './agent-panel'
  import { stripBidiControls } from './agent-panel-markdown'
  import type { AgentPanelKey } from './agent-panel-strings'
  import type { AgentAttachmentStrings } from './agent-attachments-strings'

  let {
    composer = $bindable(),
    model,
    snapshot,
    t,
    id,
    selected,
    pictures,
    attachmentStrings,
    spellcheck,
    onChooseStyle,
    actions,
    busy,
    stopping,
    primaryDisabled,
    canSend,
    keydown,
  }: {
    composer: HTMLTextAreaElement | undefined
    model: AgentPanelProps['model']
    snapshot: AgentPanelSnapshot
    t: (key: AgentPanelKey, values?: Record<string, string>) => string
    id: string
    selected: AgentPanelSnapshot['queue'][number] | undefined
    pictures: boolean
    attachmentStrings: AgentAttachmentStrings
    spellcheck: boolean
    onChooseStyle: AgentPanelProps['onChooseStyle']
    actions: readonly AgentPanelAction[]
    busy: boolean
    stopping: boolean
    primaryDisabled: boolean
    canSend: boolean
    keydown: (event: KeyboardEvent) => void
  } = $props()
  let picker: HTMLInputElement | undefined = $state()
  function paste(event: ClipboardEvent) {
    const files = Array.from(event.clipboardData?.files ?? [])
    if (!files.length || !snapshot.canAttach) return
    event.preventDefault()
    void model.prepareAttachments(files)
  }
  function fileChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement
    void model.prepareAttachments(Array.from(input.files ?? []))
    input.value = ''
  }
</script>

<form
  onsubmit={(event) => {
    event.preventDefault()
    if (canSend) void model.send()
  }}
>
  {#if selected}
    <div class="scope" aria-label={t('selection')}>
      <span dir="auto">{selected.summary}</span>
      <button type="button" onclick={() => model.clearSelection()} aria-label={t('clearSelection')}
        >×</button
      >
    </div>
  {/if}
  {#if snapshot.attachments.length}
    <ul class="attachments" aria-label={t('attachments')}>
      {#each snapshot.attachments as attachment (attachment.id)}
        <li>
          <span dir="auto">{attachment.name || attachment.id}</span><button
            type="button"
            onclick={() => model.removeAttachment(attachment.id)}
            aria-label={t('removeAttachment', { name: attachment.name || attachment.id })}>×</button
          >
        </li>
      {/each}
    </ul>
    {#if !pictures && snapshot.attachments.some((attachment) => attachment.image)}
      <p class="muted" role="note">{t('picturesUnsupported')}</p>
    {/if}
  {/if}
  <label for={`${id}-prompt`}>{t('prompt')}</label>
  <textarea
    bind:this={composer}
    id={`${id}-prompt`}
    rows="3"
    dir="auto"
    {spellcheck}
    placeholder={t('placeholder')}
    value={snapshot.draft}
    oninput={(event) => model.setDraft(event.currentTarget.value)}
    onkeydown={keydown}
    onpaste={paste}
    aria-describedby={`${id}-hint`}></textarea>
  {#if snapshot.track}
    <label class="ocr-toggle">
      <input
        type="checkbox"
        checked={snapshot.track.track}
        disabled={snapshot.track.forced}
        onchange={(event) => model.setTrack(event.currentTarget.checked)}
      />
      <span>{t('trackRevisions')}</span>
    </label>
  {/if}
  {#if snapshot.review !== null}
    <label class="ocr-toggle">
      <input
        type="checkbox"
        checked={snapshot.review}
        onchange={(event) => model.setReview(event.currentTarget.checked)}
      />
      <span>{t('reviewToggle')}</span>
    </label>
  {/if}
  {#if snapshot.canAttach && snapshot.canOcr}
    <label class="ocr-toggle">
      <input
        type="checkbox"
        checked={snapshot.ocrEnabled}
        disabled={snapshot.preparingAttachments}
        onchange={(event) => model.setOcr(event.currentTarget.checked)}
      />
      <span>{attachmentStrings.ocrToggle}</span>
    </label>
  {/if}
  <div class="row composer-actions">
    {#if snapshot.canAttach}
      <input bind:this={picker} type="file" multiple hidden onchange={fileChange} />
      <button type="button" disabled={snapshot.preparingAttachments} onclick={() => picker?.click()}
        >{t('attach')}</button
      >
    {/if}
    <!-- the host's tool buttons (ai-panel-runtime-ui.md): trusted icons, never a send -->
    {#each actions as action (action.id)}<button
        type="button"
        class="composer-tool"
        title={action.title}
        aria-pressed={action.pressed}
        data-agent-action={action.id}
        onclick={() => action.run()}
        >{@html trustedHtml(action.icon)}<span>{action.label}</span></button
      >{/each}
    {#if onChooseStyle && snapshot.review !== null}
      <span class="style-choice">
        <button
          type="button"
          title={t('styleHint')}
          disabled={busy || snapshot.submitting}
          onclick={() => onChooseStyle()}
          ><bdi
            >{snapshot.style
              ? t('styleChosen', { name: stripBidiControls(snapshot.style.name) })
              : t('style')}</bdi
          ></button
        >{#if snapshot.style}<button
            type="button"
            class="style-clear"
            disabled={busy || snapshot.submitting}
            aria-label={t('clearStyle', { name: stripBidiControls(snapshot.style.name) })}
            title={t('clearStyle', { name: stripBidiControls(snapshot.style.name) })}
            onclick={() => model.setStyle(null)}>×</button
          >{/if}
      </span>
    {/if}
    {#if snapshot.hasLastRequest}<button
        type="button"
        disabled={busy || snapshot.submitting}
        onclick={() => model.restoreLastRequest()}>{t('restorePrompt')}</button
      >{/if}
    <!-- one button for Send and Stop, so focus stays on it when it changes -->
    <button
      class="primary"
      type={stopping ? 'button' : 'submit'}
      aria-disabled={primaryDisabled}
      onclick={(event) => {
        if (primaryDisabled) event.preventDefault()
        else if (stopping) {
          event.preventDefault()
          void model.stop()
        }
      }}>{t(stopping ? 'stop' : 'send')}</button
    >
  </div>
  <p class="muted" id={`${id}-hint`}>{t('keyboardHint')}</p>
</form>

<style>
  /* a host's tool button: its icon at text size; pressed while its mode is on */
  :global(.agent-panel .composer-tool) {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
  }
  :global(.agent-panel .composer-tool svg) {
    inline-size: 1em;
    block-size: 1em;
  }
  :global(.agent-panel .composer-tool[aria-pressed='true']) {
    border-color: var(--color-border-brand);
    background: var(--hover);
  }
</style>
