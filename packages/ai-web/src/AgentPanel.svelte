<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { format, htmlDir, normalizeLang, platformShortcuts } from '@gladoffice/i18n'
  import {
    agentFinalSummary,
    agentPanelBusy,
    agentPanelErrorKey,
    agentStepLabel,
    CONFIRM_KEYS,
    CONFIRM_NAMED_KEYS,
    CONFIRM_UNIT_KEYS,
    type AgentPanelProps,
    type AgentPanelSnapshot,
  } from './agent-panel'
  import {
    agentMarkdown,
    stripBidiControls,
    type AgentInline,
    type AgentList,
  } from './agent-panel-markdown'
  import type { AgentPanelKey } from './agent-panel-strings'
  import type { AgentPanelQueueKey } from './agent-panel-queue-strings'
  import { agentAttachmentEnglish } from './agent-attachments-strings'
  import { providerProblemText, type ProviderProblem } from './provider-problems'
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
    onClose,
    onNavigate,
    onChooseStyle,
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
  /** Long prompts the user unfolded, by transcript index. */
  let unfolded = $state.raw<ReadonlySet<number>>(new Set())
  let confirmBox: HTMLElement | undefined = $state()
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
  const undoDisabled = $derived(
    busy ||
      snapshot.submitting ||
      snapshot.undoPending ||
      snapshot.queuePending ||
      snapshot.disposed ||
      snapshot.session.status === 'disposed',
  )
  const selected = $derived(snapshot.queue.find((item) => item.id === snapshot.activeId))
  // the selected item shows once, as the scope chip; the queue lists the others
  const waiting = $derived(snapshot.queue.filter((item) => item.id !== snapshot.activeId))
  const groups = $derived(snapshot.session.runs)
  const messages = $derived(snapshot.session.displayMessages ?? [])
  const number = (value: number) => new Intl.NumberFormat(lang).format(value)
  // the activity of the current or last run: one line until the user opens it
  const failedSteps = $derived(
    snapshot.session.tools.filter((tool) => tool.execution?.isError).length,
  )
  const lastFailed = $derived.by(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const entry = messages[i]!
      if (entry.role === 'user') return -1
      if (entry.role === 'note' && entry.note === 'failed') return i
    }
    return -1
  })
  // the model's summary of a folded conversation, without its header line
  const summaryText = $derived.by(() => {
    const first = snapshot.session.messages[0]
    return first?.role === 'user' && first.text.startsWith('[Summary of earlier conversation')
      ? stripBidiControls(first.text.replace(/^\[[^\]\n]*\]\n?/, ''))
      : ''
  })
  // provider problems in the panel's language (the settings dictionary, loaded on demand)
  let problemTexts = $state.raw<Partial<Record<ProviderProblem, string>>>({})
  let problemLang = ''
  $effect(() => {
    const wanted = new Set<ProviderProblem>()
    for (const entry of messages)
      if (entry.role === 'note' && entry.problem) wanted.add(entry.problem)
    if (snapshot.session.problem) wanted.add(snapshot.session.problem)
    const current = lang
    if (current !== problemLang) {
      problemLang = current
      problemTexts = {}
    }
    for (const problem of wanted) {
      if (untrack(() => problemTexts[problem])) continue
      void providerProblemText(problem, current, isDesktopAi()).then(
        (text) => {
          if (alive && problemLang === current) problemTexts = { ...problemTexts, [problem]: text }
        },
        () => {},
      )
    }
  })
  /** A failure in words: the provider problem when known, else the coarse kind. */
  const failureText = (
    problem: ProviderProblem | null | undefined,
    kind: Parameters<typeof agentPanelErrorKey>[0],
  ) => (problem && problemTexts[problem]) || t(agentPanelErrorKey(kind))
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

{#snippet inline(
  nodes: AgentInline[],
)}{#each nodes as node, part (part)}{#if node.kind === 'text'}{node.text}{:else if node.kind === 'code'}<code
        >{node.text}</code
      >{:else if node.kind === 'strong'}<strong>{@render inline(node.children)}</strong
      >{:else if node.kind === 'em'}<em>{@render inline(node.children)}</em
      >{:else if node.kind === 'link'}{#if onNavigate}<button
          type="button"
          class="citation"
          onclick={() => onNavigate(node.href)}><bdi>{node.label}</bdi></button
        >{:else}<bdi>{node.label}</bdi>{/if}{/if}{/each}{/snippet}

{#snippet list(block: AgentList)}
  {#if block.ordered}
    <ol start={block.start}>
      {#each block.items as item, row (row)}<li
        ><span class="md-item">{@render inline(item.content)}</span
        >{#if item.list}{@render list(item.list)}{/if}</li
      >{/each}
    </ol>
  {:else}
    <ul>
      {#each block.items as item, row (row)}<li
        ><span class="md-item">{@render inline(item.content)}</span
        >{#if item.list}{@render list(item.list)}{/if}</li
      >{/each}
    </ul>
  {/if}
{/snippet}

{#snippet markdown(text: string)}
  {#each agentMarkdown(text) as block, part (part)}
    {#if block.kind === 'heading'}
      <p class="md-heading md-h{block.level}">{@render inline(block.children)}</p>
    {:else if block.kind === 'paragraph'}
      <p>{@render inline(block.children)}</p>
    {:else if block.kind === 'code'}
      <pre dir="ltr"><code>{block.text}</code></pre>
    {:else if block.kind === 'list'}
      {@render list(block)}
    {:else}
      <div class="md-table">
        <table>
          <thead>
            <tr>
              {#each block.header as cell, column (column)}<th>{@render inline(cell)}</th>{/each}
            </tr>
          </thead>
          <tbody>
            {#each block.rows as cells, row (row)}
              <tr>
                {#each cells as cell, column (column)}<td>{@render inline(cell)}</td>{/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  {/each}
{/snippet}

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
      aria-relevant="additions"
    >
      {#if !messages.length && !snapshot.session.text}<p class="muted">
          {t('empty')}
        </p>{/if}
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
                {failureText(message.problem, message.errorKind)}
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
                {@render markdown(message.text)}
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
          <div class="message answer" dir="auto">{@render markdown(snapshot.session.text)}</div>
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
      <details class="activity">
        <summary
          >{failedSteps
            ? t('stepsFailed', {
                count: number(snapshot.session.tools.length),
                failed: number(failedSteps),
              })
            : t('steps', {
                count: number(snapshot.session.tools.length),
              })}{#if busy && snapshot.session.tools.at(-1) && !snapshot.session.tools.at(-1)?.execution}
            · {agentStepLabel(snapshot.session.tools.at(-1)!, t, number)}{/if}</summary
        >
        <ol aria-label={t('tools')}>
          {#each snapshot.session.tools as tool, index (index)}
            {#if tool.execution}
              <li>
                <details>
                  <summary dir="auto"
                    >{agentStepLabel(
                      tool,
                      t,
                      number,
                    )}{#if tool.execution.isError && agentStepLabel(tool, t, number) !== t('toolFailed')}
                      · {t('toolFailed')}{/if}</summary
                  >
                  <pre dir="auto">{stripBidiControls(tool.execution.output)}</pre>
                  {#if tool.execution.display?.kind === 'text'}<p class="message" dir="auto">
                      {stripBidiControls(tool.execution.display.text ?? '')}
                    </p>{/if}
                </details>
              </li>
            {:else}
              <!-- a long step reports how far it has come: it is still working -->
              <li role="status">{agentStepLabel(tool, t, number)}</li>
            {/if}
          {/each}
        </ol>
      </details>
    {/if}
    {#if groups.length}
      <section class="changes" aria-label={t('changes')}>
        {#each groups as group, index (group.runId)}
          {@const newest = index === groups.length - 1}
          <div class="run" class:older={!newest} data-run-id={group.runId}>
            <div class="row">
              <strong>{t('changeCount', { count: number(group.changes.length) })}</strong>
              {#if group.undone}
                <span class="muted">{t(group.partial ? 'partlyUndone' : 'undone')}</span>
              {:else}
                <button
                  type="button"
                  disabled={undoDisabled}
                  onclick={() => model.undo(group.runId)}>{t('undoRun')}</button
                >
              {/if}
            </div>
            {#if newest}
              {#each group.changes as change, changeIndex (changeIndex)}
                <div class="receipt" data-change-index={changeIndex}>
                  <p dir="auto">{stripBidiControls(change)}</p>
                </div>
              {/each}
            {/if}
          </div>
        {/each}
      </section>
    {/if}
    {#if snapshot.fileHint}
      <p class="muted file-hint" role="note">{t('fileHint')}</p>
    {/if}
    {#if snapshot.attachments.length}
      <p class="muted file-hint" role="note">{t('attachmentHint')}</p>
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
            <button
              type="button"
              disabled={snapshot.preparingAttachments}
              onclick={() => picker?.click()}>{t('attach')}</button
            >
          {/if}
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
  button:hover:enabled:not([aria-disabled='true']) {
    background: var(--hover);
  }
  button:disabled,
  button[aria-disabled='true'] {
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
  .primary:hover:enabled:not([aria-disabled='true']) {
    background: var(--color-ai-action-hover);
  }
  .transcript {
    flex: 1 0 6rem;
    overflow: auto;
    min-block-size: 6rem;
  }
  /* model text never reorders what is around it */
  .message,
  .answer :global(bdi),
  .receipt p {
    unicode-bidi: isolate;
  }
  .answer {
    white-space: normal;
  }
  .answer > :global(*) {
    margin-block: 0 var(--space-2);
  }
  .answer :global(p),
  .answer :global(.md-item) {
    white-space: pre-wrap;
  }
  .answer :global(ul),
  .answer :global(ol) {
    padding-inline-start: var(--space-5);
  }
  .answer :global(.md-heading) {
    font-weight: 600;
  }
  .answer :global(.md-h1) {
    font-size: var(--text-lg);
  }
  .answer :global(code) {
    font-family: monospace;
    font-size: var(--text-sm);
    background: var(--surface-subtle);
    border-radius: var(--radius-sm);
    padding-inline: 0.2em;
  }
  .answer :global(pre code) {
    padding: 0;
    background: transparent;
  }
  .answer :global(pre) {
    padding: var(--space-2);
    background: var(--surface-subtle);
    border-radius: var(--radius-md);
  }
  .answer :global(.md-table) {
    overflow-x: auto;
  }
  .answer :global(table) {
    border-collapse: collapse;
    font-size: var(--text-sm);
  }
  .answer :global(th),
  .answer :global(td) {
    border: 1px solid var(--border);
    padding: var(--space-1) var(--space-2);
    text-align: start;
    vertical-align: top;
  }
  .note {
    margin-block-end: var(--space-3);
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .note.failed {
    padding: var(--space-2) var(--space-3);
    border: 1px solid var(--danger-border);
    border-radius: var(--radius-md);
    background: var(--danger-bg);
    color: var(--text-primary);
  }
  .activity > summary {
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .activity ol {
    margin: var(--space-2) 0 0;
    /* room for two- and three-digit step numbers: the scroller clips list markers */
    padding-inline-start: calc(var(--space-5) + 2ch);
    display: grid;
    gap: var(--space-1);
    max-block-size: 12rem;
    overflow: auto;
  }
  .run.older {
    padding-block: var(--space-1);
    font-size: var(--text-sm);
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
  .changes,
  .queue,
  .edit-queue {
    display: grid;
    gap: var(--space-2);
    max-block-size: 13rem;
    overflow: auto;
  }
  .activity {
    flex: 0 0 auto;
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
    cursor: pointer;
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
  /* the chosen style and its clear control read as one */
  .style-choice {
    display: inline-flex;
    max-inline-size: 100%;
  }
  .style-choice > button:first-child:not(:last-child) {
    border-start-end-radius: 0;
    border-end-end-radius: 0;
  }
  .style-clear {
    padding-inline: var(--space-2);
    border-inline-start: 0;
    border-start-start-radius: 0;
    border-end-start-radius: 0;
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
  /* touch: every control is at least 44 px tall and wide */
  @media (pointer: coarse) {
    button,
    summary {
      min-block-size: 44px;
    }
    button {
      min-inline-size: 44px;
    }
    .citation {
      min-block-size: 0;
      min-inline-size: 0;
      padding-block: var(--space-2);
    }
    .ocr-toggle input {
      inline-size: 24px;
      block-size: 24px;
    }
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
