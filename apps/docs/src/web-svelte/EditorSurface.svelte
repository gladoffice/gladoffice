<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Editor } from '@tiptap/core'

  /** Mounts the controller's editor here; the controller owns its host binding and destruction. */
  let { editor }: { editor: Editor } = $props()

  let element: HTMLDivElement
  onMount(() => {
    editor.unmount()
    editor.mount(element)
    return () => editor.unmount()
  })
</script>

<div class="docs-editor-surface" bind:this={element}></div>
