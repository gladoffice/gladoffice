<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Shift times, Change speed and Sync at two cues (docs/spec/subtitles.md, 9), loaded with the
     first one opened. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import type { SubtitleDoc } from '@gladoffice/subtitles-core/document'
  import { shift, stretch, sync } from '@gladoffice/subtitles-core/edit'
  import Select from '@gladoffice/ui/svelte/Select.svelte'
  import UnitField from '@gladoffice/ui/svelte/UnitField.svelte'
  import type { SubtitleController, TimingTool } from './controller.svelte'
  import Dialog from './Dialog.svelte'
  import TimeField from './TimeField.svelte'

  let {
    controller: c,
    tool,
    onClose,
  }: { controller: SubtitleController; tool: TimingTool; onClose: () => void } = $props()

  type Scope = 'all' | 'selected' | 'from'
  const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60]
  /** NTSC rates are 24, 30 and 60 times 1000/1001, which their names round */
  const exact = (fps: number) => (Number.isInteger(fps) ? fps : (Math.round(fps) * 1000) / 1001)

  const chosen = untrack(() => c.chosen())
  let scope = $state<Scope>(chosen.length > 1 ? 'selected' : 'all')
  let seconds = $state(0)
  let made = $state(25)
  let shown = $state(23.976)

  // the two cues to sync by: the selection's ends, else the document's
  const two = untrack(() => {
    const ids = chosen.length > 1 ? chosen : c.doc.cues.map((cue) => cue.id)
    return [ids[0]!, ids.at(-1)!].map((id) => c.doc.cues[c.index.get(id)!]!)
  }) as [SubtitleDoc['cues'][number], SubtitleDoc['cues'][number]]
  let to = $state(untrack(() => two.map((cue) => cue.start)))

  const scopes = $derived([
    { value: 'all' as const, label: c.t('scopeAll') },
    { value: 'selected' as const, label: c.t('scopeSelected') },
    { value: 'from' as const, label: c.t('scopeFrom') },
  ])
  const rates = $derived(
    RATES.map((n) => ({ value: n, label: c.t('fps', { n: n.toLocaleString(c.lang) }) })),
  )

  function ids(): number[] | undefined {
    if (scope === 'selected') return chosen
    if (scope === 'from') return c.doc.cues.slice(c.index.get(chosen[0]!)).map((cue) => cue.id)
    return undefined
  }

  let problem = $state('')
  function apply() {
    c.say('')
    const doc = c.try(() =>
      tool === 'shift'
        ? shift(c.doc, ids(), Math.round(seconds * 1000))
        : tool === 'changeSpeed'
          ? stretch(c.doc, ids(), exact(made) / exact(shown))
          : sync(c.doc, ids(), [
              { from: two[0].start, to: to[0]! },
              { from: two[1].start, to: to[1]! },
            ]),
    )
    if (!doc) {
      problem = c.message
      c.say('')
      return
    }
    c.commit(doc)
    onClose()
  }
</script>

<Dialog
  title={c.t(`${tool}Title`)}
  closeLabel={c.t('close')}
  cancel={c.t('cancel')}
  action={c.t('apply')}
  name={tool}
  onAction={apply}
  {onClose}
>
  <div class="su-form">
    {#if tool === 'shift'}
      <label
        >{c.t('shiftBy')}
        <UnitField
          value={seconds}
          unit="s"
          step={0.1}
          decimals={3}
          label={c.t('shiftBy')}
          attrs={{ 'data-command': 'dialog.timing.seconds', 'data-autofocus': '' }}
          oninput={(value) => (seconds = value)}
          onCommit={(value) => (seconds = value ?? 0)}
        /></label
      >
      <p>{c.t('shiftNote')}</p>
    {:else if tool === 'changeSpeed'}
      <div class="su-pair">
        <span>{c.t('madeFor')}</span>
        <Select label={c.t('madeFor')} options={rates} bind:value={made} />
      </div>
      <div class="su-pair">
        <span>{c.t('shownAt')}</span>
        <Select label={c.t('shownAt')} options={rates} bind:value={shown} />
      </div>
    {:else}
      <p>{c.t('syncNote')}</p>
      {#each two as cue, i (i)}
        {@const label = c.t(i ? 'syncSecond' : 'syncFirst', { n: c.index.get(cue.id)! + 1 })}
        <div>
          <label
            >{label}
            <TimeField
              value={to[i]!}
              {label}
              command="dialog.timing.sync{i + 1}"
              onCommit={(ms) => (to[i] = ms)}
            /></label
          >
          <p class="su-cue" dir="auto">{cue.text}</p>
        </div>
      {/each}
    {/if}
    <div class="su-pair">
      <span>{c.t('applyTo')}</span>
      <Select
        label={c.t('applyTo')}
        options={scopes}
        bind:value={scope}
        data-command="dialog.timing.scope"
      />
    </div>
    {#if problem}<p class="su-problem" role="alert">{problem}</p>{/if}
  </div>
</Dialog>

<style>
  .su-form {
    display: grid;
    gap: 12px;
  }
  .su-form label,
  .su-pair {
    display: flex;
    gap: 12px;
    align-items: center;
    justify-content: space-between;
  }
  .su-form p {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
  }
  .su-form .su-cue {
    margin-top: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .su-form .su-problem {
    color: var(--danger);
  }
</style>
