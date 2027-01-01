<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import '@gladoffice/ui/form-controls.css'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { ArrowLeft } from 'lucide'
  import { messageForError } from '../file-kind'
  import type { Tool } from './registry'
  import { t } from './strings'
  import './tools.css'

  /** What every tool stands in: the way back, its name, and the tool itself (docs/spec/tools.md) */
  let { tool }: { tool: Tool } = $props()

  const loaded = $derived(tool.load())
</script>

<section
  class={['tool', 'gladoffice-form', 'wide' in tool && 'wide']}
  aria-labelledby="tool-title"
  data-tool={tool.id}
>
  <a class="tool-back" href="#/tools"><Icon icon={ArrowLeft} size={16} mirrors />{t('title')}</a>
  <h1 id="tool-title" tabindex="-1">{t(`tool_${tool.id}`)}</h1>
  {#await loaded then { default: Body }}
    <Body />
  {:catch error}
    <p class="tool-failure" role="alert">{t('failed', { error: messageForError(error) })}</p>
  {/await}
</section>
