<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Image › Auto Enhance… (docs/spec/image-editor.md, Auto adjustments): the analysis's steps
     in the order they run, each with a box, its finding and a strength; the checked ones
     preview and apply through the filter dialog's session as one step. -->
<script lang="ts">
  import '../late/words'
  import SliderField from '@gladoffice/ui/svelte/SliderField.svelte'
  import type { Key } from '../i18n'
  import { lateText } from '../late/strings.svelte'
  import type { FilterDef } from '../filters/def'
  import type { DialogProps } from '../tools/context'
  import { enhanceValues, type Plan, type StepId } from './auto'
  import Buttons from './Buttons.svelte'
  import type { AdjustSession } from './registry'

  let {
    ctx,
    close,
    def,
    plan,
    session,
  }: DialogProps & { def: FilterDef; plan: Plan; session: AdjustSession } = $props()

  const NAMES: Record<StepId, Key> = {
    noise: 'reduceNoise',
    tone: 'levels',
    color: 'temperatureTint',
    sharpen: 'unsharpMask',
  }
  const start = () => plan.steps.map((s) => ({ id: s.id, on: s.needed, strength: 100 }))
  let rows = $state(start())
  const strengths = () =>
    Object.fromEntries(rows.map((r) => [r.id, r.on ? r.strength : 0])) as Record<StepId, number>
  const say = (key: Parameters<typeof lateText>[1]) => lateText(ctx.lang ?? 'en', key)

  $effect(() => {
    void ctx.version
    void session.preview
    session.show(enhanceValues(plan, strengths()))
  })

  export function ok() {
    session.ok(enhanceValues(plan, strengths()))
  }
  export function cancel() {
    session.cancel()
  }
</script>

<Buttons
  {ctx}
  {session}
  title={def.name}
  reset={() => (rows = start())}
  ok={() => (ok(), close())}
  cancel={() => (cancel(), close())}
>
  {#each rows as row, i (row.id)}
    <div class="pe-auto-step" data-pe-auto-step={row.id}>
      <label
        ><input type="checkbox" bind:checked={row.on} data-pe-auto-step-on />
        {ctx.t(NAMES[row.id])}</label
      >
      <span class="pe-auto-finding" data-pe-auto-finding>{say(plan.steps[i]!.finding)}</span>
      <SliderField
        class="pe-adjust-slider"
        label={ctx.t('strength')}
        min={0}
        max={100}
        unit="%"
        bind:value={row.strength}
        fieldClass="pe-number"
        fieldAttrs={{ 'data-pe-auto-strength': row.id }}
      />
    </div>
  {/each}
  <p class="pe-auto-note">{say('autoEnhanceNote')}</p>
</Buttons>

<style>
  .pe-auto-step {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .pe-auto-step label {
    cursor: pointer;
  }
  .pe-auto-finding,
  .pe-auto-note {
    color: var(--color-text-secondary);
  }
  .pe-auto-note {
    max-width: 260px;
    margin: 0;
  }
</style>
