<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SquareDashedText } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { TextElement } from '../../types'
  import { t } from '../../i18n'
  import Icon from '../ui/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Switch from '../ui/Switch.svelte'
  import { fitHeightToText } from '../canvas/textResize'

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

  /** PowerPoint's margins, set in points (2 px a point) */
  const SIDES = [
    { key: 'l', label: 'Left margin' },
    { key: 'r', label: 'Right margin' },
    { key: 't', label: 'Top margin' },
    { key: 'b', label: 'Bottom margin' },
  ] as const
  const insets = $derived(tx.insets ?? { l: 0, t: 0, r: 0, b: 0 })

  function setInset(side: 'l' | 't' | 'r' | 'b', pt: number) {
    update((el) => {
      const next = { ...(el.insets ?? { l: 0, t: 0, r: 0, b: 0 }), [side]: Math.max(0, pt * 2) }
      if (next.l || next.t || next.r || next.b) el.insets = next
      else delete el.insets
    })
  }

  function setAutofit(value: Autofit) {
    update((el) => {
      if (value === 'resize') return fitHeightToText(el)
      el.autoHeight = false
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
      <span class="mt-2 font-semibold text-ink-500">{t('Margins')}</span>
      <div class="grid grid-cols-2 gap-1.5">
        {#each SIDES as side (side.key)}
          <div class="flex flex-col gap-0.5" data-inset={side.key}>
            <span class="text-ink-400">{t(side.label)}</span>
            <NumberField
              value={insets[side.key] / 2}
              min={0}
              max={500}
              step={0.5}
              width={44}
              suffix="pt"
              onCommit={(v) => setInset(side.key, v)}
            />
          </div>
        {/each}
      </div>
      <div class="mt-2 flex items-center justify-between text-ink-700" data-wrap-text>
        <span>{t('Wrap text in shape')}</span>
        <Switch
          on={tx.wrap !== false}
          label={t('Wrap text in shape')}
          onChange={(on) =>
            update((el) => {
              if (on) delete el.wrap
              else el.wrap = false
            })}
        />
      </div>
    </div>
  {/snippet}
</Popover>
