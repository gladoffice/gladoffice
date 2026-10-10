<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SquareDashedText } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { TextElement } from '../../types'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import Popover from '../ui/Popover.svelte'

  /** PowerPoint's Format Shape › Text Options › Text Box (docs/spec/editors.md) */
  let { els, ids }: { els: TextElement[]; ids: string[] } = $props()

  type Autofit = 'none' | 'shrink' | 'resize'
  const AUTOFIT: { value: Autofit; label: string }[] = [
    { value: 'none', label: 'Do not Autofit' },
    { value: 'shrink', label: 'Shrink text on overflow' },
    { value: 'resize', label: 'Resize shape to fit text' },
  ]

  const tx = $derived(els[0]!)
  const autofit = $derived<Autofit>(
    tx.autofit === 'shrink' ? 'shrink' : tx.autoHeight === false ? 'none' : 'resize',
  )

  const update = (fn: (el: TextElement) => void) =>
    editor.updateElements(ids, (el) => {
      if (el.type === 'text') fn(el)
    })

  function setAutofit(value: Autofit) {
    update((el) => {
      el.autoHeight = value === 'resize'
      if (value === 'shrink') el.autofit = 'shrink'
      else {
        delete el.autofit
        delete el.fontScale
        delete el.lnSpcReduction
      }
    })
  }
</script>

<Popover width={232}>
  {#snippet trigger(open)}
    <IconBtn label={t('Text box options')} active={open}>
      <Icon icon={SquareDashedText} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="flex flex-col gap-1 p-3 text-xs" data-text-box-options>
      <span class="font-semibold text-ink-500">{t('Autofit')}</span>
      {#each AUTOFIT as o (o.value)}
        <label class="flex items-center gap-2 py-0.5 text-ink-700">
          <input
            type="radio"
            name="autofit"
            data-autofit={o.value}
            checked={autofit === o.value}
            onchange={() => setAutofit(o.value)}
          />
          {t(o.label)}
        </label>
      {/each}
    </div>
  {/snippet}
</Popover>
