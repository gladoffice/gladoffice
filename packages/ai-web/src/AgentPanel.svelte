<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { format, htmlDir, normalizeLang, platformShortcuts } from '@gladoffice/i18n'
  import {
    agentPanelBusy,
    agentPanelErrorKey,
    agentReplySegments,
    CONFIRM_KEYS,
    type AgentPanelProps,
    type AgentPanelSnapshot,
  } from './agent-panel'
  import type { AgentPanelKey } from './agent-panel-strings'
  import type { AgentPanelQueueKey } from './agent-panel-queue-strings'
  import { agentAttachmentEnglish } from './agent-attachments-strings'

  let {
    model,
    strings,
    queueStrings,
    attachmentStrings = agentAttachmentEnglish,
    lang,
    theme,
    presets = [],
    focusRequest = 0,
    spellcheck = true,
    onClose,
    onNavigate,
  }: AgentPanelProps = $props()
  let snapshot = $state.raw<AgentPanelSnapshot>(untrack(() => model.snapshot))
  let panel: HTMLElement | undefined = $state()
  let composer: HTMLTextAreaElement | undefined = $state()
  let picker: HTMLInputElement | undefined = $state()
  let transcript: HTMLElement | undefined = $state()
  let followEnd = $state(true)
  let queueInput: HTMLInputElement | undefined = $state()
  let editingQueueId: string | null = $state(null)
  let queueDraft = $state('')
  let manualFold: boolean | null = $state(null)
  let copiedIndex: number | null = $state(null)
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  let alive = true
  let previousFocus: Element | null = null
  let seenFocusRequest = 0
  const id = $props.id()
  const busy = $derived(agentPanelBusy(snapshot.session.status))
  const available = $derived(
    snapshot.session.access.available &&
      !snapshot.disposed &&
      snapshot.session.status !== 'disposed',
  )
  const visible = $derived(
    available || snapshot.session.messages.length > 0 || snapshot.session.runs.length > 0 || busy,
  )
  const canSend = $derived(
    available &&
      !busy &&
      !snapshot.submitting &&
      !snapshot.undoPending &&
      !snapshot.preparingAttachments &&
      !snapshot.queuePending &&
      !!snapshot.draft.trim(),
  )
  const undoDisabled = $derived(
    busy ||
      snapshot.submitting ||
      snapshot.undoPending ||
      snapshot.queuePending ||
      snapshot.disposed ||
      snapshot.session.status === 'disposed',
  )
  const selected = $derived(snapshot.queue.find((item) => item.id === snapshot.activeId))
  const groups = $derived(snapshot.session.runs)
  const messages = $derived(snapshot.session.displayMessages ?? snapshot.session.messages)
  const lastMessage = $derived(messages.at(-1))
  const queueDisabled = $derived(
    busy || snapshot.submitting || snapshot.queuePending || snapshot.undoPending,
  )
  const queueFolded = $derived(manualFold ?? (snapshot.editQueue?.items.length ?? 0) >= 4)
  const queueCanSend = $derived(
    !queueDisabled &&
      !snapshot.preparingAttachments &&
      !!snapshot.editQueue?.items.some((item) => item.live),
  )
  const streaming = $derived(
    ['running', 'stopping'].includes(snapshot.session.status) &&
      snapshot.session.text &&
      !(lastMessage?.role === 'assistant' && lastMessage.text === snapshot.session.text),
  )
  const t = (key: AgentPanelKey, values?: Record<string, string>) =>
    format(platformShortcuts(strings[key], normalizeLang(lang)), values)

  // what a destructive call would do, in the panel's language
  const confirmText = $derived.by(() => {
    const request = snapshot.session.confirm
    if (!request) return ''
    const { kind, count, name } = request.notice
    return t(CONFIRM_KEYS[kind] ?? 'confirmTitle', {
      count: new Intl.NumberFormat(lang).format(count ?? 0),
      name: name ?? '',
    })
  })
  const tq = (key: AgentPanelQueueKey, values?: Record<string, string>) =>
    format(queueStrings[key], values)

  $effect(() => {
    editingQueueId = null
    manualFold = null
    followEnd = true
    return model.subscribe((next) => {
      snapshot = next
    })
  })
  $effect(() => {
    const request = focusRequest
    const allowed = available
    if (request === seenFocusRequest) return
    seenFocusRequest = request
    if (!request || !allowed) return
    const owner = model
    const previous = document.activeElement
    if (previous && !panel?.contains(previous)) previousFocus = previous
    void tick().then(() => {
      if (
        alive &&
        model === owner &&
        focusRequest === request &&
        document.activeElement === previous
      )
        composer?.focus({ preventScroll: true })
    })
  })
  $effect(() => {
    void messages.length
    void lang
    void snapshot.session.text
    const log = transcript
    if (!log || !followEnd) return
    void tick().then(() => {
      if (alive && transcript === log && followEnd) log.scrollTop = log.scrollHeight
    })
  })
  onMount(() => {
    previousFocus = document.activeElement
    return () => {
      alive = false
      const current = document.activeElement
      if (
        previousFocus instanceof HTMLElement &&
        previousFocus.isConnected &&
        (current === document.body || !!(current && panel?.contains(current)))
      )
        previousFocus.focus({ preventScroll: true })
    }
  })
  function close() {
    const restore = !!(document.activeElement && panel?.contains(document.activeElement))
    onClose?.()
    const current = document.activeElement
    if (
      restore &&
      previousFocus instanceof HTMLElement &&
      previousFocus.isConnected &&
      (current === document.body || !!(current && panel?.contains(current)))
    )
      previousFocus.focus({ preventScroll: true })
  }
  function keydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      event.stopPropagation()
      if (canSend) void model.send()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      if (snapshot.queuePreparing || ['preparing', 'running'].includes(snapshot.session.status))
        void model.stop()
      else if (!busy) close()
    }
  }
  function editQueue(id: string, instruction: string) {
    if (queueDisabled) return
    editingQueueId = id
    queueDraft = instruction
    const previous = document.activeElement
    const owner = model
    void tick().then(() => {
      if (alive && model === owner && editingQueueId === id && document.activeElement === previous)
        queueInput?.focus({ preventScroll: true })
    })
  }
  function finishQueueEdit(cancel: boolean) {
    const id = editingQueueId
    const text = queueDraft
    editingQueueId = null
    if (id && !cancel && !queueDisabled) void model.editQueueInstruction(id, text)
  }
  function queueKeydown(event: KeyboardEvent) {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      finishQueueEdit(event.key === 'Escape')
    }
  }
  function choose(id: string) {
    model.selectQueued(id)
    composer?.focus({ preventScroll: true })
  }
  function copyReply(text: string, index: number) {
    void navigator.clipboard?.writeText(text).catch(() => {})
    copiedIndex = index
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      if (alive && copiedIndex === index) copiedIndex = null
    }, 1200)
  }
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

{#if visible}
  <aside
    bind:this={panel}
    class="agent-panel"
    aria-label={t('title')}
    {lang}
    dir={htmlDir(lang)}
    data-theme={theme}
  >
    <header>
      <h2>{t('title')}</h2>
      {#if onClose}<button type="button" onclick={close} aria-label={t('close')}>×</button>{/if}
    </header>
    <div
      class="transcript"
      bind:this={transcript}
      onscroll={() => {
        if (transcript)
          followEnd = transcript.scrollHeight - transcript.clientHeight - transcript.scrollTop < 40
      }}
      role="log"
      aria-label={t('conversation')}
      aria-live="polite"
      aria-relevant="additions text"
    >
      {#if !snapshot.session.messages.length && !snapshot.session.text}<p class="muted">
          {t('empty')}
        </p>{/if}
      {#each messages as message, index (index)}
        {#if (message.role === 'user' || message.role === 'assistant') && message.text}
          <article class:from-user={message.role === 'user'}>
            <h3>{t(message.role === 'user' ? 'you' : 'assistant')}</h3>
            {#if message.role === 'assistant'}
              <p class="message" dir="auto">
                {#each agentReplySegments(message.text) as segment, part (part)}{#if 'href' in segment && onNavigate}<button
                      type="button"
                      class="citation"
                      onclick={() => onNavigate(segment.href)}>{segment.label}</button
                    >{:else if 'href' in segment}{segment.label}{:else}{segment.text}{/if}{/each}
              </p>
              <button
                type="button"
                class="copy"
                aria-live="polite"
                onclick={() => copyReply(message.text, index)}
                >{t(copiedIndex === index ? 'copied' : 'copyReply')}</button
              >
            {:else}
              <p class="message" dir="auto">{message.text}</p>
            {/if}
          </article>
        {/if}
      {/each}
      {#if streaming}
        <article data-streaming="true">
          <h3>{t('assistant')}</h3>
          <p class="message" dir="auto">{snapshot.session.text}</p>
        </article>
      {/if}
      {#if snapshot.session.incomplete && available && !busy}
        <div class="row incomplete">
          <p class="muted">
            {t(snapshot.session.outputLimit ? 'outputLimit' : 'incomplete')}
          </p>
          <button
            type="button"
            disabled={snapshot.submitting || snapshot.queuePending || snapshot.undoPending}
            onclick={() => model.continueRun(t('continue'))}>{t('continue')}</button
          >
        </div>
      {/if}
    </div>
    {#if snapshot.session.tools.length}
      <section class="activity" aria-label={t('tools')}>
        {#each snapshot.session.tools as tool, index (index)}
          {#if tool.execution}
            <details>
              <summary
                >{tool.execution.summary || tool.call.name}{#if tool.execution.isError}
                  · {t('toolFailed')}{/if}</summary
              >
              <pre dir="auto">{tool.execution.output}</pre>
              {#if tool.execution.display?.kind === 'text'}<p class="message" dir="auto">
                  {tool.execution.display.text}
                </p>{/if}
            </details>
          {:else}
            <!-- a long tool reports how far it has come: it is still working -->
            <p role="status">
              {tool.progress?.total
                ? t('toolProgress', {
                    name: tool.call.name,
                    done: String(Math.min(tool.progress.done ?? 0, tool.progress.total)),
                    total: String(tool.progress.total),
                  })
                : t('toolRunning', { name: tool.call.name })}
            </p>
          {/if}
        {/each}
      </section>
    {/if}
    {#if groups.length}
      <section class="changes" aria-label={t('changes')}>
        {#each groups as group (group.runId)}
          <div class="run" data-run-id={group.runId}>
            <div class="row">
              <strong
                >{t('changeCount', {
                  count: new Intl.NumberFormat(lang).format(group.changes.length),
                })}</strong
              >
              {#if group.undone}
                <span class="muted">{t('undone')}</span>
              {:else}
                <button
                  type="button"
                  disabled={undoDisabled}
                  onclick={() => model.undo(group.runId)}>{t('undoRun')}</button
                >
              {/if}
            </div>
            {#each group.changes as change, index (index)}
              <div class="receipt" data-change-index={index}>
                <p dir="auto">{change}</p>
              </div>
            {/each}
          </div>
        {/each}
      </section>
    {/if}
    {#if snapshot.fileHint}
      <p class="muted file-hint" role="note">{t('fileHint')}</p>
    {/if}
    {#if snapshot.session.confirm}
      <section class="confirm" aria-label={t('confirmTitle')}>
        <p aria-live="assertive">
          <strong>{t('confirmTitle')}</strong>
          <span dir="auto">{confirmText}</span>
        </p>
        <div class="row">
          <button type="button" class="primary" onclick={() => model.answerConfirm(true)}
            >{t('confirmAllow')}</button
          >
          <button type="button" onclick={() => model.answerConfirm(false)}
            >{t('confirmDeny')}</button
          >
        </div>
      </section>
    {/if}
    <div class="status" role="status" aria-live="polite">
      {#if snapshot.queueCanceled}{t('stopping')}
      {:else if snapshot.undoPending}{t('undoPending')}
      {:else if snapshot.session.status !== 'idle'}{t(snapshot.session.status)}
      {:else if snapshot.queuePending}{t('preparing')}
      {:else if snapshot.queueError}{tq('unavailable')}
      {:else if snapshot.preparingAttachments}{t('attaching')}
      {:else if snapshot.notice === 'attachmentFailed' && snapshot.attachmentError}{attachmentStrings[
          snapshot.attachmentError
        ]}
      {:else if snapshot.notice}{t(snapshot.notice)}
      {:else if snapshot.session.error}{t(agentPanelErrorKey(snapshot.session.errorKind))}{/if}
    </div>
    {#if available}
      {#if snapshot.editQueue?.items.length}
        <section class="edit-queue" aria-label={tq('title')}>
          <div class="row">
            <h3>{tq('title')}</h3>
            <span
              >{tq('count', {
                count: new Intl.NumberFormat(lang).format(snapshot.editQueue.items.length),
                max: new Intl.NumberFormat(lang).format(snapshot.editQueue.maxItems),
              })}</span
            >
            <button
              type="button"
              aria-label={tq('fold')}
              aria-expanded={!queueFolded}
              onclick={() => {
                manualFold = !queueFolded
              }}>⌄</button
            >
          </div>
          {#if !queueFolded}
            <ol class="edit-queue-list">
              {#each snapshot.editQueue.items as item (item.id)}
                <li>
                  <p dir="auto">{item.summary}</p>
                  {#if !item.live}<p class="muted">{tq('orphan')}</p>{/if}
                  {#if editingQueueId === item.id}
                    <label for={`${id}-queue-instruction`}>{tq('instruction')}</label>
                    <input
                      bind:this={queueInput}
                      id={`${id}-queue-instruction`}
                      class="queue-instruction"
                      value={queueDraft}
                      maxlength={snapshot.editQueue.maxInstructionLength}
                      disabled={queueDisabled}
                      oninput={(event) => {
                        queueDraft = event.currentTarget.value
                      }}
                      onblur={() => finishQueueEdit(false)}
                      onkeydown={queueKeydown}
                    />
                  {:else}<p class="message" dir="auto">{item.instruction}</p>{/if}
                  <div class="row">
                    <button
                      type="button"
                      disabled={queueDisabled || !item.live}
                      onclick={() => model.locateEditQueue(item.id)}>{tq('locate')}</button
                    >
                    <button
                      type="button"
                      disabled={queueDisabled}
                      onclick={() => editQueue(item.id, item.instruction)}>{tq('edit')}</button
                    >
                    <button
                      type="button"
                      disabled={queueDisabled}
                      onclick={() => model.removeEditQueue(item.id)}>{tq('discard')}</button
                    >
                  </div>
                </li>
              {/each}
            </ol>
          {/if}
          <div class="row">
            <button
              type="button"
              disabled={queueDisabled || !snapshot.canClearQueue}
              onclick={() => model.clearEditQueue()}>{tq('clear')}</button
            >
            <button type="button" disabled={!queueCanSend} onclick={() => model.sendEditQueue()}
              >{tq('send')}</button
            >
          </div>
        </section>
      {/if}
      {#if snapshot.queue.length}
        <section class="queue" aria-label={t('queue')}>
          {#each snapshot.queue as item (item.id)}
            <div class="row">
              <button
                class="queue-item"
                type="button"
                disabled={busy || snapshot.submitting}
                aria-pressed={item.id === snapshot.activeId}
                aria-label={t('useSelection', { name: item.summary })}
                onclick={() => choose(item.id)}>{item.summary}</button
              >
              <button
                type="button"
                disabled={busy || snapshot.submitting}
                aria-label={t('removeSelection', { name: item.summary })}
                onclick={() => model.removeQueued(item.id)}>×</button
              >
            </div>
          {/each}
        </section>
      {/if}
      {#if presets.length}
        <div class="presets" role="group" aria-label={t('presets')}>
          {#each presets as preset (preset.id)}<button
              type="button"
              onclick={() => model.applyPreset(preset)}>{preset.label}</button
            >{/each}
        </div>
      {/if}
      <form
        onsubmit={(event) => {
          event.preventDefault()
          if (canSend) void model.send()
        }}
      >
        {#if selected}
          <div class="scope" aria-label={t('selection')}>
            <span dir="auto">{selected.summary}</span>
            <button
              type="button"
              onclick={() => model.clearSelection()}
              aria-label={t('clearSelection')}>×</button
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
                  aria-label={t('removeAttachment', { name: attachment.name || attachment.id })}
                  >×</button
                >
              </li>
            {/each}
          </ul>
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
            <button
              type="button"
              disabled={snapshot.preparingAttachments}
              onclick={() => picker?.click()}>{t('attach')}</button
            >
          {/if}
          {#if snapshot.hasLastRequest}<button
              type="button"
              disabled={busy || snapshot.submitting}
              onclick={() => model.restoreLastRequest()}>{t('restorePrompt')}</button
            >{/if}
          {#if snapshot.queuePreparing || busy}
            <button
              class="primary"
              type="button"
              disabled={snapshot.queueCanceled || snapshot.session.status === 'stopping'}
              onclick={() => model.stop()}>{t('stop')}</button
            >
          {:else}
            <button class="primary" type="submit" disabled={!canSend}>{t('send')}</button>
          {/if}
        </div>
        <p class="muted" id={`${id}-hint`}>{t('keyboardHint')}</p>
      </form>
      <p class="muted no-save">{t('noSaveNote')}</p>
    {:else if snapshot.session.status !== 'disposed'}
      <p class="muted">{t('providerUnavailable')}</p>
    {/if}
  </aside>
{/if}

<style>
  .agent-panel {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    inline-size: 100%;
    max-inline-size: 100%;
    min-inline-size: 0;
    block-size: 100%;
    overflow: auto;
    padding: var(--space-4);
    color: var(--text-primary);
    background: var(--surface);
    font: var(--text-md)/1.45 var(--font-ui);
  }
  .agent-panel :global(*) {
    box-sizing: border-box;
    min-inline-size: 0;
  }
  header,
  .row,
  .scope,
  .receipt,
  .attachments li {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  header,
  .row,
  .scope,
  .receipt {
    justify-content: space-between;
  }
  .row,
  .receipt,
  .presets {
    flex-wrap: wrap;
  }
  h2,
  h3,
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  h2 {
    font-size: var(--text-lg);
  }
  h3 {
    font-size: inherit;
    margin-block-end: var(--space-1);
  }
  button,
  textarea,
  .queue-instruction {
    font: inherit;
    color: inherit;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  button {
    min-block-size: var(--control-height);
    max-inline-size: 100%;
    padding: var(--space-1) var(--space-3);
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  button:hover:enabled {
    background: var(--hover);
  }
  button:disabled {
    opacity: 0.55;
    cursor: default;
  }
  button:focus-visible,
  textarea:focus-visible,
  .queue-instruction:focus-visible,
  summary:focus-visible {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
  .primary {
    color: var(--color-ai-action-text);
    background: var(--color-ai-action);
    margin-inline-start: auto;
  }
  .primary:hover:enabled {
    background: var(--color-ai-action-hover);
  }
  .transcript {
    flex: 1 0 6rem;
    overflow: auto;
    min-block-size: 6rem;
  }
  article {
    margin-block-end: var(--space-4);
    padding: var(--space-3);
    border-radius: var(--radius-md);
  }
  .citation {
    min-block-size: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-border-brand);
    text-decoration: underline;
  }
  .citation:hover:enabled {
    background: transparent;
  }
  .copy {
    margin-block-start: var(--space-2);
    min-block-size: 0;
    padding: 0 var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  .from-user,
  .scope,
  .attachments li {
    background: var(--surface-subtle);
  }
  .message,
  pre {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  pre {
    max-block-size: 10rem;
    overflow: auto;
    font-size: var(--text-sm);
  }
  .muted {
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .activity,
  .changes,
  .queue,
  .edit-queue {
    display: grid;
    gap: var(--space-2);
    max-block-size: 13rem;
    overflow: auto;
  }
  .run {
    border-block-start: 1px solid var(--border);
    padding-block: var(--space-2);
  }
  .receipt {
    padding-block: var(--space-2);
  }
  .receipt p {
    flex: 1 1 8rem;
  }
  .status:empty {
    display: none;
  }
  .confirm {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-md);
    background: var(--danger-bg);
  }
  .confirm .row {
    justify-content: flex-start;
  }
  .presets {
    display: flex;
    gap: var(--space-2);
  }
  .queue-item {
    flex: 1 1 8rem;
    text-align: start;
  }
  .queue-item[aria-pressed='true'] {
    border-color: var(--color-border-brand);
  }
  form {
    display: grid;
    gap: var(--space-2);
  }
  textarea {
    inline-size: 100%;
    min-block-size: 5rem;
    max-block-size: 12rem;
    resize: vertical;
    padding: var(--space-3);
  }
  .scope {
    padding: var(--space-2);
    border-radius: var(--radius-md);
  }
  .scope span {
    overflow-wrap: anywhere;
  }
  .attachments {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }
  .attachments li {
    justify-content: space-between;
    padding-inline-start: var(--space-2);
  }
  .attachments span {
    overflow-wrap: anywhere;
  }
  .ocr-toggle {
    display: flex;
    align-items: flex-start;
    gap: var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  .ocr-toggle input {
    margin-block-start: 0.2em;
    accent-color: var(--color-border-brand);
  }
  .composer-actions {
    justify-content: flex-start;
  }
  summary {
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .edit-queue-list {
    margin: 0;
    padding-inline-start: var(--space-5);
  }
  .edit-queue-list li {
    display: grid;
    gap: var(--space-2);
    margin-block-end: var(--space-3);
  }
  .queue-instruction {
    inline-size: 100%;
    padding: var(--space-2);
  }
  .no-save {
    padding-block-end: var(--space-1);
  }
  @media (max-width: 360px) {
    .agent-panel {
      padding: var(--space-3);
    }
    .composer-actions button {
      flex-grow: 1;
    }
  }
</style>
