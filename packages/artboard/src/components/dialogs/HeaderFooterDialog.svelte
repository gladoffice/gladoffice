<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { applyFooter, footerOf } from '../../footer/footer'
  import { today } from '../../text/field'
  import Modal from '../ui/Modal.svelte'
  import Switch from '../ui/Switch.svelte'
  import { ui } from '../uiState.svelte'

  /** Insert › Header & Footer (docs/spec/editors.md, Header and Footer). */
  const open = $derived(ui.dialog === 'footer')
  const close = () => (ui.dialog = null)

  let date = $state(false)
  let auto = $state(true)
  let fixed = $state('')
  let number = $state(false)
  let footer = $state(false)
  let text = $state('')
  let notOnTitle = $state(false)

  // each opening starts from what the current slide shows
  $effect.pre(() => {
    if (!open) return
    untrack(() => {
      const now = footerOf(editor.page)
      date = !!now.date
      auto = now.date ? now.date.auto : true
      fixed = now.date && !now.date.auto ? now.date.text : today()
      number = now.number
      footer = now.footer !== false
      text = now.footer || ''
    })
  })

  const apply = (all: boolean) => {
    const options = {
      date: date ? (auto ? { auto: true as const } : { auto: false as const, text: fixed }) : false,
      number,
      footer: footer ? text : false,
      notOnTitle,
    } as const
    const at = editor.pageIndex
    editor.mapDocument((d) => applyFooter(d, all ? d.pages : [d.pages[at]!], options))
    close()
  }
</script>

<Modal {open} onClose={close} title={t('Header & Footer')}>
  <div class="header-footer-dialog" data-header-footer>
    <label class="switch-row">
      {t('Date and time')}
      <Switch label={t('Date and time')} on={date} onChange={(v) => (date = v)} />
    </label>
    {#if date}
      <div class="date-options">
        <label class="date-option"
          ><input type="radio" bind:group={auto} value={true} data-date-auto />
          {t('Update automatically')} <span class="today">({today()})</span></label
        >
        <label class="date-option"
          ><input type="radio" bind:group={auto} value={false} />
          {t('Fixed')}
          <input
            bind:value={fixed}
            disabled={auto}
            aria-label={t('Fixed')}
            class="fixed-date"
          /></label
        >
      </div>
    {/if}
    <label class="switch-row">
      {t('Slide number')}
      <Switch label={t('Slide number')} on={number} onChange={(v) => (number = v)} />
    </label>
    <label class="switch-row">
      {t('Footer')}
      <Switch label={t('Footer')} on={footer} onChange={(v) => (footer = v)} />
    </label>
    {#if footer}
      <input bind:value={text} aria-label={t('Footer')} data-footer-text class="footer-text" />
    {/if}
    <label class="switch-row">
      {t("Don't show on title slide")}
      <Switch
        label={t("Don't show on title slide")}
        on={notOnTitle}
        onChange={(v) => (notOnTitle = v)}
      />
    </label>
    <div class="actions">
      <button type="button" class="action apply" onclick={() => apply(false)}>{t('Apply')}</button>
      <button
        type="button"
        data-footer-apply-all
        class="action apply-all"
        onclick={() => apply(true)}>{t('Apply to All')}</button
      >
    </div>
  </div>
</Modal>

<style>
  .header-footer-dialog {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .date-options {
    margin-inline-start: 0.75rem;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }

  .date-option {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .today {
    color: var(--color-ink-400);
  }

  .fixed-date {
    height: 1.75rem;
    flex: 1;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
  }

  .footer-text {
    margin-inline-start: 0.75rem;
    height: 2rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
  }

  .actions {
    margin-top: 0.5rem;
    display: flex;
    gap: 0.5rem;
  }

  .apply {
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    color: var(--color-ink-700);
  }

  @media (hover: hover) {
    .apply:hover {
      background-color: var(--color-ink-50);
    }
  }

  .apply-all {
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .apply-all:hover {
      background-color: var(--color-brand-700);
    }
  }

  .switch-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.75rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-800);
  }

  .action {
    flex: 1;
    border-radius: 0.75rem;
    padding-block: 0.625rem;
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    font-weight: 600;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }
</style>
