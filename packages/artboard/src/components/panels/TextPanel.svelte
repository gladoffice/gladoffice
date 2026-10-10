<!-- SPDX-License-Identifier: Apache-2.0 — From artboard (same author as GladOffice); see NOTICE. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'
  import { t } from '../../i18n'
  import { createText } from '../../utils/factory'
  import { ensurePreviewFont } from '../../fonts/loader'
  import { designScale, insertElements, visibleCenter } from '../actions'
  import { dragPayload } from './dragData'
  import WordArtGallery from '../pickers/WordArtGallery.svelte'
  import { applyWordArt, wordArtLook } from '../../text/wordArt'
  import { themeOf } from '../../utils/theme'

  /** Text presets + curated font pairings. */
  interface TextPreset {
    id: string
    text: string
    fontSize: number
    fontWeight: number
    previewClass: string
  }

  const TEXT_PRESETS: TextPreset[] = [
    {
      id: 'heading',
      text: 'Add a heading',
      fontSize: 64,
      fontWeight: 700,
      previewClass: 'text-2xl font-bold text-ink-900',
    },
    {
      id: 'subheading',
      text: 'Add a subheading',
      fontSize: 36,
      fontWeight: 600,
      previewClass: 'text-lg font-semibold text-ink-800',
    },
    {
      id: 'body',
      text: 'Add a little body text',
      fontSize: 18,
      fontWeight: 400,
      previewClass: 'text-sm text-ink-700',
    },
  ]

  const FONT_COMBOS = [
    { heading: 'Playfair Display', headingWeight: 700, body: 'Inter' },
    { heading: 'Bebas Neue', headingWeight: 400, body: 'Open Sans' },
    { heading: 'Space Grotesk', headingWeight: 700, body: 'Work Sans' },
    { heading: 'Abril Fatface', headingWeight: 400, body: 'Lato' },
    { heading: 'DM Serif Display', headingWeight: 400, body: 'Sora' },
    { heading: 'Caveat', headingWeight: 700, body: 'Montserrat' },
  ]
  type FontCombo = (typeof FONT_COMBOS)[number]

  for (const combo of FONT_COMBOS) {
    ensurePreviewFont(combo.heading)
    ensurePreviewFont(combo.body)
  }

  const presetProps = (preset: TextPreset) => {
    const { doc } = editor
    const fontSize = Math.round(preset.fontSize * designScale())
    const width = Math.round(Math.min(600 * designScale(), doc.width * 0.7))
    const height = Math.round(fontSize * 1.25)
    return {
      text: t(preset.text),
      fontSize,
      fontWeight: preset.fontWeight,
      width,
      height,
      x: Math.round((doc.width - width) / 2),
      y: Math.round(visibleCenter().y - height / 2),
    }
  }

  const addCombo = (combo: FontCombo) => {
    const k = designScale()
    const width = Math.round(Math.min(600 * k, editor.doc.width * 0.7))
    const headingSize = Math.round(48 * k)
    const bodySize = Math.round(20 * k)
    const headingH = Math.round(headingSize * 1.15)
    const bodyH = Math.round(bodySize * 1.4)
    const gap = Math.round(14 * k)
    insertElements([
      createText({
        text: t('Add a heading'),
        fontFamily: combo.heading,
        fontSize: headingSize,
        fontWeight: combo.headingWeight,
        lineHeight: 1.15,
        align: 'center',
        width,
        height: headingH,
        x: 0,
        y: 0,
      }),
      createText({
        text: t('Add a supporting line of body text'),
        fontFamily: combo.body,
        fontSize: bodySize,
        fontWeight: 400,
        lineHeight: 1.4,
        align: 'center',
        width,
        height: bodyH,
        x: 0,
        y: headingH + gap,
      }),
    ])
  }

  /** Insert › WordArt: a large text box in the chosen style, ready to type over */
  const addWordArt = (index: number) => {
    const k = designScale()
    const theme = themeOf(editor.doc)
    const fontSize = Math.round(80 * k)
    const width = Math.round(Math.min(900 * k, editor.doc.width * 0.8))
    const height = Math.round(fontSize * 1.25)
    const el = createText({
      text: t('Your text here'),
      fontFamily: theme.fonts.major,
      fontSize,
      fontWeight: 700,
      align: 'center',
      width,
      height,
      x: Math.round((editor.doc.width - width) / 2),
      y: Math.round(visibleCenter().y - height / 2),
    })
    applyWordArt(el, wordArtLook(index, theme, fontSize))
    insertElements([el], { edit: true })
  }

  const CARD =
    'rounded-xl border border-ink-200 p-3 text-left transition-colors hover:border-brand-400 hover:bg-brand-50/40'
</script>

<div class="flex flex-col gap-2 p-3">
  {#each TEXT_PRESETS as preset (preset.id)}
    <button
      type="button"
      title={t(preset.text)}
      draggable="true"
      ondragstart={(e) => dragPayload({ kind: 'text', props: presetProps(preset) })(e)}
      onclick={() => insertElements([createText(presetProps(preset))], { edit: true })}
      class={CARD}
    >
      <span class={preset.previewClass}>{t(preset.text)}</span>
    </button>
  {/each}

  <button
    type="button"
    data-insert-slide-number
    class={CARD}
    onclick={() => {
      const k = designScale()
      const fontSize = Math.round(24 * k)
      insertElements([
        {
          ...createText({
            text: '#',
            fontSize,
            align: 'right',
            width: Math.round(120 * k),
            height: Math.round(fontSize * 1.4),
            x: editor.doc.width - Math.round(160 * k),
            y: editor.doc.height - Math.round(70 * k),
          }),
          field: 'slide-number',
          name: t('Slide number'),
        },
      ])
    }}
  >
    <span class="text-sm text-ink-700">{t('Slide number')}</span>
  </button>
  <button type="button" data-open-header-footer class={CARD} onclick={() => (ui.dialog = 'footer')}>
    <span class="text-sm text-ink-700">{t('Header & Footer…')}</span>
  </button>

  <div class="mt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
    {t('WordArt')}
  </div>
  <WordArtGallery onPick={addWordArt} />

  <div class="mt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-400">
    {t('Font combinations')}
  </div>
  <div class="flex flex-col gap-2">
    {#each FONT_COMBOS as combo (combo.heading)}
      <button
        type="button"
        title="{combo.heading} + {combo.body}"
        onclick={() => addCombo(combo)}
        class={CARD}
      >
        <div
          class="truncate text-lg leading-snug text-ink-900"
          style:font-family="'{combo.heading}', sans-serif"
          style:font-weight={combo.headingWeight}
        >
          {combo.heading}
        </div>
        <div
          class="mt-0.5 truncate text-xs text-ink-500"
          style:font-family="'{combo.body}', sans-serif"
        >
          {combo.body}
        </div>
      </button>
    {/each}
  </div>
</div>
