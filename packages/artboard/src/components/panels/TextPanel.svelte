<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import { editor } from '../../store/editorStore.svelte'
  import { ui } from '../uiState.svelte'
  import { t } from '../../i18n'
  import { fontStack } from '@gladoffice/fonts/fallback'
  import { createText } from '../../utils/factory'
  import { ensurePreviewFont } from '@gladoffice/fonts'
  import { designScale, insertElements, textBoxWidth, textSize, visibleCenter } from '../actions'
  import { dragPayload } from './dragData'
  import { slideNumberBox } from '../../footer/footer'
  import { isVideo } from '../../video/model'
  import WordArtGallery from '../pickers/WordArtGallery.svelte'
  import { applyWordArt, wordArtLook } from '../../text/wordArt'
  import { themeOf } from '../../utils/theme'

  /** Text presets + curated font pairings. */
  interface TextPreset {
    id: string
    text: string
    fontSize: number
    /** in a video (docs/spec/video.md, 1, Text sizes) */
    videoSize: number
    fontWeight: number
  }

  const TEXT_PRESETS: TextPreset[] = [
    {
      id: 'heading',
      text: 'Add a heading',
      fontSize: 64,
      videoSize: 192,
      fontWeight: 700,
    },
    {
      id: 'subheading',
      text: 'Add a subheading',
      fontSize: 36,
      videoSize: 144,
      fontWeight: 600,
    },
    {
      id: 'body',
      text: 'Add a little body text',
      fontSize: 18,
      videoSize: 96,
      fontWeight: 400,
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
    const fontSize = textSize(preset.fontSize, preset.videoSize)
    const width = textBoxWidth(600)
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
    const width = textBoxWidth(600)
    const headingSize = textSize(48, 192)
    const bodySize = textSize(20, 96)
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
</script>

<div class="text-panel">
  {#each TEXT_PRESETS as preset (preset.id)}
    <button
      type="button"
      title={t(preset.text)}
      data-command="panel.text.preset.{preset.id}"
      draggable="true"
      ondragstart={(e) => dragPayload({ kind: 'text', props: presetProps(preset) })(e)}
      onclick={() => insertElements([createText(presetProps(preset))], { edit: true })}
      class="card"
    >
      <span class="preview {preset.id}">{t(preset.text)}</span>
    </button>
  {/each}

  <!-- a video has no slide numbers, headers or footers (docs/spec/video.md, 2) -->
  {#if !isVideo(editor.doc)}
    <button
      type="button"
      data-insert-slide-number
      data-command="panel.text.Slide number"
      class="card"
      onclick={() =>
        insertElements([{ ...slideNumberBox(editor.doc, editor.page), name: 'Slide number' }])}
    >
      <span class="card-label">{t('Slide number')}</span>
    </button>
    <button
      type="button"
      data-open-header-footer
      data-command="panel.text.header-footer"
      class="card"
      onclick={() => (ui.dialog = 'footer')}
    >
      <span class="card-label">{t('Header & Footer…')}</span>
    </button>
  {/if}

  <div class="section">
    {t('WordArt')}
  </div>
  <WordArtGallery onPick={addWordArt} commands />

  <div class="section">
    {t('Font combinations')}
  </div>
  <div class="combos">
    {#each FONT_COMBOS as combo (combo.heading)}
      <button
        type="button"
        title="{combo.heading} + {combo.body}"
        onclick={() => addCombo(combo)}
        data-command="panel.text.font-combination"
        class="card"
      >
        <div
          class="combo-heading"
          style:font-family={fontStack(combo.heading)}
          style:font-weight={combo.headingWeight}
        >
          {combo.heading}
        </div>
        <div class="combo-body" style:font-family={fontStack(combo.body)}>
          {combo.body}
        </div>
      </button>
    {/each}
  </div>
</div>

<style>
  .text-panel {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 0.75rem;
  }

  .card-label,
  .preview.body {
    font-size: 0.875rem;
    line-height: calc(1.25 / 0.875);
    color: var(--color-ink-700);
  }

  .section {
    margin-top: 0.5rem;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.025em;
    color: var(--color-ink-400);
    text-transform: uppercase;
  }

  .combos {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .combo-heading {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 1.125rem;
    line-height: 1.375;
    color: var(--color-ink-900);
  }

  .combo-body {
    margin-top: 0.125rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.75rem;
    line-height: calc(1 / 0.75);
    color: var(--color-ink-500);
  }

  .preview.heading {
    font-size: 1.5rem;
    line-height: calc(2 / 1.5);
    font-weight: 700;
    color: var(--color-ink-900);
  }

  .preview.subheading {
    font-size: 1.125rem;
    line-height: calc(1.75 / 1.125);
    font-weight: 600;
    color: var(--color-ink-800);
  }

  .card {
    border-radius: 0.75rem;
    border-style: solid;
    border-width: 1px;
    border-color: var(--color-ink-200);
    padding: 0.75rem;
    text-align: start;
    transition-property:
      color, background-color, border-color, outline-color, text-decoration-color, fill, stroke;
    transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
    transition-duration: 150ms;
  }

  @media (hover: hover) {
    .card:hover {
      border-color: var(--color-brand-400);
      background-color: color-mix(in oklab, var(--color-brand-50) 40%, transparent);
    }
  }
</style>
