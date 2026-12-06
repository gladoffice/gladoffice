<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { format, htmlDir, normalizeLang, platformShortcuts } from '@gladoffice/i18n'
  import {
    agentFinalSummary,
    agentPanelBusy,
    agentPanelErrorKey,
    CONFIRM_KEYS,
    CONFIRM_NAMED_KEYS,
    CONFIRM_UNIT_KEYS,
    foldedSummary,
    lastFailedNote,
    type AgentPanelProps,
    type AgentPanelSnapshot,
  } from './agent-panel'
  import { stripBidiControls } from './agent-panel-markdown'
  import AgentActivity from './AgentActivity.svelte'
  import AgentComposer from './AgentComposer.svelte'
  import AgentMarkdown from './AgentMarkdown.svelte'
  import CopyPromptDialog from './CopyPromptDialog.svelte'
  import type { AgentPanelKey } from './agent-panel-strings'
  import type { AgentPanelQueueKey } from './agent-panel-queue-strings'
  import { agentAttachmentEnglish } from './agent-attachments-strings'
  import {
    acpProblemText,
    providerProblemText,
    type AcpProblem,
    type ProviderProblem,
  } from './provider-problems'
  import type { AcpProblemNote } from './agent-session-types'
  import { isDesktopAi } from './settings'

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
    pictures = true,
    heading = true,
    onClose,
    onNavigate,
    onChooseStyle,
    actions = [],
  }: AgentPanelProps = $props()
  let snapshot = $state.raw<AgentPanelSnapshot>(untrack(() => model.snapshot))
  /** A copied prompt shows once: not again when the panel mounts later (ai-copy-prompt.md). */
  const shownPrompt = untrack(() => model.snapshot.session.prompt?.id ?? 0)
  let panel: HTMLElement | undefined = $state()
  let composer: HTMLTextAreaElement | undefined = $state()
  let transcript: HTMLElement | undefined = $state()
  let followEnd = $state(true)
  let queueInput: HTMLInputElement | undefined = $state()
  let editingQueueId: string | null = $state(null)
  let queueDraft = $state('')
  let manualFold: boolean | null = $state(null)
  let copiedIndex: number | null = $state(null)
  /** Long prompts the user unfolded, by transcript index. */
  let unfolded = $state.raw<ReadonlySet<number>>(new Set())
  let confirmBox: HTMLElement | undefined = $state()
  let copiedTimer: ReturnType<typeof setTimeout> | undefined
  let alive = true
  let previousFocus: Element | null = null
  // a request from before this panel mounted (the dock remounts it on a conversation change)
  // is no explicit open: only a later one takes the focus
  let seenFocusRequest = untrack(() => focusRequest)
  const id = $props.id()
  const busy = $derived(agentPanelBusy(snapshot.session.status))
  const available = $derived(
    snapshot.session.access.available &&
      !snapshot.disposed &&
      snapshot.session.status !== 'disposed',
  )
  const visible = $derived(
    available ||
      snapshot.session.messages.length > 0 ||
      !!snapshot.session.displayMessages?.length ||
      snapshot.session.runs.length > 0 ||
      busy,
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
  const stopping = $derived(snapshot.queuePreparing || busy)
  const primaryDisabled = $derived(
    stopping ? snapshot.queueCanceled || snapshot.session.status === 'stopping' : !canSend,
  )
  const selected = $derived(snapshot.queue.find((item) => item.id === snapshot.activeId))
  // the selected item shows once, as the scope chip; the queue lists the others
  const waiting = $derived(snapshot.queue.filter((item) => item.id !== snapshot.activeId))
  const messages = $derived(snapshot.session.displayMessages ?? [])
  // suggestion chips: in the empty conversation, else above the composer (ai-panel-runtime-ui.md)
  const empty = $derived(!messages.length && !snapshot.session.text)
  const number = (value: number) => new Intl.NumberFormat(lang).format(value)
  const lastFailed = $derived(lastFailedNote(messages))
  const summaryText = $derived(foldedSummary(snapshot.session.messages))
  // provider problems in the panel's language (the settings dictionary, loaded on demand)
  // (a local agent's under `acp:<problem>`, docs/spec/ai-acp.md)
  let problemTexts = $state.raw<Record<string, string>>({})
  let problemLang = ''
  $effect(() => {
    const wanted = new Set<ProviderProblem | `acp:${AcpProblem}`>()
    for (const entry of messages) {
      if (entry.role === 'note' && entry.problem) wanted.add(entry.problem)
      if (entry.role === 'note' && entry.acp) wanted.add(`acp:${entry.acp.problem}`)
    }
    if (snapshot.session.problem) wanted.add(snapshot.session.problem)
    if (snapshot.session.acp) wanted.add(`acp:${snapshot.session.acp.problem}`)
    const current = lang
    if (current !== problemLang) {
      problemLang = current
      problemTexts = {}
    }
    for (const problem of wanted) {
      if (untrack(() => problemTexts[problem])) continue
      void (
        problem.startsWith('acp:')
          ? acpProblemText(problem.slice(4) as AcpProblem, current, isDesktopAi())
          : providerProblemText(problem as ProviderProblem, current, isDesktopAi())
      ).then(
        (text) => {
          if (alive && problemLang === current) problemTexts = { ...problemTexts, [problem]: text }
        },
        () => {},
      )
    }
  })
  /** A failure in words: the provider's or local agent's problem when known, else the coarse kind. */
  const failureText = (
    problem: ProviderProblem | null | undefined,
    kind: Parameters<typeof agentPanelErrorKey>[0],
    acp?: AcpProblemNote | null,
  ) =>
    (acp && problemTexts[`acp:${acp.problem}`]) ||
    (problem && problemTexts[problem]) ||
    t(agentPanelErrorKey(kind))
  // long prompts fold after this many lines
  const FOLD_LINES = 20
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
    ['running', 'stopping'].includes(snapshot.session.status) && !!snapshot.session.text,
  )
  const t = (key: AgentPanelKey, values?: Record<string, string>) =>
    format(platformShortcuts(strings[key], normalizeLang(lang)), values)

  // what a destructive call would do, in the panel's language
  const confirmText = $derived.by(() => {
    const request = snapshot.session.confirm
    if (!request) return ''
    if (!request.notice) return t('confirmUnchecked')
    const { kind, count, name, unit } = request.notice
    const key =
      (name && CONFIRM_NAMED_KEYS[kind]) ||
      (kind === 'delete-content' && unit && CONFIRM_UNIT_KEYS[unit]) ||
      CONFIRM_KEYS[kind] ||
      'confirmTitle'
    return t(key, {
      count: number(count ?? 0),
      name: stripBidiControls(name ?? ''),
    })
  })
  // the prompt takes focus from the panel (never from the editor), so it is not missed
  let askedId = ''
  $effect(() => {
    const id = snapshot.session.confirm?.id ?? ''
    if (id === askedId) return
    askedId = id
    if (!id) return
    const active = document.activeElement
    if (active && active !== document.body && !panel?.contains(active)) return
    void tick().then(() => confirmBox?.focus({ preventScroll: false }))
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
  function panelKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape' || event.defaultPrevented) return
    if (snapshot.queuePreparing || ['preparing', 'running'].includes(snapshot.session.status)) {
      event.preventDefault()
      void model.stop()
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
  function unfold(index: number) {
    const next = new Set(unfolded)
    if (next.has(index)) next.delete(index)
    else next.add(index)
    unfolded = next
  }
  function copyReply(text: string, index: number) {
    void navigator.clipboard?.writeText(text).catch(() => {})
    copiedIndex = index
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => {
      if (alive && copiedIndex === index) copiedIndex = null
    }, 1200)
  }
</script>

{#snippet chips()}{#if presets.length}<div class="presets" role="group" aria-label={t('presets')}>
      {#each presets as preset (preset.id)}<button
          type="button"
          onclick={() => model.applyPreset(preset)}>{preset.label}</button
        >{/each}
    </div>{/if}{/snippet}
{#if visible}
  <!-- Escape stops a run wherever the focus is in the panel (the Stop button too) -->
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <aside
    bind:this={panel}
    onkeydown={panelKeydown}
    class="agent-panel"
    aria-label={t('title')}
    {lang}
    dir={htmlDir(lang)}
    data-theme={theme}
  >
    {#if heading}
      <header>
        <h2>{t('title')}</h2>
        {#if onClose}<button type="button" onclick={close} aria-label={t('close')}>×</button>{/if}
      </header>
    {/if}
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
      aria-relevant="additions"
    >
      {#if empty}<p class="muted">{t('empty')}</p>
        {#if available}{@render chips()}{/if}{/if}
      {#each messages as message, index (index)}
        {#if message.role === 'note'}
          {#if message.note === 'summarized'}
            <details class="note">
              <summary>{t('summarized')}</summary>
              {#if summaryText}<p class="message" dir="auto">{summaryText}</p>{/if}
            </details>
          {:else if message.note === 'stopped'}
            <p class="note stopped" data-note="stopped">{t('stoppedNote')}</p>
          {:else if message.note === 'failed'}
            <div class="note failed row" data-note="failed">
              <p>
                {t('failedNote')}
                {failureText(message.problem, message.errorKind, message.acp)}
                {#if message.acp?.command}<code dir="ltr">{message.acp.command}</code>{/if}
              </p>
              {#if index === lastFailed && snapshot.hasLastRequest && available}
                <button
                  type="button"
                  disabled={busy || snapshot.submitting || snapshot.undoPending}
                  onclick={() => model.retry()}>{t('retry')}</button
                >
              {/if}
            </div>
          {:else}
            <article data-note="final">
              <h3>{t('assistant')}</h3>
              <p class="message" dir="auto">
                {agentFinalSummary(message.changes ?? [], t, number)}
              </p>
            </article>
          {/if}
        {:else if message.text}
          <article class:from-user={message.role === 'user'}>
            <h3>{t(message.role === 'user' ? 'you' : 'assistant')}</h3>
            {#if message.role === 'assistant'}
              <div class="message answer" dir="auto">
                <AgentMarkdown text={message.text} {onNavigate} />
              </div>
              <button
                type="button"
                class="copy"
                aria-live="polite"
                onclick={() => copyReply(message.text, index)}
                >{t(copiedIndex === index ? 'copied' : 'copyReply')}</button
              >
            {:else}
              {@const lines = message.text.split('\n')}
              {@const folded = lines.length > FOLD_LINES && !unfolded.has(index)}
              <p class="message" dir="auto">
                {folded ? `${lines.slice(0, FOLD_LINES).join('\n')}\n…` : message.text}
              </p>
              {#if lines.length > FOLD_LINES}
                <button
                  type="button"
                  class="copy"
                  aria-expanded={!folded}
                  onclick={() => unfold(index)}>{t(folded ? 'showMore' : 'showLess')}</button
                >
              {/if}
            {/if}
          </article>
        {/if}
      {/each}
      {#if streaming}
        <!-- busy while it streams: the finished answer is announced once, as a new entry -->
        <article data-streaming="true" aria-busy="true">
          <h3>{t('assistant')}</h3>
          <div class="message answer" dir="auto">
            <AgentMarkdown text={snapshot.session.text} {onNavigate} />
          </div>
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
    <AgentActivity {model} {snapshot} {t} {number} {busy} />
    {#if snapshot.fileHint}
      <p class="muted file-hint" role="note">{t('fileHint')}</p>
    {/if}
    {#if snapshot.attachments.length}
      <p class="muted file-hint" role="note">{t('attachmentHint')}</p>
    {/if}
    {#if snapshot.session.prompt && snapshot.session.prompt.id > shownPrompt}
      {#key snapshot.session.prompt.id}<CopyPromptDialog
          prompt={snapshot.session.prompt}
          {strings}
        />{/key}
    {/if}
    {#if snapshot.session.confirm}
      <section class="confirm" aria-label={t('confirmTitle')} tabindex="-1" bind:this={confirmBox}>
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
      {:else if snapshot.session.status === 'running' && snapshot.session.phase}{t(
          snapshot.session.phase === 'thinking' ? 'phaseThinking' : 'phaseWritingStep',
        )}
      {:else if snapshot.session.status !== 'idle'}{t(snapshot.session.status)}
      {:else if snapshot.queuePending}{t('preparing')}
      {:else if snapshot.queueError}{tq('unavailable')}
      {:else if snapshot.preparingAttachments}{t('attaching')}
      {:else if snapshot.notice === 'attachmentFailed' && snapshot.attachmentError}{attachmentStrings[
          snapshot.attachmentError
        ]}
      {:else if snapshot.notice}{t(snapshot.notice)}
      {:else if snapshot.session.error}{failureText(
          snapshot.session.problem,
          snapshot.session.errorKind,
          snapshot.session.acp,
        )}
      {:else if snapshot.session.stopped}{t('stopped')}{/if}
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
      {#if waiting.length}
        <section class="queue" aria-label={t('queue')}>
          {#each waiting as item (item.id)}
            <div class="row">
              <button
                class="queue-item"
                type="button"
                disabled={busy || snapshot.submitting}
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
      {#if !empty}{@render chips()}{/if}
      <AgentComposer
        bind:composer
        {model}
        {snapshot}
        {t}
        {id}
        {selected}
        {pictures}
        {attachmentStrings}
        {spellcheck}
        {onChooseStyle}
        {actions}
        {busy}
        {stopping}
        {primaryDisabled}
        {canSend}
        {keydown}
      />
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
  :global(.agent-panel header),
  :global(.agent-panel .row),
  :global(.agent-panel .scope),
  :global(.agent-panel .receipt),
  :global(.agent-panel .attachments li) {
    display: flex;
    align-items: center;
    gap: var(--space-2);
  }
  :global(.agent-panel header),
  :global(.agent-panel .row),
  :global(.agent-panel .scope),
  :global(.agent-panel .receipt) {
    justify-content: space-between;
  }
  :global(.agent-panel .row),
  :global(.agent-panel .receipt),
  :global(.agent-panel .presets) {
    flex-wrap: wrap;
  }
  :global(.agent-panel h2),
  :global(.agent-panel h3),
  :global(.agent-panel p) {
    margin: 0;
    overflow-wrap: anywhere;
  }
  :global(.agent-panel h2) {
    font-size: var(--text-lg);
  }
  :global(.agent-panel h3) {
    font-size: inherit;
    margin-block-end: var(--space-1);
  }
  :global(.agent-panel button),
  :global(.agent-panel textarea),
  :global(.agent-panel .queue-instruction) {
    font: inherit;
    color: inherit;
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    background: var(--surface);
  }
  :global(.agent-panel button) {
    min-block-size: var(--control-height);
    max-inline-size: 100%;
    padding: var(--space-1) var(--space-3);
    overflow-wrap: anywhere;
    cursor: pointer;
  }
  :global(.agent-panel button:hover:enabled:not([aria-disabled='true'])) {
    background: var(--hover);
  }
  :global(.agent-panel button:focus-visible),
  :global(.agent-panel textarea:focus-visible),
  :global(.agent-panel .queue-instruction:focus-visible),
  :global(.agent-panel summary:focus-visible) {
    outline: 2px solid var(--color-border-brand);
    outline-offset: 2px;
  }
  :global(.agent-panel .primary) {
    color: var(--color-ai-action-text);
    background: var(--color-ai-action);
    margin-inline-start: auto;
  }
  :global(.agent-panel .primary:hover:enabled:not([aria-disabled='true'])) {
    background: var(--color-ai-action-hover);
  }
  :global(.agent-panel .transcript) {
    flex: 1 0 6rem;
    overflow: auto;
    min-block-size: 6rem;
  }
  /* model text never reorders what is around it */
  :global(.agent-panel .message),
  :global(.agent-panel .answer bdi),
  :global(.agent-panel .receipt p) {
    unicode-bidi: isolate;
  }
  :global(.agent-panel .answer) {
    white-space: normal;
  }
  :global(.agent-panel .answer > *) {
    margin-block: 0 var(--space-2);
  }
  :global(.agent-panel .answer p),
  :global(.agent-panel .answer .md-item) {
    white-space: pre-wrap;
  }
  :global(.agent-panel .answer ul),
  :global(.agent-panel .answer ol) {
    padding-inline-start: var(--space-5);
  }
  :global(.agent-panel .answer .md-heading) {
    font-weight: 600;
  }
  :global(.agent-panel .answer .md-h1) {
    font-size: var(--text-lg);
  }
  :global(.agent-panel .answer code) {
    font-family: monospace;
    font-size: var(--text-sm);
    background: var(--surface-subtle);
    border-radius: var(--radius-sm);
    padding-inline: 0.2em;
  }
  :global(.agent-panel .answer pre code) {
    padding: 0;
    background: transparent;
  }
  :global(.agent-panel .answer pre) {
    padding: var(--space-2);
    background: var(--surface-subtle);
    border-radius: var(--radius-md);
  }
  :global(.agent-panel .answer .md-table) {
    overflow-x: auto;
  }
  :global(.agent-panel .answer table) {
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  :global(.agent-panel .answer th),
  :global(.agent-panel .answer td) {
    border: 1px solid var(--border);
    padding: var(--space-1) var(--space-2);
    text-align: start;
    vertical-align: top;
  }
  :global(.agent-panel .note) {
    margin-block-end: var(--space-3);
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  :global(.agent-panel .note.failed) {
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-md);
    background: var(--danger-bg);
    color: var(--text-primary);
  }
  :global(.agent-panel .activity > summary) {
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  :global(.agent-panel .activity ol) {
    margin: var(--space-2) 0 0;
    /* room for two- and three-digit step numbers: the scroller clips list markers */
    padding-inline-start: calc(var(--space-5) + 2ch);
    display: grid;
    gap: var(--space-1);
    max-block-size: 12rem;
    overflow: auto;
  }
  :global(.agent-panel .run.older) {
    padding-block: var(--space-1);
    font-size: var(--text-sm);
  }
  :global(.agent-panel article) {
    margin-block-end: var(--space-4);
    padding: var(--space-3);
    border-radius: var(--radius-md);
  }
  :global(.agent-panel .citation) {
    min-block-size: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--color-border-brand);
    text-decoration: underline;
  }
  :global(.agent-panel .citation:hover:enabled) {
    background: transparent;
  }
  :global(.agent-panel .copy) {
    margin-block-start: var(--space-2);
    min-block-size: 0;
    padding: 0 var(--space-2);
    font-size: var(--text-sm);
    color: var(--text-secondary);
  }
  :global(.agent-panel .from-user),
  :global(.agent-panel .scope),
  :global(.agent-panel .attachments li) {
    background: var(--surface-subtle);
  }
  :global(.agent-panel .message),
  :global(.agent-panel pre) {
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  :global(.agent-panel pre) {
    max-block-size: 10rem;
    overflow: auto;
    font-size: var(--text-sm);
  }
  :global(.agent-panel .muted) {
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  :global(.agent-panel .changes),
  :global(.agent-panel .queue),
  :global(.agent-panel .edit-queue) {
    display: grid;
    gap: var(--space-2);
    max-block-size: 13rem;
    overflow: auto;
  }
  :global(.agent-panel .activity) {
    flex: 0 0 auto;
  }
  :global(.agent-panel .run) {
    border-block-start: 1px solid var(--border);
    padding-block: var(--space-2);
  }
  :global(.agent-panel .receipt) {
    padding-block: var(--space-2);
  }
  :global(.agent-panel .receipt p) {
    flex: 1 1 8rem;
  }
  :global(.agent-panel .status:empty) {
    display: none;
  }
  :global(.agent-panel .confirm) {
    display: grid;
    gap: var(--space-2);
    padding: var(--space-3);
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-md);
    background: var(--danger-bg);
  }
  :global(.agent-panel .confirm .row) {
    justify-content: flex-start;
  }
  :global(.agent-panel .presets) {
    display: flex;
    gap: var(--space-2);
  }
  :global(.agent-panel .queue-item) {
    flex: 1 1 8rem;
    text-align: start;
  }
  :global(.agent-panel form) {
    display: grid;
    gap: var(--space-2);
  }
  :global(.agent-panel textarea) {
    inline-size: 100%;
    min-block-size: 5rem;
    max-block-size: 12rem;
    resize: vertical;
    padding: var(--space-3);
  }
  :global(.agent-panel .scope) {
    padding: var(--space-2);
    border-radius: var(--radius-md);
  }
  :global(.agent-panel .scope span) {
    overflow-wrap: anywhere;
  }
  :global(.agent-panel .attachments) {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: var(--space-2);
  }
  :global(.agent-panel .attachments li) {
    justify-content: space-between;
    padding-inline-start: var(--space-2);
  }
  :global(.agent-panel .attachments span) {
    overflow-wrap: anywhere;
  }
  :global(.agent-panel .ocr-toggle) {
    display: flex;
    cursor: pointer;
    align-items: flex-start;
    gap: var(--space-2);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
  }
  :global(.agent-panel .ocr-toggle input) {
    margin-block-start: 0.2em;
    accent-color: var(--color-border-brand);
  }
  :global(.agent-panel .composer-actions) {
    justify-content: flex-start;
  }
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
  /* the chosen style and its clear control read as one */
  :global(.agent-panel .style-choice) {
    display: inline-flex;
    max-inline-size: 100%;
  }
  :global(.agent-panel .style-choice > button:first-child:not(:last-child)) {
    border-start-end-radius: 0;
    border-end-end-radius: 0;
  }
  :global(.agent-panel .style-clear) {
    padding-inline: var(--space-2);
    border-inline-start: 0;
    border-start-start-radius: 0;
    border-end-start-radius: 0;
  }
  :global(.agent-panel summary) {
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  :global(.agent-panel .edit-queue-list) {
    margin: 0;
    padding-inline-start: var(--space-5);
  }
  :global(.agent-panel .edit-queue-list li) {
    display: grid;
    gap: var(--space-2);
    margin-block-end: var(--space-3);
  }
  :global(.agent-panel .queue-instruction) {
    inline-size: 100%;
    padding: var(--space-2);
  }
  :global(.agent-panel .no-save) {
    padding-block-end: var(--space-1);
  }
  /* touch: every control is at least 44 px tall and wide */
  @media (pointer: coarse) {
    :global(.agent-panel button),
    :global(.agent-panel summary) {
      min-block-size: 44px;
    }
    :global(.agent-panel button) {
      min-inline-size: 44px;
    }
    :global(.agent-panel .citation) {
      min-block-size: 0;
      min-inline-size: 0;
      padding-block: var(--space-2);
    }
    :global(.agent-panel .ocr-toggle input) {
      inline-size: 24px;
      block-size: 24px;
    }
  }
  @media (max-width: 360px) {
    .agent-panel {
      padding: var(--space-3);
    }
    :global(.agent-panel .composer-actions button) {
      flex-grow: 1;
    }
  }
</style>
