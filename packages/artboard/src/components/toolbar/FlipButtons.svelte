<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { FlipHorizontal2, FlipVertical2 } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'

  let { ids, type }: { ids: string[]; type: 'shape' | 'image' } = $props()

  const flip = (axis: 'flipH' | 'flipV') =>
    editor.updateElements(ids, (el) => {
      if (el.type === type) el[axis] = !el[axis]
    })
</script>

<IconBtn
  label={t('Flip horizontally')}
  data-command="toolbar.flip.Flip horizontally"
  onclick={() => flip('flipH')}
>
  <Icon icon={FlipHorizontal2} size={15} />
</IconBtn>
<IconBtn
  label={t('Flip vertically')}
  data-command="toolbar.flip.Flip vertically"
  onclick={() => flip('flipV')}
>
  <Icon icon={FlipVertical2} size={15} />
</IconBtn>
