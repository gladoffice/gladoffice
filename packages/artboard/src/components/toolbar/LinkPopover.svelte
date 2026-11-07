<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { untrack } from 'svelte'
  import { Link2 } from 'lucide'
  import type { CanvasElement, TextElement } from '../../types'
  import { rangeStyle } from '../../text/runs'
  import { selectedRange, styleText } from './textStyle'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { linkTarget, normalizeLinkUrl } from '../../utils/links'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'

  /** Link the selection to another page of this document or to a web address */
  let { els, ids }: { els: CanvasElement[]; ids: string[] } = $props()

  const pages = $derived(editor.doc.pages)
  // with text selected in a box being edited, the link is the selected text's (schema 3)
  const range = $derived(selectedRange())
  const ranged = $derived(range && els[0]?.type === 'text' ? (els[0] as TextElement) : null)
  const runHref = $derived(
    ranged && range ? rangeStyle(ranged, range.start, range.end).href : undefined,
  )
  const link = $derived<CanvasElement['link']>(
    ranged
      ? runHref?.startsWith('page:')
        ? { page: runHref.slice(5) }
        : runHref
          ? { url: runHref }
          : undefined
      : els[0].link,
  )
  const target = $derived(linkTarget({ pages }, link))
  // a page's sections, which a link can scroll to (docs/spec/motion.md, 9.11, In-page links)
  const linkedPage = $derived(target?.kind === 'page' ? pages[target.index] : undefined)
  const sections = $derived(
    (linkedPage?.elements ?? []).filter((el) => el.role === 'section' && !el.hidden),
  )
  const linkedSection = $derived(link && 'page' in link ? (link.element ?? '') : '')
  const linkedUrl = $derived(link && 'url' in link ? link.url : '')
  const selectionKey = $derived(ids.join(','))
  // the address being typed and its error start over when another element is selected
  let url = $derived.by(() => {
    void selectionKey
    return untrack(() => linkedUrl)
  })
  let invalid = $derived.by(() => {
    void selectionKey
    return false
  })

  const setLink = (next: CanvasElement['link']) => {
    if (ranged) {
      // linked text looks like Office's: blue and underlined
      styleText(
        ids,
        next
          ? {
              href: 'page' in next ? `page:${next.page}` : next.url,
              underline: true,
              color: '#0563c1',
            }
          : { href: '' },
      )
      return
    }
    editor.updateElements(ids, (el) => {
      if (next) el.link = next
      else delete el.link
    })
  }

  const applyUrl = () => {
    const v = normalizeLinkUrl(url)
    invalid = !v
    if (v) {
      url = v
      setLink({ url: v })
    }
  }
</script>

<Popover align="end" width={260}>
  {#snippet trigger(open)}
    <IconBtn data-toolbar-link label={t('Link')} active={open || !!link}>
      <Icon icon={Link2} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="space-y-3 p-3 text-xs">
      <label class="block">
        <span class="mb-1 block font-semibold text-ink-500">{t('Go to page')}</span>
        <select
          class="w-full rounded-md border border-ink-200 bg-surface px-2 py-1.5"
          value={target?.kind === 'page' ? pages[target.index].id : ''}
          onchange={(e) => {
            const page = e.currentTarget.value
            setLink(page ? { page } : undefined)
          }}
        >
          <option value="">—</option>
          {#each pages as p, i (p.id)}
            <option value={p.id}
              >{`${t('Page {n}', { n: i + 1 })}${p.name ? ` · ${p.name}` : ''}`}</option
            >
          {/each}
        </select>
      </label>
      {#if linkedPage && sections.length && !ranged}
        <label class="block">
          <span class="mb-1 block font-semibold text-ink-500">{t('Go to section')}</span>
          <select
            data-link-section
            class="w-full rounded-md border border-ink-200 bg-surface px-2 py-1.5"
            value={linkedSection}
            onchange={(e) => {
              const element = e.currentTarget.value
              setLink(element ? { page: linkedPage.id, element } : { page: linkedPage.id })
            }}
          >
            <option value="">{t('Top of the page')}</option>
            {#each sections as el, i (el.id)}
              <option value={el.id}>{el.name || t('Section {n}', { n: i + 1 })}</option>
            {/each}
          </select>
        </label>
      {/if}
      {#if target?.kind === 'missing'}
        <p class="text-[11px] font-medium text-warning">{t('Page deleted')}</p>
      {/if}
      <label class="block">
        <span class="mb-1 block font-semibold text-ink-500">{t('Or a web address')}</span>
        <div class="flex gap-1">
          <input
            class="min-w-0 flex-1 rounded-md border border-ink-200 px-2 py-1.5"
            placeholder="example.com"
            value={url}
            oninput={(e) => {
              url = e.currentTarget.value
              invalid = false
            }}
            onkeydown={(e) => {
              if (e.key === 'Enter') applyUrl()
            }}
          />
          <button
            type="button"
            class="rounded-md bg-brand-600 px-2 font-semibold text-on-brand hover:bg-brand-700"
            onclick={applyUrl}
          >
            {t('Apply')}
          </button>
        </div>
        {#if invalid}<p class="mt-1 text-[11px] text-danger">{t('Not a valid link')}</p>{/if}
      </label>
      {#if link}
        <button
          type="button"
          class="text-[11px] font-semibold text-ink-500 hover:text-danger"
          onclick={() => {
            url = ''
            setLink(undefined)
          }}
        >
          {t('Remove link')}
        </button>
      {/if}
    </div>
  {/snippet}
</Popover>
