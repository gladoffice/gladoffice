<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { BookmarkPlus, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import { toast } from '../overlays.svelte'
  import Icon from '../ui/Icon.svelte'
  import TemplateTile from './TemplateTile.svelte'
  import {
    deleteMyTemplate,
    loadMyTemplates,
    myTemplates,
    saveMyTemplate,
    templateFromDeck,
  } from './myTemplates.svelte'

  /**
   * My templates (docs/spec/editors.md): the deck's style saved, and the saved ones, drawn
   * with the page's content when the panel's preview switch says so.
   */
  let { withContent = false }: { withContent?: boolean } = $props()
  const { storage } = getEditorConfig()
  let name = $state('')

  $effect(() => {
    void loadMyTemplates(storage)
  })

  const save = async () => {
    const template = await saveMyTemplate(storage, templateFromDeck(editor.documentNow, name))
    name = ''
    toast(t('Saved as a template: {name}', { name: template.name }))
  }
</script>

<section class="border-b border-ink-100 px-3 pb-3 pt-1" data-my-templates>
  <div class="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
    {t('My templates')}
  </div>
  <div class="flex gap-1.5">
    <input
      type="text"
      bind:value={name}
      placeholder={editor.doc.name}
      aria-label={t('Template name')}
      class="min-w-0 flex-1 rounded-lg border border-ink-200 bg-surface px-2 py-1 text-xs text-ink-700 outline-none focus:border-brand-400"
    />
    <button
      type="button"
      aria-label={t('Save as template')}
      title={t('Save this presentation’s design as one of your templates')}
      disabled={!!editor.masterView}
      onclick={() => void save()}
      class="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-ink-200 px-2 text-xs font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-50"
    >
      <Icon icon={BookmarkPlus} size={13} />
      {t('Save')}
    </button>
  </div>
  {#if myTemplates.list.length}
    <div class="mt-2 grid grid-cols-[repeat(auto-fill,minmax(120px,1fr))] gap-2">
      {#each myTemplates.list as template (template.id)}
        <div class="group/my relative min-w-0" data-my-template={template.id}>
          <TemplateTile meta={template} {template} {withContent} />
          <button
            type="button"
            aria-label={t('Delete template')}
            title={t('Delete template')}
            onclick={() => void deleteMyTemplate(storage, template.id)}
            class="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-surface/90 text-ink-500 opacity-100 shadow transition-opacity sm:opacity-0 hover:text-ink-900 focus:opacity-100 group-hover/my:opacity-100"
          >
            <Icon icon={X} size={12} />
          </button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="mt-2 text-[11px] leading-relaxed text-ink-400">
      {t('Save this presentation’s design to reuse it in other presentations.')}
    </p>
  {/if}
</section>
