<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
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
  import Select from '@gladoffice/ui/svelte/Select.svelte'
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

<Dialog {lang} label={t('appPrefsTitle')} class="protect-dialog" {onClose}>
  <div class="fld prefs-field select-field">
    <span>{t('appPrefsUnitsLabel')}</span>
    <Select
      value={unit}
      label={t('appPrefsUnitsLabel')}
      options={MEASUREMENT_UNITS.map((value) => ({ value, label: t(names[value]) }))}
      onchange={(event) => {
        if (isMeasurementUnit(event.currentTarget.value))
          setMeasurementUnit(event.currentTarget.value)
      }}
    />
  </div>
  <div class="gladoffice-dialog-actions">
    <button type="button" class="gladoffice-dialog-primary" onclick={onClose}
      >{t('appClose')}</button
    >
  </div>
</Dialog>
