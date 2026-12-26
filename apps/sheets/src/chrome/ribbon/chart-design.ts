// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
// The Chart Design tab of the ribbon and its chart element options (../commands.ts).
import type { MenuOption } from '@gladoffice/ui/svelte/menu'
import { canTranspose } from '@gladoffice/xlsx-gateway/glad/chart-values'
import type { ChromeKey } from '../i18n'
import { type RibbonContext, type RibbonTab, check, options, large, largeMenu } from './model'
import { LEGEND_LABELS } from './layout-to-view'

// ---- Chart Design (contextual) --------------------------------------------------

const CHART_TYPES: readonly (readonly [string, ChromeKey])[] = [
  ['column', 'appChartColumn'],
  ['bar', 'appChartBar'],
  ['line', 'appChartLine'],
  ['area', 'appChartTypeArea'],
  ['pie', 'appChartPie'],
  ['doughnut', 'appChartDoughnut'],
]

const canEditChart = (c: RibbonContext): boolean => c.s.selectedChart?.canEdit === true

export const CHART_DESIGN: RibbonTab = {
  id: 'Chart Design',
  label: 'appTabChartDesign',
  contextual: (s) => s.selectedChart !== null,
  groups: () => [
    {
      label: 'appGroupChartLayouts',
      items: [
        largeMenu('appAddChartElement', '📊', 'appAddChartElementTitle', chartElementOptions, {
          disabled: (c) => !canEditChart(c),
          disabledDetail: 'appSelectEditableChart',
        }),
        largeMenu(
          'appQuickLayout',
          '▦',
          'appQuickLayoutTitle',
          (c) => {
            const labels = c.t(
              c.s.selectedChart?.isPie ? 'appLayoutLabelsNamePct' : 'appLayoutLabelsValue',
            )
            return [
              { value: 'chart-layout:1', label: c.t('appLayout1', { labels }) },
              { value: 'chart-layout:2', label: c.t('appLayout2', { labels }) },
              { value: 'chart-layout:3', label: c.t('appLayout3') },
              { value: 'chart-layout:4', label: c.t('appLayout4', { labels }) },
            ]
          },
          {
            values: true,
            disabled: (c) => !canEditChart(c),
            disabledDetail: 'appSelectEditableChart',
          },
        ),
        largeMenu(
          'appChangeColors',
          '🎨',
          (c) => c.t(c.s.selectedChart?.isPie ? 'appRecolorSlices' : 'appRecolorSeries'),
          (c) =>
            options(c, [
              ['chart-colors:office', 'appColorsOffice'],
              ['chart-colors:blue', 'appColorsBlue'],
              ['chart-colors:green', 'appColorsGreen'],
              ['chart-colors:warm', 'appColorsWarm'],
              ['chart-colors:gray', 'appColorsGray'],
            ]),
          {
            values: true,
            disabled: (c) => {
              const chart = c.s.selectedChart
              const count = (chart?.isPie ? chart.categoryCount : chart?.seriesCount) ?? 0
              return !canEditChart(c) || count <= 0
            },
            disabledDetail: 'appSelectEditableChart',
          },
        ),
      ],
    },
    {
      label: 'appChangeChartType',
      items: [
        ...CHART_TYPES.map(([type, label]) =>
          large(
            label,
            (c) =>
              c.t(
                c.s.selectedChart?.currentType === type
                  ? 'appCurrentType'
                  : c.s.selectedChart?.convertible && canEditChart(c)
                    ? 'appChangeChartType'
                    : 'appScatterKeepType',
              ),
            type === 'line' || type === 'area' ? '🗠' : '📊',
            `chart-type-${type}`,
            {
              active: (c) => c.s.selectedChart?.currentType === type,
              disabled: (c) => !(c.s.selectedChart?.convertible && canEditChart(c)),
            },
          ),
        ),
        largeMenu(
          'appGroupingBtn',
          '▤',
          'appGroupingTitle',
          (c) => {
            const grouping = c.s.selectedChart?.grouping
            // 'standard' is how line/area spell side-by-side in OOXML.
            const active =
              grouping === 'stacked' || grouping === 'percentStacked' ? grouping : 'clustered'
            return [
              {
                value: 'chart-grouping:clustered',
                label: c.t('appGroupingClustered') + check(active === 'clustered'),
              },
              {
                value: 'chart-grouping:stacked',
                label: c.t('appGroupingStacked') + check(active === 'stacked'),
              },
              {
                value: 'chart-grouping:percentStacked',
                label: c.t('appGroupingPercent') + check(active === 'percentStacked'),
              },
            ]
          },
          {
            when: (c) =>
              canEditChart(c) &&
              ['column', 'bar', 'line', 'area'].includes(c.s.selectedChart?.currentType ?? ''),
          },
        ),
      ],
    },
    {
      label: 'appGroupData',
      items: [
        large('appSelectDataBtn', 'appSeriesNamesRanges', '📊', 'chart-select-data', {
          disabled: (c) => !canEditChart(c),
        }),
        large('appSwitchRowColumn', 'appSwitchRowColumnDetail', '⇄', 'chart-switch-row-col', {
          disabled: (c) =>
            !canEditChart(c) ||
            c.s.selectedChart?.seriesFixed === true ||
            !canTranspose(c.s.selectedChart?.categoryCount),
        }),
        large('appFormatPane', 'appFormatPaneDetail', '🎨', 'chart-format-pane', {
          disabled: (c) => !canEditChart(c),
        }),
      ],
    },
    {
      label: 'appGroupChartActions',
      items: [
        large(
          'appDeleteChart',
          (c) => c.s.selectedChart?.title || c.t('appRemoveFromSheet'),
          '🗑',
          'chart-delete',
        ),
      ],
    },
  ],
}

/** Add Chart Element: ✓ mirrors the chart's current state (file plus pending edits). */
function chartElementOptions(c: RibbonContext): MenuOption[] {
  const chart = c.s.selectedChart
  const labelValue = chart?.isPie ? 'percent' : 'value'
  const activeLabels = chart?.dataLabels ?? 'none'
  const activeLegend = chart?.legend ?? 'none'
  return [
    { value: 'chart-element-title', label: c.t('appChartElTitle') },
    ...(chart?.hasAxes
      ? [
          {
            value: 'chart-element-axis-cat',
            label: c.t('appChartElAxisCat') + check(Boolean(chart.axisTitles?.category)),
          },
          {
            value: 'chart-element-axis-val',
            label: c.t('appChartElAxisVal') + check(Boolean(chart.axisTitles?.value)),
          },
        ]
      : []),
    ...(chart?.canLabel
      ? [
          ...(chart.isPie
            ? [
                {
                  value: 'chart-labels:category-percent',
                  label:
                    c.t('appChartElLabelsNamePct') + check(activeLabels === 'category-percent'),
                },
              ]
            : []),
          {
            value: `chart-labels:${labelValue}`,
            label:
              c.t(chart.isPie ? 'appChartElLabelsPct' : 'appChartElLabelsValues') +
              check(activeLabels === labelValue),
          },
          {
            value: 'chart-labels:none',
            label: c.t('appChartElLabelsNone') + check(activeLabels === 'none'),
          },
        ]
      : []),
    ...Object.entries(LEGEND_LABELS).map(([place, label]) => ({
      value: `chart-legend:${place}`,
      label: c.t(label) + check(activeLegend === place),
    })),
  ]
}
