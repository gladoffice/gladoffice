<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { Link2 } from 'lucide'
  import type { CanvasElement, TextElement } from '../../types'
  import { rangeStyle } from '../../text/runs'
  import { selectedRange, styleText } from './textStyle'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { hrefLink, linkHref, linkTarget, normalizeLinkUrl } from '../../utils/links'
  import { SLIDE_STEPS, type SlideStep } from '../../types'
  import type { MessageKey } from '../../i18n/en'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'
  import { isComposing } from '@gladoffice/ui/composing'
  import LazySelect from '@gladoffice/ui/svelte/LazySelect.svelte'

  /** Link the selection to another page of this document or to a web address */
  let { els, ids }: { els: CanvasElement[]; ids: string[] } = $props()
  const uid = $props.id()

  const pages = $derived(editor.doc.pages)
  // with text selected in a box being edited, the link is the selected text's (schema 3)
  const range = $derived(selectedRange())
  const ranged = $derived(range && els[0]?.type === 'text' ? (els[0] as TextElement) : null)
  const runHref = $derived(
    ranged && range ? rangeStyle(ranged, range.start, range.end).href : undefined,
  )
  const link = $derived<CanvasElement['link']>(ranged ? hrefLink(runHref) : els[0].link)
  const STEP_LABELS = {
    first: 'First slide',
    last: 'Last slide',
    next: 'Next slide',
    previous: 'Previous slide',
    'last-viewed': 'Last Viewed',
    end: 'End Show',
  } as const satisfies Record<SlideStep, MessageKey>
  const target = $derived(linkTarget({ pages }, link))
  /** a deck's slide steps (docs/spec/editors/design-editing.md, Slide links), and the link's own */
  const steps = $derived(
    editor.doc.kind === 'deck'
      ? new Set<SlideStep>([...SLIDE_STEPS, ...(target?.kind === 'show' ? [target.step] : [])])
      : [],
  )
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
    return linkedUrl
  })
  /** only a typed address goes to every element: the one shown is the first element's */
  let typed = $derived.by(() => {
    void selectionKey
    return false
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
              href: linkHref(next),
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
    if (!typed || (ranged && url === linkedUrl)) return
    const v = normalizeLinkUrl(url)
    invalid = !v
    if (v) {
      url = v
      setLink({ url: v })
      typed = false
    }
  }
</script>

<Popover align="end" width={260}>
  {#snippet trigger(open)}
    <IconBtn
      data-toolbar-link
      data-command="toolbar.link.Link"
      label={t('Link')}
      active={open || !!link}
    >
      <Icon icon={Link2} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel">
      <div class="field">
        <span class="caption" id="{uid}-page">{t('Go to page')}</span>
        <LazySelect
          class="select"
          labelledby="{uid}-page"
          data-command="toolbar.link.Link"
          value={target?.kind === 'page'
            ? pages[target.index].id
            : target?.kind === 'show'
              ? `show:${target.step}`
              : ''}
          options={[
            { value: '', label: '—' },
            ...[...steps].map((step) => ({ value: `show:${step}`, label: t(STEP_LABELS[step]) })),
            ...pages.map((p, i) => ({
              value: p.id,
              label: `${t('Page {n}', { n: i + 1 })}${p.name ? ` · ${p.name}` : ''}`,
            })),
          ]}
          onchange={(e) => {
            const value = e.currentTarget.value
            setLink(
              value.startsWith('show:') ? hrefLink(value) : value ? { page: value } : undefined,
            )
          }}
        />
      </div>
      {#if linkedPage && sections.length && !ranged}
        <div class="field">
          <span class="caption" id="{uid}-section">{t('Go to section')}</span>
          <LazySelect
            data-link-section=""
            class="select"
            labelledby="{uid}-section"
            value={linkedSection}
            options={[
              { value: '', label: t('Top of the page') },
              ...sections.map((el, i) => ({
                value: el.id,
                label: el.name || t('Section {n}', { n: i + 1 }),
              })),
            ]}
            onchange={(e) => {
              const element = e.currentTarget.value
              setLink(element ? { page: linkedPage.id, element } : { page: linkedPage.id })
            }}
          />
        </div>
      {/if}
      {#if target?.kind === 'missing'}
        <p class="deleted">{t('Page deleted')}</p>
      {/if}
      <label class="field">
        <span class="caption">{t('Or a web address')}</span>
        <div class="url-row">
          <input
            class="url"
            data-command="toolbar.link.Apply"
            placeholder="example.com"
            value={url}
            oninput={(e) => {
              url = e.currentTarget.value
              typed = true
              invalid = false
            }}
            onkeydown={(e) => {
              if (e.key === 'Enter' && !isComposing(e)) applyUrl()
            }}
          />
          <button type="button" class="apply" data-command="toolbar.link.Apply" onclick={applyUrl}>
            {t('Apply')}
          </button>
        </div>
        {#if invalid}<p class="invalid">{t('Not a valid link')}</p>{/if}
      </label>
      {#if link}
        <button
          type="button"
          class="remove"
          data-command="toolbar.link.Remove link"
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

<style>
  /* space-y-3; outranks the reset's margin: 0 */
  .panel > :global(:not(:last-child)) {
    margin-block-start: 0;
    margin-block-end: 0.75rem;
  }

  .panel {
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .field {
    display: block;
  }

  .caption {
    margin-bottom: 0.25rem;
    display: block;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  /* the LazySelect fills the field (its trigger grows with it) */
  .field :global(.gladoffice-select) {
    width: 100%;
  }

  .deleted {
    font-size: 11px;
    font-weight: 500;
    color: var(--color-warning);
  }

  .url-row {
    display: flex;
    gap: 0.25rem;
  }

  .url {
    min-width: 0;
    flex: 1;
    border-radius: 0.375rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    padding-block: 0.375rem;
  }

  .apply {
    border-radius: 0.375rem;
    background-color: var(--color-brand-600);
    padding-inline: 0.5rem;
    font-weight: 600;
    color: var(--color-on-brand);
  }

  @media (hover: hover) {
    .apply:hover {
      background-color: var(--color-brand-700);
    }
  }

  .invalid {
    margin-top: 0.25rem;
    font-size: 11px;
    color: var(--color-danger);
  }

  .remove {
    font-size: 11px;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  @media (hover: hover) {
    .remove:hover {
      color: var(--color-danger);
    }
  }
</style>
