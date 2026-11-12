<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- Modified by GladOffice. -->
<!-- Insert > Recommended Charts: ranked suggestions, each with a mini preview
     sketched from the selection; one click inserts. -->
<script lang="ts">
  import { trustedHtml } from '@gladoffice/platform/trusted-types'
  import type {
    ChartRecommendations,
    RecommendedKind,
  } from '@gladoffice/xlsx-gateway/domain/chart-recommend'
  import { chartPreviewSvg } from '../chart-preview'
  import { getChrome } from '../context'
  import type { SheetsKey } from '../i18n'
  import Dialog from './Dialog.svelte'

  let { recommendations }: { recommendations: ChartRecommendations } = $props()

  const KIND_LABEL: Record<RecommendedKind, SheetsKey> = {
    column: 'appChartColumn',
    bar: 'appChartBar',
    line: 'appChartLine',
    area: 'appChartTypeArea',
    pie: 'appChartPie',
    doughnut: 'appChartDoughnut',
    scatter: 'appChartScatter',
    radar: 'appChartRadar',
    combo: 'appChartCombo',
  }
  const REASON_LABEL: Record<ChartRecommendations['items'][number]['reason'], SheetsKey> = {
    time: 'dlgRecoReasonTime',
    proportion: 'dlgRecoReasonProportion',
    correlation: 'dlgRecoReasonCorrelation',
    comparison: 'dlgRecoReasonComparison',
    manyPoints: 'dlgRecoReasonManyPoints',
    longLabels: 'dlgRecoReasonLongLabels',
    mixedScales: 'dlgRecoReasonMixedScales',
  }
  const chrome = getChrome()
  const t = $derived(chrome.t)
</script>

<Dialog
  label={t('dlgRecoTitle')}
  className="recommended-charts-dialog"
  onClose={chrome.closeDialog}
>
  <header>{t('dlgRecoTitle')}</header>
  <section class="dialog-body">
    <p class="dialog-note">{t('dlgRecoNote')}</p>
    <div class="recommended-charts-grid">
      {#each recommendations.items as item (item.kind)}
        <button
          type="button"
          onclick={() => {
            chrome.actions.insertChart(item.kind)
            chrome.closeDialog()
          }}
        >
          {@html trustedHtml(chartPreviewSvg(item.kind, recommendations.parsed))}
          <strong>{t(KIND_LABEL[item.kind])}</strong>
          <span>{t(REASON_LABEL[item.reason])}</span>
        </button>
      {/each}
    </div>
  </section>
  <div class="dialog-actions">
    <button class="secondary" onclick={chrome.closeDialog}>{t('dlgClose')}</button>
  </div>
</Dialog>
