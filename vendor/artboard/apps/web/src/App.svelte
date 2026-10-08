<script lang="ts">
  import { OverlayHost } from '@artboard/editor'
  import DesignsPage from './pages/DesignsPage.svelte'
  import EditorPage from './pages/EditorPage.svelte'
  import HomePage from './pages/HomePage.svelte'
  import TemplatesPage from './pages/TemplatesPage.svelte'
  import { route } from './lib/router.svelte'

  const [section, param, extra] = $derived(route.path.split('/').filter(Boolean))
</script>

{#if section === 'templates' && !extra}
  <TemplatesPage category={param} />
{:else if section === 'designs' && !param}
  <DesignsPage />
{:else if section === 'editor' && param && !extra}
  <EditorPage docId={param} />
{:else}
  <HomePage />
{/if}
<!-- toasts & dialogs for every page, the editor included -->
<OverlayHost />
