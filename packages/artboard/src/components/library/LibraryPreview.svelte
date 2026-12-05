<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { LayoutTemplate, Plus, Trash2 } from 'lucide'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import type { TemplateLibrary } from '../../host/catalog-types'
  import type { GalleryFilters } from '../../gallery/galleryUrl'
  import TemplateLinkPreview from '../../gallery/TemplateLinkPreview.svelte'
  import type { StylePickerService } from '../../stylepicker/types'
  import { t } from '../../i18n'
  import { editor } from '../../store/editorStore.svelte'
  import type { Page, Template, TemplateMeta } from '../../types'
  import { resolveKind } from '../../export/html/kind'
  import { docKindFor, kindFamily } from '../../utils/pages'
  import { getEditorConfig } from '../config'
  import Segmented from '../ui/Segmented.svelte'
  import { readTilePreview, storeTilePreview, type TilePreview } from '../panels/templatePreview'
  import {
    addPageFrom,
    layoutFrom,
    previewPage,
    previewsContent,
    useTemplate,
  } from '../panels/templates'
  import { deleteMyTemplate } from '../panels/myTemplates.svelte'
  import { templateChoices, type TemplateChoice } from './choices'
  import { MY_TEMPLATES } from './scope'

  /**
   * The template's preview page in an editor (docs/spec/template-semantics.md, The choice,
   * Preview and One template page): the library's own preview with the choices in place of
   * Use this template, each page's two buttons and the Template | My content switch.
   */
  let {
    meta,
    library,
    lang: initialLang,
    stylePicker,
    onClose,
    onDone,
    onLink,
  }: {
    meta: TemplateMeta
    library: TemplateLibrary
    /** where its Language list starts (a template the shell's preview sent) */
    lang?: string
    stylePicker?: StylePickerService
    onClose: () => void
    /** a choice or a page's button was used: the library closes */
    onDone: () => void
    onLink: (filters: Partial<GalleryFilters>) => void
  } = $props()

  const config = getEditorConfig()
  const openNew = config.onCreateDocument
  let page = $state(0)
  let busy = $state(false)
  /** the template as the preview shows it, in its language */
  let template = $state.raw<Template | null>(null)

  const choices = $derived(template ? templateChoices(editor.doc, template, !!openNew) : [])
  const primary = $derived(choices.find((c) => c.primary))
  /** Use this layout: only a template of the document's kind, never in a video */
  const layouts = $derived(
    !!template &&
      resolveKind(editor.doc) !== 'video' &&
      kindFamily(docKindFor(template.category)) === kindFamily(resolveKind(editor.doc)),
  )

  // the switch shows only where the two previews differ (template-semantics.md, Preview)
  let shown = $state<TilePreview>(readTilePreview())
  const differs = $derived(
    !!template &&
      !editor.masterView &&
      previewsContent(editor.doc, editor.pageIndex, template.category),
  )
  const choose = (preview: TilePreview) => {
    shown = preview
    storeTilePreview(preview)
  }
  let stagePage = $state.raw<Page | undefined>()
  $effect(() => {
    const doc = editor.doc
    const at = editor.pageIndex
    const n = page
    const tpl = template
    stagePage = undefined
    if (!tpl || !differs || shown !== 'content') return
    let alive = true
    void previewPage(doc, at, tpl, n).then((p) => {
      if (alive) stagePage = p ?? undefined
    })
    return () => {
      alive = false
    }
  })

  /** run one of the page's actions once, then close the library when it went in */
  async function run(action: () => Promise<boolean>) {
    if (busy) return
    busy = true
    try {
      if (await action()) onDone()
    } finally {
      busy = false
    }
  }
  const use = (mode: TemplateChoice['id'] | 'design') => {
    const shown = template
    if (shown) void run(() => useTemplate(shown, mode, openNew))
  }

  async function remove() {
    await deleteMyTemplate(config.storage, meta.id)
    onClose()
  }
</script>

<TemplateLinkPreview
  {meta}
  {library}
  {stylePicker}
  {initialLang}
  onOpen={() => {
    if (primary) use(primary.id)
    else if (!choices.length) use('design')
  }}
  {onClose}
  bind:page
  {stagePage}
  {onLink}
  onTemplate={(loaded) => (template = loaded)}
>
  {#snippet head()}
    {#if differs}
      <div role="group" aria-label={t('Preview')} data-template-preview class="switch">
        <span class="switch-label">{t('Preview')}</span>
        <Segmented
          options={[
            {
              value: 'template',
              label: t('Template'),
              title: t('Each template with its own sample content'),
            },
            {
              value: 'content',
              label: t('My content'),
              title: t('Each template with this page’s content'),
            },
          ]}
          value={shown}
          onChange={choose}
        />
      </div>
    {/if}
  {/snippet}
  {#snippet actions()}
    <div class="choices" data-template-choices>
      {#if !choices.length}
        <button
          type="button"
          class="choice primary"
          disabled={busy || !template}
          data-template-choice="use"
          onclick={() => use('design')}>{busy ? t('Opening…') : t('Use this template')}</button
        >
      {/if}
      {#each choices as c (c.id)}
        <button
          type="button"
          class="choice"
          class:primary={c.primary}
          class:danger={c.danger}
          disabled={busy}
          data-template-choice={c.id}
          onclick={() => use(c.id)}
        >
          {t(c.label)}
          {#if c.hint}<span class="hint">{t(c.hint.text, c.hint.params)}</span>{/if}
        </button>
      {/each}
      {#if meta.category === MY_TEMPLATES}
        <button
          type="button"
          class="delete"
          data-command="library.Delete template"
          onclick={() => void remove()}
        >
          <Icon icon={Trash2} size={14} />
          {t('Delete template')}
        </button>
      {/if}
    </div>
  {/snippet}
  {#snippet pageActions(n: number)}
    <div class="page-actions">
      <button
        type="button"
        title={t('Add this page')}
        aria-label={t('Add this page')}
        disabled={busy || !template}
        data-template-page-add={n}
        onclick={() => template && void run(() => addPageFrom(template!, n))}
        ><Icon icon={Plus} size={14} /></button
      >
      {#if layouts}
        <button
          type="button"
          title={t('Use this layout on the current page')}
          aria-label={t('Use this layout on the current page')}
          disabled={busy || !template}
          data-template-page-layout={n}
          onclick={() => template && void run(() => layoutFrom(template!, n))}
          ><Icon icon={LayoutTemplate} size={14} /></button
        >
      {/if}
    </div>
  {/snippet}
</TemplateLinkPreview>

<style>
  .switch {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .switch-label {
    flex-shrink: 0;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .choices {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .choice {
    display: flex;
    width: 100%;
    cursor: pointer;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.125rem;
    border-radius: 0.75rem;
    border: 1px solid var(--color-ink-200);
    background-color: var(--color-surface);
    padding: 0.625rem 0.875rem;
    text-align: start;
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .choice.primary {
    border-color: var(--color-brand-600);
    background-color: var(--color-brand-600);
    color: var(--color-on-brand);
  }

  /* destructive: the danger colour on the label and border, never a fill */
  .choice.danger {
    border-color: var(--color-danger-strong);
    color: var(--color-danger);
  }

  .choice:disabled {
    cursor: default;
    opacity: 0.6;
  }

  @media (hover: hover) {
    .choice:not(:disabled):hover {
      background-color: var(--color-ink-50);
    }

    .choice.primary:not(:disabled):hover {
      background-color: var(--color-brand-700);
    }
  }

  .hint {
    font-size: 0.75rem;
    font-weight: 400;
    opacity: 0.8;
  }

  .delete {
    display: flex;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    padding-block: 0.375rem;
    font-size: 0.75rem;
    color: var(--color-ink-500);
  }

  .page-actions {
    display: flex;
    gap: 0.25rem;
  }

  .page-actions button {
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    border: 1px solid var(--color-ink-200);
    background-color: var(--color-surface);
    color: var(--color-ink-600);
  }

  .page-actions button:disabled {
    cursor: default;
    opacity: 0.5;
  }

  @media (hover: hover) {
    .page-actions button:not(:disabled):hover {
      color: var(--color-ink-900);
      background-color: var(--color-ink-100);
    }
  }
</style>
