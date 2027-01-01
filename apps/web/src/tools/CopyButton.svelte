<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Copies a result, and says for a moment whether it did. Off while there is nothing to copy. -->
<script lang="ts">
  import { Check, Copy } from 'lucide'
  import { copyText } from '@gladoffice/platform/error-report'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import { t } from './strings'

  interface Props {
    text: string
    /** what it copies, where a tool has more than one button */
    label?: string
  }
  let { text, label = t('copy') }: Props = $props()

  let said = $state<'copied' | 'notCopied'>()
  let timer: ReturnType<typeof setTimeout> | undefined
  $effect(() => () => clearTimeout(timer))

  async function copy() {
    clearTimeout(timer)
    said = (await copyText(text)) ? 'copied' : 'notCopied'
    timer = setTimeout(() => (said = undefined), 2000)
  }
</script>

<button
  type="button"
  class="tool-button quiet icon"
  aria-label={label}
  title={said ? t(said) : label}
  disabled={!text}
  onclick={copy}><Icon icon={said === 'copied' ? Check : Copy} size={18} /></button
>
<span class="visually-hidden" role="status">{said ? t(said) : ''}</span>
