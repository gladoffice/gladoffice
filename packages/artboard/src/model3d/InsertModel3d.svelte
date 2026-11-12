<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Box } from 'lucide'
  import { t } from '../i18n'
  import { editor } from '../store/editorStore.svelte'
  import { designScale, insertElements } from '../components/actions'
  import { toast } from '../components/overlays.svelte'
  import Icon from '../components/ui/Icon.svelte'
  import { pageHeight } from '../utils/pages'

  /**
   * Insert › 3D model (docs/spec/scene3d-embed.md, Insert and properties): a glb, gltf, obj
   * or stl file; three.js and core load only now.
   */
  let input = $state<HTMLInputElement>()
  let busy = $state(false)

  const add = async (file: File) => {
    busy = true
    try {
      const { model3dFromFile } = await import('./insert')
      const page = { width: editor.doc.width, height: pageHeight(editor.doc, editor.page) }
      insertElements([await model3dFromFile(file, page, designScale())])
    } catch {
      toast(t('Could not import {name}', { name: file.name }))
    } finally {
      busy = false
    }
  }
</script>

<div class="px-3">
  <button
    type="button"
    data-insert-model3d
    disabled={busy}
    onclick={() => input?.click()}
    class="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-ink-200 py-2 text-xs font-semibold text-ink-600 transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-600 disabled:cursor-default disabled:opacity-60"
  >
    <Icon icon={Box} size={16} />
    {t('Insert 3D model')}
  </button>
  <input
    bind:this={input}
    type="file"
    accept=".glb,.gltf,.obj,.stl"
    class="hidden"
    data-model3d-input
    onchange={(e) => {
      const file = e.currentTarget.files?.[0]
      e.currentTarget.value = ''
      if (file) void add(file)
    }}
  />
</div>
