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

  const ROW = 'flex items-center justify-between gap-3 text-sm text-ink-800'
  const BTN = 'flex-1 rounded-xl py-2.5 text-sm font-semibold transition-colors'
</script>

<Modal {open} onClose={close} title={t('Header & Footer')}>
  <div class="flex flex-col gap-3" data-header-footer>
    <label class={ROW}>
      {t('Date and time')}
      <Switch label={t('Date and time')} on={date} onChange={(v) => (date = v)} />
    </label>
    {#if date}
      <div class="ms-3 flex flex-col gap-2 text-sm text-ink-700">
        <label class="flex items-center gap-2"
          ><input type="radio" bind:group={auto} value={true} data-date-auto />
          {t('Update automatically')} <span class="text-ink-400">({today()})</span></label
        >
        <label class="flex items-center gap-2"
          ><input type="radio" bind:group={auto} value={false} />
          {t('Fixed')}
          <input
            bind:value={fixed}
            disabled={auto}
            aria-label={t('Fixed')}
            class="h-7 flex-1 rounded-md border border-ink-200 bg-surface px-2 disabled:opacity-50"
          /></label
        >
      </div>
    {/if}
    <label class={ROW}>
      {t('Slide number')}
      <Switch label={t('Slide number')} on={number} onChange={(v) => (number = v)} />
    </label>
    <label class={ROW}>
      {t('Footer')}
      <Switch label={t('Footer')} on={footer} onChange={(v) => (footer = v)} />
    </label>
    {#if footer}
      <input
        bind:value={text}
        aria-label={t('Footer')}
        data-footer-text
        class="ms-3 h-8 rounded-lg border border-ink-200 bg-surface px-2 text-sm"
      />
    {/if}
    <label class={ROW}>
      {t("Don't show on title slide")}
      <Switch
        label={t("Don't show on title slide")}
        on={notOnTitle}
        onChange={(v) => (notOnTitle = v)}
      />
    </label>
    <div class="mt-2 flex gap-2">
      <button
        type="button"
        class="{BTN} border border-ink-200 text-ink-700 hover:bg-ink-50"
        onclick={() => apply(false)}>{t('Apply')}</button
      >
      <button
        type="button"
        data-footer-apply-all
        class="{BTN} bg-brand-600 text-on-brand hover:bg-brand-700"
        onclick={() => apply(true)}>{t('Apply to All')}</button
      >
    </div>
  </div>
</Modal>
