<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { t } from '../../../i18n'

  /** A print document's note in the Animate panel, with "Show effects anyway". */
  let { onShowAnyway }: { onShowAnyway: () => void } = $props()
</script>

<div class="print-note" data-print-note>
  <p>
    {t(
      'This design is meant for print, so it does not move. Prints and exports show it as designed.',
    )}
  </p>
  <button type="button" class="show-anyway" onclick={onShowAnyway}
    >{t('Show effects anyway')}</button
  >
</div>

<style>
  .print-note > :global(:not(:last-child)) {
    margin-block-end: 0.5rem;
  }

  .print-note {
    border-radius: 0.5rem;
    background-color: var(--color-ink-50);
    padding: 0.75rem;
    color: var(--color-ink-600);
  }

  .show-anyway {
    font-weight: 600;
    color: var(--color-brand-600);
  }

  @media (hover: hover) {
    .show-anyway:hover {
      text-decoration-line: underline;
    }
  }
</style>
