<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Eye, EyeOff } from 'lucide'
  import type { EmbedElement } from '../../types'
  import { t } from '../../i18n'
  import { embedUi, isPreviewing, previewable } from '../../embed/preview.svelte'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'

  /**
   * The embed toolbar (docs/spec/editors.md, Embeds): Preview loads the content in place
   * for this session; pressing it again goes back to the placeholder.
   */
  let { el }: { el: EmbedElement } = $props()

  const previewing = $derived(isPreviewing(el.id))
</script>

<span class="host" title={el.src ?? el.host}>
  {el.host || t('Embed')}
</span>
<IconBtn
  label={previewing ? t('Stop preview') : t('Preview')}
  data-command={previewing ? 'toolbar.embed.Stop preview' : 'toolbar.embed.Preview'}
  active={previewing}
  disabled={!el.code || !previewable(el.id)}
  onclick={() => (embedUi.previewing = previewing ? null : el.id)}
>
  <Icon icon={previewing ? EyeOff : Eye} size={15} />
</IconBtn>

<style>
  .host {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    padding-inline: 0.25rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }
</style>
