<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { lazyPart } from '@gladoffice/ui/svelte/lazy-part'
  import type { MusicController } from '../controller.svelte'
  import type { Player } from '../player.svelte'

  /**
   * Where the reference recording's strip goes (docs/spec/music/reference.md): the strip and
   * everything it uses load only for a song that has a reference.
   */
  let { controller, player, lang }: { controller: MusicController; player: Player; lang: string } =
    $props()
  const strip = lazyPart(() => import('./ReferenceStrip.svelte'))
</script>

{#if controller.doc.reference && strip.need()}
  <strip.component {controller} {player} {lang} />
{/if}
