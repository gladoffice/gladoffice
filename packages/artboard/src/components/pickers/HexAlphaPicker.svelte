<!-- SPDX-License-Identifier: Apache-2.0 — From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md. -->
<script lang="ts">
  import HsvPicker from '@gladoffice/ui/svelte/HsvPicker.svelte'
  import { formatColor } from '../../utils/color'
  import { t } from '../../i18n'

  /** The suite's colour square, hue and opacity bars with this editor's labels, in #rrggbb(aa). */
  let {
    color,
    onChange,
    height,
  }: { color: string; onChange: (hex: string) => void; height: number } = $props()
</script>

<HsvPicker
  {color}
  {height}
  labels={{
    area: t('Color'),
    areaText: (s, v) => t('Saturation {s}%, brightness {v}%', { s, v }),
    hue: t('Hue'),
    alpha: t('Opacity'),
  }}
  onChange={(c) => onChange(formatColor({ ...c, a: Math.round(c.a * 100) / 100 }))}
/>
