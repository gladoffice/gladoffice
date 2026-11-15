<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- The run's steps and its change receipts, split out of AgentPanel.svelte: the panel's
     stylesheet styles them. -->
<script lang="ts">
  import { agentStepLabel, type AgentPanelProps, type AgentPanelSnapshot } from './agent-panel'
  import { stripBidiControls } from './agent-panel-markdown'
  import type { AgentPanelKey } from './agent-panel-strings'

  let {
    model,
    snapshot,
    t,
    number,
    busy,
  }: {
    model: AgentPanelProps['model']
    snapshot: AgentPanelSnapshot
    t: (key: AgentPanelKey, values?: Record<string, string>) => string
    number: (value: number) => string
    busy: boolean
  } = $props()
  const undoDisabled = $derived(
    busy ||
      snapshot.submitting ||
      snapshot.undoPending ||
      snapshot.queuePending ||
      snapshot.disposed ||
      snapshot.session.status === 'disposed',
  )
  const groups = $derived(snapshot.session.runs)
  // the activity of the current or last run: one line until the user opens it
  const failedSteps = $derived(
    snapshot.session.tools.filter((tool) => tool.execution?.isError).length,
  )
</script>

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
            <button type="button" disabled={undoDisabled} onclick={() => model.undo(group.runId)}
              >{t('undoRun')}</button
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
