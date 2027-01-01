<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ArrowLeft } from 'lucide'
  import type { Snippet } from 'svelte'
  import { t } from './strings'
  import './tools.css'

  /**
   * What every tool and Batch convert stand in: the way back, the name, and the tool itself
   * (docs/spec/tools.md). It stands in a `.tools-page`, which scrolls.
   */
  let {
    id,
    name,
    wide = false,
    children,
  }: { id: string; name: string; wide?: boolean; children: Snippet } = $props()
</script>

<section class={['tool', 'gladoffice-form', { wide }]} aria-labelledby="tool-title" data-tool={id}>
  <a class="tool-back" href="#/tools"><Icon icon={ArrowLeft} size={16} mirrors />{t('title')}</a>
  <h1 id="tool-title" tabindex="-1">{name}</h1>
  {@render children()}
</section>
