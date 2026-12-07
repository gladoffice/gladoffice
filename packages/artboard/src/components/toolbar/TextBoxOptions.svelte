<!-- SPDX-License-Identifier: Apache-2.0 -->
<script lang="ts">
  import { SquareDashedText } from 'lucide'
  import { editor } from '../../store/editorStore.svelte'
  import type { TextElement } from '../../types'
  import { t } from '../../i18n'
  import Icon from '@gladoffice/ui/svelte/Icon.svelte'
  import IconBtn from '../ui/IconBtn.svelte'
  import NumberField from '../ui/NumberField.svelte'
  import Popover from '../ui/Popover.svelte'
  import Switch from '../ui/Switch.svelte'
  import { fitHeightToText } from '../canvas/textResize'
  import { resolveKind } from '../../export/html/kind'
  import { parseTextLength, textLengthPx, textLengthShown, textUnit } from '../../utils/fontSteps'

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

  /** PowerPoint's margins, stored in px: set in points in a deck (2 px a point), in px
   *  elsewhere (design-slides-more.md, Units in the fields) */
  const deck = $derived(resolveKind(editor.doc) === 'deck')
  const SIDES = [
    { key: 'l', label: 'Left margin' },
    { key: 'r', label: 'Right margin' },
    { key: 't', label: 'Top margin' },
    { key: 'b', label: 'Bottom margin' },
  ] as const
  const insets = $derived(tx.insets ?? { l: 0, t: 0, r: 0, b: 0 })

  function setInset(side: 'l' | 't' | 'r' | 'b', value: number) {
    update((el) => {
      const px = Math.max(0, textLengthPx(value, deck))
      const next = { ...(el.insets ?? { l: 0, t: 0, r: 0, b: 0 }), [side]: px }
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
    <IconBtn
      label={t('Text box options')}
      data-command="toolbar.textbox.Text box options"
      active={open}
    >
      <Icon icon={SquareDashedText} size={15} />
    </IconBtn>
  {/snippet}
  {#snippet children()}
    <div class="panel" data-text-box-options>
      <span class="heading">{t('Autofit')}</span>
      {#each AUTOFIT as o (o.value)}
        <label class="autofit">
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
      <span class="margins-heading">{t('Margins')}</span>
      <div class="margins">
        {#each SIDES as side (side.key)}
          <div class="margin" data-inset={side.key}>
            <span class="margin-label">{t(side.label)}</span>
            <NumberField
              value={textLengthShown(insets[side.key], deck)}
              min={0}
              max={textLengthShown(1000, deck)}
              step={deck ? 0.5 : 1}
              unit={textUnit(deck)}
              parse={(text) => parseTextLength(text, deck)}
              width={36}
              onCommit={(v) => setInset(side.key, v)}
            />
          </div>
        {/each}
      </div>
      <div class="wrap" data-wrap-text>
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

<style>
  .panel {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    padding: 0.75rem;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
  }

  .heading {
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .autofit {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding-block: 0.125rem;
    color: var(--color-ink-700);
  }

  .margins-heading {
    margin-top: 0.5rem;
    font-weight: 600;
    color: var(--color-ink-500);
  }

  .margins {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.375rem;
  }

  .margin {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
  }

  .margin-label {
    color: var(--color-ink-400);
  }

  .wrap {
    margin-top: 0.5rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    color: var(--color-ink-700);
  }
</style>
