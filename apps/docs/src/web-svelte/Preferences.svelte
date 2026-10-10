<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice: migrate measurement preferences to Svelte and reuse the shared modal. -->
<script lang="ts">
  import { onMount } from 'svelte'
  import type { Lang } from '@gladoffice/i18n'
  import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
  import {
    MEASUREMENT_UNITS,
    measurementUnit,
    subscribeMeasurementUnit,
    setMeasurementUnit,
    isMeasurementUnit,
    type MeasurementUnit,
  } from '../renderer/units'
  import Dialog from './Dialog.svelte'
  let { lang, onClose }: { lang: Lang; onClose(): void } = $props()
  let unit = $state(measurementUnit())
  const names: Record<MeasurementUnit, StringKey> = {
    in: 'appUnitInches',
    cm: 'appUnitCentimeters',
    mm: 'appUnitMillimeters',
    pt: 'appUnitPoints',
    pi: 'appUnitPicas',
  }
  const t = (key: StringKey) => translate(lang, key)
  onMount(() => subscribeMeasurementUnit(() => (unit = measurementUnit())))
</script>

<Dialog label={t('appPrefsTitle')} class="protect-dialog" {onClose}>
  <label class="fld prefs-field"
    ><span>{t('appPrefsUnitsLabel')}</span>
    <select
      value={unit}
      aria-label={t('appPrefsUnitsLabel')}
      onchange={(event) => {
        if (isMeasurementUnit(event.currentTarget.value))
          setMeasurementUnit(event.currentTarget.value)
      }}
    >
      {#each MEASUREMENT_UNITS as value (value)}<option {value}>{t(names[value])}</option>{/each}
    </select>
  </label>
  <div class="modal-actions">
    <button type="button" class="btn-primary" onclick={onClose}>{t('appClose')}</button>
  </div>
</Dialog>
