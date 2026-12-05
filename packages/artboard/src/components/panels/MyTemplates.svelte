<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { BookmarkPlus, FolderOpen, X } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import { getEditorConfig } from '../config'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import TemplateTile from './TemplateTile.svelte'
  import { pickFile } from '../../export/images'
  import {
    applyTemplateFile,
    deleteMyTemplate,
    loadMyTemplates,
    myTemplates,
    saveAsTemplate,
  } from './myTemplates.svelte'

  /**
   * My templates (docs/spec/editors/design-slides-more.md): the deck's style saved (a file
   * and a browser copy), a template file opened, and the saved ones, drawn with the page's
   * content when the panel's preview switch says so.
   */
  let { withContent = false }: { withContent?: boolean } = $props()
  const config = getEditorConfig()
  const { storage } = config
  let name = $state('')

  $effect(() => {
    void loadMyTemplates(storage)
  })

  const save = () => {
    const typed = name
    name = ''
    void saveAsTemplate(config, editor.documentNow, typed)
  }

  const open = async () => {
    const file = await pickFile('.glad')
    if (file) await applyTemplateFile(storage, file, config.onCreateDocument)
  }
</script>

<section class="my-templates" data-my-templates>
  <div class="heading">
    {t('My templates')}
  </div>
  <div class="save-row">
    <input
      type="text"
      bind:value={name}
      placeholder={editor.doc.name}
      aria-label={t('Template name')}
      data-command="panel.templates.Template name"
      class="name"
    />
    <button
      type="button"
      aria-label={t('Save as template')}
      title={t('Save this presentation’s design as one of your templates')}
      disabled={!!editor.masterView}
      onclick={save}
      data-command="panel.templates.Save as template"
      class="save"
    >
      <Icon icon={BookmarkPlus} size={13} />
      {t('Save')}
    </button>
  </div>
  <button
    type="button"
    disabled={!!editor.masterView}
    onclick={() => void open()}
    class="save open"
    data-command="panel.templates.openFile"
  >
    <Icon icon={FolderOpen} size={13} />
    {t('Open template file…')}
  </button>
  {#if !config.desktop}
    <p class="hint" data-my-templates-note>
      {t('Kept in this browser. Save also writes a template file.')}
    </p>
  {/if}
  {#if myTemplates.list.length}
    <div class="templates">
      {#each myTemplates.list as template (template.id)}
        <div class="template" data-my-template={template.id}>
          <!-- the × at the preview picture's top-right corner (design-slides-more.md) -->
          <TemplateTile meta={template} {template} {withContent}>
            {#snippet corner()}
              <button
                type="button"
                aria-label={t('Delete template')}
                data-command="panel.templates.Delete template"
                title={t('Delete template')}
                onclick={() => void deleteMyTemplate(storage, template.id)}
                class="delete"
              >
                <Icon icon={X} size={12} />
              </button>
            {/snippet}
          </TemplateTile>
        </div>
      {/each}
    </div>
  {:else}
    <p class="empty">
      {t('Save this presentation’s design to reuse it in other presentations.')}
    </p>
  {/if}
</section>

<style>
  .my-templates {
    border-bottom-style: solid;
    border-bottom-width: 1px;
    border-color: var(--color-ink-100);
    padding-inline: 0.75rem;
    padding-top: 0.25rem;
    padding-bottom: 0.75rem;
  }

  .heading {
    margin-bottom: 0.375rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .save-row {
    display: flex;
    gap: 0.375rem;
  }

  .name {
    min-width: 0;
    flex: 1;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    background-color: var(--color-surface);
    padding-inline: 0.5rem;
    padding-block: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-700);
    outline-style: none;
  }

  .name:focus {
    border-color: var(--color-brand-400);
  }

  .save {
    display: flex;
    height: 1.75rem;
    flex-shrink: 0;
    align-items: center;
    gap: 0.25rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-inline: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-700);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .save:hover {
      background-color: var(--color-ink-50);
    }
  }

  .open {
    margin-top: 0.375rem;
    width: 100%;
    justify-content: center;
  }

  .hint {
    margin-top: 0.375rem;
  }

  .templates {
    margin-top: 0.5rem;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
    gap: 0.5rem;
  }

  .template {
    position: relative;
    min-width: 0;
  }

  .delete {
    position: absolute;
    top: 0.25rem;
    right: 0.25rem;
    display: flex;
    height: 1.25rem;
    width: 1.25rem;
    align-items: center;
    justify-content: center;
    border-radius: calc(infinity * 1px);
    background-color: color-mix(in oklab, var(--color-surface) 90%, transparent);
    color: var(--color-ink-500);
    opacity: 100%;
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
    transition-property: opacity;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (width >= 40rem) {
    .delete {
      opacity: 0%;
    }
  }

  @media (hover: hover) {
    .delete:hover {
      color: var(--color-ink-900);
    }
  }

  @media (width >= 40rem) {
    .delete:focus {
      opacity: 100%;
    }
  }

  /* shown on hover of its template (wide windows; always shown on phones) */
  @media (hover: hover) and (width >= 40rem) {
    .template:hover .delete {
      opacity: 100%;
    }
  }

  .empty {
    margin-top: 0.5rem;
  }

  .hint,
  .empty {
    font-size: 11px;
    line-height: 1.625;
    color: var(--color-ink-400);
  }
</style>
