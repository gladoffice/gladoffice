<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { Eye, EyeOff } from 'lucide'
  import type { EmbedElement } from '../../types'
  import { t } from '../../i18n'
  import { embedUi } from '../../embed/preview.svelte'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'

  /**
   * The embed toolbar (docs/spec/editors.md, Embeds): Preview loads the content in place
   * for this session; pressing it again goes back to the placeholder.
   */
  let { el }: { el: EmbedElement } = $props()

  const previewing = $derived(embedUi.previewing === el.id)
</script>

<span class="max-w-40 truncate px-1 text-xs text-ink-500" title={el.src ?? el.host}>
  {el.host || t('Embed')}
</span>
<IconBtn
  label={previewing ? t('Stop preview') : t('Preview')}
  active={previewing}
  disabled={!el.code}
  onclick={() => (embedUi.previewing = previewing ? null : el.id)}
>
  <Icon icon={previewing ? EyeOff : Eye} size={15} />
</IconBtn>
