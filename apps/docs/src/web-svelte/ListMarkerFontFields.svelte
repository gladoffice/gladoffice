<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: render marker fonts in Svelte using the shared local-font cache; fit phone fields. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import type { CustomNumberingLevel } from '@gladoffice/docx-engine'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import { fontFamiliesFor } from '@gladoffice/docs-core/font-list'
  import { cachedSystemFontFamilies, loadSystemFontFamilies } from '../renderer/system-font-cache'
  import Dropdown from './DialogDropdown.svelte'
  let {
    level,
    onChange,
    lang,
    canEdit = true,
  }: {
    level: CustomNumberingLevel
    onChange: (patch: Partial<CustomNumberingLevel>) => void
    lang: Lang
    canEdit?: boolean
  } = $props()
  let systemFamilies = $state(cachedSystemFontFamilies())
  let disposed = false
  onMount(() => () => {
    disposed = true
  })
  const t = (key: StringKey) => translate(lang, key)
  const fontOptions = $derived.by(() => {
    const names = new Set([...fontFamiliesFor(lang), ...systemFamilies])
    if (level.font) names.add(level.font)
    return [
      { value: '', label: t('ribbonAuto') },
      ...[...names].map((font) => ({ value: font, label: font })),
    ]
  })
  function load() {
    if (!canEdit || disposed) return
    void loadSystemFontFamilies().then((fonts) => {
      if (!disposed && canEdit) systemFamilies = fonts
    })
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="list-dialog-font" onmousedown={load} onkeydown={load}>
  <label class="fld"
    ><span>{t('ribbonBulletFont')}</span><span class="list-dialog-fontname"
      ><Dropdown
        value={level.font ?? ''}
        ariaLabel={t('ribbonBulletFont')}
        options={fontOptions}
        onPick={(font) => onChange({ font: font || undefined })}
      /></span
    ></label
  >
  <label class="fld list-dialog-num"
    ><span>{t('ribbonMarkerSizePt')}</span><input
      type="number"
      min={1}
      max={400}
      step={0.5}
      placeholder={t('ribbonAuto')}
      value={level.szHalfPoints ? level.szHalfPoints / 2 : ''}
      oninput={(event) => {
        const v = parseFloat(event.currentTarget.value)
        onChange({ szHalfPoints: Number.isFinite(v) && v > 0 ? Math.round(v * 2) : undefined })
      }}
    /></label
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
