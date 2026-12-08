<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Box, Library } from 'lucide'
  import { t } from '../i18n'
  import { editor } from '../store/editorStore.svelte'
  import { designScale, insertElements } from '../components/actions'
  import { toast } from '../components/overlays.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { pageHeight } from '../utils/pages'
  import { model3dHost } from './host'

  /**
   * Insert › 3D model (docs/spec/scene3d-embed.md, Insert and properties): a glb, gltf, obj
   * or stl file, or a model from the host's library; three.js and core load only now.
   */
  const pickLibraryModel = model3dHost.pickLibraryModel
  let input = $state<HTMLInputElement>()
  let busy = $state(false)

  const add = async (file: File | (() => Promise<File | null>)) => {
    busy = true
    try {
      if (typeof file === 'function') {
        const picked = await file().catch(() => null)
        if (!picked) return
        file = picked
      }
      const { model3dFromFile } = await import('./insert')
      const page = { width: editor.doc.width, height: pageHeight(editor.doc, editor.page) }
      insertElements([await model3dFromFile(file, page, designScale())])
    } catch {
      toast(t('Could not import {name}', { name: (file as File).name }))
    } finally {
      busy = false
    }
  }
</script>

<div class="insert-model3d">
  <button
    type="button"
    data-insert-model3d
    data-command="panel.elements.Insert 3D model"
    disabled={busy}
    onclick={() => input?.click()}
    class="insert"
  >
    <Icon icon={Box} size={16} />
    {t('Insert 3D model')}
  </button>
  {#if pickLibraryModel}
    <button
      type="button"
      data-insert-model3d-library
      data-command="panel.elements.From the model library"
      disabled={busy}
      onclick={() =>
        add(async () => {
          const picked = await pickLibraryModel()
          return picked && new File([picked.bytes.slice()], picked.name)
        })}
      class="insert library"
    >
      <Icon icon={Library} size={16} />
      {t('From the model library')}
    </button>
  {/if}
  <input
    bind:this={input}
    type="file"
    accept=".glb,.gltf,.obj,.stl"
    class="file-input"
    data-model3d-input
    onchange={(e) => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file) void add(file)
    }}
  />
</div>

<style>
  .insert-model3d {
    padding-inline: 0.75rem;
  }

  .insert {
    display: flex;
    width: 100%;
    cursor: pointer;
    align-items: center;
    justify-content: center;
    gap: 0.5rem;
    border-radius: 0.5rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding-block: 0.5rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    font-weight: 600;
    color: var(--color-ink-600);
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .insert:hover {
      border-color: var(--color-brand-300);
      color: var(--color-brand-600);
      background-color: var(--color-brand-50);
    }
  }

  .library {
    margin-top: 0.5rem;
  }

  .file-input {
    display: none;
  }
</style>
