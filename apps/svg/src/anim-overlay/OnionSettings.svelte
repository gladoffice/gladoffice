<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  /**
   * The onion skin's settings in the timeline's settings row (svg-bones.md, Onion skin and
   * motion paths): Before, After and Every, the same number fields as Duration and Frame rate.
   * View options of the tab, never saved in the file.
   */
  import TimingField from '../components/Timeline/TimingField.svelte'
  import { getEditor, type OnionSettings } from '../store/editor.svelte'
  import { clampOnionSetting, ONION_LIMITS } from './times'

  const editor = getEditor()
  const { t } = editor

  const settings = $derived(editor.view.onion)
  /** stores the setting as a whole number within its limits; the field shows what is stored */
  const set = (name: keyof OnionSettings, value: number): number => {
    const stored = clampOnionSetting(name, value)
    editor.view.onion = { ...editor.view.onion, [name]: stored }
    return stored
  }
</script>

<div class="onion-settings" role="group" aria-label={t('onion.settings')}>
  <span class="onion-settings-label">{t('onion.settings')}</span>
  <TimingField
    label={t('onion.before')}
    value={settings.before}
    step={1}
    min={ONION_LIMITS.before.min}
    max={ONION_LIMITS.before.max}
    clampBelow
    onCommit={(value) => set('before', value)}
  />
  <TimingField
    label={t('onion.after')}
    value={settings.after}
    step={1}
    min={ONION_LIMITS.after.min}
    max={ONION_LIMITS.after.max}
    clampBelow
    onCommit={(value) => set('after', value)}
  />
  <TimingField
    label={t('onion.every')}
    value={settings.step}
    step={1}
    min={ONION_LIMITS.step.min}
    max={ONION_LIMITS.step.max}
    clampBelow
    word={t('onion.frames')}
    onCommit={(value) => set('step', value)}
  />
</div>

<style>
  .onion-settings {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding-inline-start: var(--space-3);
    border-inline-start: 1px solid var(--border);
  }

  .onion-settings-label {
    color: var(--text-tertiary);
    font-size: var(--text-sm);
    white-space: nowrap;
  }

  /* as global.css: a unit inside (Every's frames) adds its own room */
  .onion-settings :global(.timeline-setting .timeline-setting-input input) {
    width: calc(36px + var(--unit-room, -8px) + 8px);
  }

  /* the narrow timeline hides its fields' labels (global.css); Before and After would then be
     two bare numbers, so this group keeps its own (owner decision, 2026-12-03) */
  @media (max-width: 960px) {
    .onion-settings :global(.timeline-setting > span:first-child) {
      display: inline;
    }
  }
</style>
