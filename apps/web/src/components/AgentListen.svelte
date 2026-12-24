<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The last run of the assistant heard before and after it, then kept or discarded, in Music
     and Audio (docs/spec/ai.md, Hear an AI edit before it is kept). The editor holds the choice;
     this row asks for it and shows it. -->
<script lang="ts">
  import type { AgentListening, AgentSurface, ListenRequest } from '@gladoffice/platform'
  import type { AgentPanelLocaleSnapshot } from '@gladoffice/ai-web/agent-panel-locale'
  import type { AgentSessionSnapshot } from '@gladoffice/ai-web/agent-session'

  interface Props {
    surface: AgentSurface
    runs: AgentSessionSnapshot['runs']
    /** the document's revision: an edit, Undo or Redo may move or end the choice */
    revision: number
    /** a run works, or an undo is on its way */
    busy: boolean
    strings: AgentPanelLocaleSnapshot['strings']
    /** the run's Undo run */
    discard(runId: string): Promise<void>
    /** the row is gone with the pressed button: the focus needs a place */
    done(): void
  }
  const { surface, runs, revision, busy, strings, discard, done }: Props = $props()

  let listening = $state.raw<AgentListening | null>(null)
  /** the run as the conversation records it: a Continue is a part of the run it joined */
  const record = $derived.by(() => {
    const id = listening?.runId
    return runs.find((run) => !run.undone && id && [run.runId, ...(run.parts ?? [])].includes(id))
  })

  async function ask(request: ListenRequest): Promise<void> {
    const reply = await surface.listen?.(request).catch(() => undefined)
    if (reply?.ok) listening = reply.value
  }
  $effect(() => {
    void revision
    // asking loads the editor's agent code: only after a run
    if (!busy && runs.some((run) => !run.undone)) void ask({})
  })
  async function choose(work: Promise<void>): Promise<void> {
    await work
    if (!record) done()
  }
</script>

{#if listening && record}
  <div class="agent-listen" role="group" aria-label={strings.listenGroup}>
    {#each [['before', strings.listenBefore], ['after', strings.listenAfter]] as const as [side, label] (side)}
      <button
        type="button"
        data-listen={side}
        aria-pressed={listening.shown === side}
        disabled={busy}
        onclick={() => void ask({ show: side })}>{label}</button
      >
    {/each}
    <button
      type="button"
      class="agent-listen-keep"
      data-listen="keep"
      disabled={busy}
      onclick={() => void choose(ask({ keep: true }))}>{strings.listenKeep}</button
    >
    <button
      type="button"
      data-listen="discard"
      disabled={busy}
      onclick={() => void choose(discard(record.runId))}>{strings.listenDiscard}</button
    >
  </div>
{/if}

<style>
  .agent-listen {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-4);
    border-block-start: 1px solid var(--border);
  }
  button {
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: var(--space-1) var(--space-3);
    background: var(--surface);
    color: var(--text);
    font-size: var(--text-sm);
    cursor: pointer;
  }
  button:disabled {
    cursor: default;
    opacity: var(--disabled-opacity);
  }
  button:hover:enabled {
    background: var(--hover);
  }
  button[aria-pressed='true'] {
    border-color: var(--color-border-brand);
    background: var(--pressed);
  }
  .agent-listen-keep {
    margin-inline-start: auto;
  }
</style>
