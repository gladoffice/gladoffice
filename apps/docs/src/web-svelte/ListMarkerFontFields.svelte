<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<script lang="ts">
  import type { Editor } from '@tiptap/core'
  import type { Lang } from '@gladoffice/i18n'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { documentFonts, loadGladOfficeFonts } from '../renderer/gladoffice-fonts'
  import { parseUnitValue } from '@gladoffice/ui/units'
  import UnitBox from '@gladoffice/ui/svelte/UnitBox.svelte'
  import FontField from './FontField.svelte'
  let {
    level,
    onChange,
    lang,
    canEdit = true,
    editor,
  }: {
    level: CustomNumberingLevel
    onChange: (patch: Partial<CustomNumberingLevel>) => void
    lang: Lang
    canEdit?: boolean
    /** the dialog's editor: its document's fonts are listed in the picker */
    editor?: Editor
  } = $props()
  const t = (key: StringKey) => translate(lang, key)
</script>

<div class="list-dialog-font">
  <label class="fld"
    ><span>{t('ribbonBulletFont')}</span><span class="list-dialog-fontname"
      ><FontField
        value={level.font ?? ''}
        label={t('ribbonBulletFont')}
        placeholder={t('ribbonAuto')}
        {lang}
        disabled={!canEdit}
        documentFamilies={() => (editor ? documentFonts(editor) : [])}
        onPick={(font) => {
          onChange({ font })
          loadGladOfficeFonts([font])
        }}
      /><button
        type="button"
        class="list-dialog-link"
        disabled={!canEdit || !level.font}
        onclick={() => onChange({ font: undefined })}>{t('ribbonAuto')}</button
      ></span
    ></label
  >
  <label class="fld list-dialog-num"
    ><span>{t('ribbonMarkerSizePt')}</span><UnitBox unit="pt"
      >{#snippet children(unitId)}<input
          type="text"
          inputmode="decimal"
          autocomplete="off"
          placeholder={t('ribbonAuto')}
          aria-describedby={unitId}
          value={level.szHalfPoints ? level.szHalfPoints / 2 : ''}
          oninput={(event) => {
            // an emptied field is Auto; text that is no size yet (`16p`) waits for more
            const text = event.currentTarget.value
            const v = parseUnitValue(text, 'pt')
            if (text.trim() === '') onChange({ szHalfPoints: undefined })
            else if (v !== null && v > 0)
              onChange({ szHalfPoints: Math.round(Math.min(400, v) * 2) })
          }}
        />{/snippet}</UnitBox
    ></label
  >
  <label class="fld list-dialog-num"
    ><span>{t('ribbonMarkerColor')}</span><span class="list-dialog-color"
      ><input
        type="color"
        aria-label={t('ribbonMarkerColor')}
        value={`#${level.color ?? '000000'}`}
        oninput={(event) => onChange({ color: event.currentTarget.value.slice(1).toUpperCase() })}
      /><button
        type="button"
        class="list-dialog-link"
        disabled={!level.color}
        onclick={() => onChange({ color: undefined })}>{t('ribbonAuto')}</button
      ></span
    ></label
  >
  <label class="font-check"
    ><input
      type="checkbox"
      checked={!!level.bold}
      onchange={(event) => onChange({ bold: event.currentTarget.checked || undefined })}
    /><span>{t('ribbonMarkerBold')}</span></label
  >
  <label class="font-check"
    ><input
      type="checkbox"
      checked={!!level.italic}
      onchange={(event) => onChange({ italic: event.currentTarget.checked || undefined })}
    /><span>{t('ribbonMarkerItalic')}</span></label
  >
</div>

<style>
  @media (max-width: 639px) {
    .list-dialog-font {
      grid-template-columns: minmax(0, 1fr);
      min-width: 0;
    }
    .list-dialog-font .fld {
      min-width: 0;
      flex-wrap: wrap;
      gap: 6px;
    }
    .list-dialog-font .fld > span:first-child {
      flex: 1 1 100%;
      min-width: 0;
      overflow-wrap: anywhere;
    }
    .list-dialog-fontname,
    .list-dialog-font .fld > :global(.gladoffice-unit-box),
    .list-dialog-font .fld > input:not([type='color']) {
      flex: 1 1 auto;
      width: 100%;
      min-width: 0;
      max-width: 100%;
    }
    .list-dialog-color {
      min-width: 0;
      max-width: 100%;
      flex-wrap: wrap;
    }
    .list-dialog-color input[type='color'] {
      flex: 0 0 32px;
    }
    .font-check {
      min-width: 0;
      white-space: normal;
      overflow-wrap: anywhere;
    }
  }
</style>
