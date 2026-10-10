<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { MessageSquare } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'

  /**
   * Comments (docs/spec/editors.md): a badge where each comment sits, on the editing
   * canvas only. A click opens the comments pane.
   */
  const comments = $derived(editor.page?.comments ?? [])
</script>

{#each comments as c (c.id)}
  <button
    type="button"
    data-comment-badge={c.id}
    class="absolute flex h-6 w-6 items-center justify-center rounded-md bg-amber-300 text-ink-900 shadow"
    style:left="{c.x}px"
    style:top="{c.y}px"
    style:transform="scale({1 / editor.zoom})"
    style:transform-origin="0 0"
    title={`${c.author}: ${c.text}`}
    aria-label={t('Comments')}
    onpointerdown={(e) => e.stopPropagation()}
    onclick={() => (editor.activePanel = 'comments')}
  >
    <Icon icon={MessageSquare} size={14} />
  </button>
{/each}
