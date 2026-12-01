<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { MessageSquare } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'

  /**
   * Comments (docs/spec/editors.md): a badge where each comment sits, on the editing
   * canvas only. A click opens the comments pane.
   */
  // a reply sits at its thread's place: no badge of its own
  const comments = $derived((editor.page?.comments ?? []).filter((c) => !c.parent))
</script>

{#each comments as c (c.id)}
  <button
    type="button"
    data-comment-badge={c.id}
    data-command="canvas.comments.Comments"
    class="badge"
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

<style>
  .badge {
    position: absolute;
    display: flex;
    height: 1.5rem;
    width: 1.5rem;
    align-items: center;
    justify-content: center;
    border-radius: 0.375rem;
    background-color: var(--color-note);
    color: var(--color-on-note);
    box-shadow:
      0 1px 3px 0 var(--ab-black-10),
      0 1px 2px -1px var(--ab-black-10);
  }
</style>
