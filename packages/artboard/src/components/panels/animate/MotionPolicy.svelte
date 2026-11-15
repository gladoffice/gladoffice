<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { editor } from '../../../store/editorStore.svelte'
  import { t } from '../../../i18n'
  import type { MotionPolicy } from '../../../types'

  /**
   * The motion policy: how the document's players treat motion (docs/spec/motion.md, 9.27).
   * The legend and the choices; the Animate panel holds the fieldset.
   */
  const POLICIES: { value: MotionPolicy; label: string; hint: string }[] = [
    {
      value: 'never',
      label: 'No animation',
      hint: 'Pages show in their final state: no transitions, scroll effects or loops.',
    },
    {
      value: 'hover-only',
      label: 'No animation, keep hover effects',
      hint: 'Pages show in their final state; hover effects still play as designed.',
    },
    {
      value: 'system',
      label: "When the viewer's system allows it",
      hint: 'Viewers who ask their system for less motion see short fades only.',
    },
    {
      value: 'always',
      label: 'Always animate',
      hint: 'Ignores that setting. Flashes stay under three a second.',
    },
  ]
  const policy = $derived<MotionPolicy>(editor.doc.motion?.policy ?? 'system')
  const setPolicy = (next: MotionPolicy) => {
    if (next === policy) return
    editor.mapDocument((d) => {
      const { policy: _, ...rest } = d.motion ?? {}
      // following the system is the default: it writes nothing
      if (next !== 'system') d.motion = { ...rest, policy: next }
      else if (Object.keys(rest).length) d.motion = rest
      else delete d.motion
    })
  }
</script>

<legend class="policy-legend">{t('Animation for viewers')}</legend>
{#each POLICIES as o (o.value)}
  <label class="policy" class:on={policy === o.value}>
    <input
      type="radio"
      name="motion-policy"
      value={o.value}
      checked={policy === o.value}
      onchange={() => setPolicy(o.value)}
      class="policy-radio"
    />
    <span class="policy-text">
      <span class="policy-name">{t(o.label)}</span>
      <span class="policy-hint">{t(o.hint)}</span>
    </span>
  </label>
{/each}

<style>
  /* Animation for viewers */
  .policy-legend {
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .policy {
    display: flex;
    cursor: pointer;
    align-items: flex-start;
    gap: 0.5rem;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .policy.on {
    border-color: var(--color-brand-400);
    background-color: var(--color-brand-50);
  }

  @media (hover: hover) {
    .policy:not(.on):hover {
      background-color: var(--color-ink-50);
    }
  }

  .policy-radio {
    margin-top: 0.125rem;
    accent-color: var(--color-brand-600);
  }

  .policy-text {
    min-width: 0;
  }

  .policy-name {
    display: block;
    font-weight: 500;
    color: var(--color-ink-700);
  }

  .policy-hint {
    display: block;
    color: var(--color-ink-400);
  }
</style>
