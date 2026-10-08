<script lang="ts">
  import { Editor, t, type ArtboardDocument, type EditorConfig } from '@artboard/editor'
  import {
    TEMPLATE_INDEX,
    categoryLabel,
    loadSearchResources,
    loadTemplate,
  } from '@artboard/templates'
  import { getDoc, saveDoc } from '../lib/docs'
  import { navigate } from '../lib/router.svelte'

  let { docId }: { docId: string } = $props()

  let doc = $state.raw<ArtboardDocument | null>(null)
  let missing = $state(false)

  // another document: the editor of the previous one closes first (flushing its autosave)
  $effect(() => {
    const id = docId
    doc = null
    missing = false
    let cancelled = false
    getDoc(id).then((d) => {
      if (cancelled) return
      if (d) doc = d
      else missing = true
    })
    return () => {
      cancelled = true
    }
  })

  const config: EditorConfig = {
    templates: TEMPLATE_INDEX,
    loadTemplate,
    loadSearchResources,
    categoryLabel,
    onSave: saveDoc,
    onBack: () => navigate('/'),
    onCreateDocument: async (created, { open }) => {
      await saveDoc(created)
      if (open) navigate(`/editor/${created.id}`)
    },
  }
</script>

{#if missing}
  <div class="flex h-screen flex-col items-center justify-center gap-3 text-ink-600">
    <p class="text-lg font-semibold">{t('Design not found')}</p>
    <button
      type="button"
      onclick={() => navigate('/')}
      class="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
    >
      {t('Back to home')}
    </button>
  </div>
{:else if doc}
  <div class="h-screen">
    <Editor {doc} {config} />
  </div>
{:else}
  <div class="flex h-screen items-center justify-center text-ink-400">
    <div class="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600"></div>
  </div>
{/if}
