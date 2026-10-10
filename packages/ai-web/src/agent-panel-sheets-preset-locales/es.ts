// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/es.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Revisión IA',
    prompt:
      'Revisa esta hoja en busca de problemas: 1) errores de fórmula (#REF!, #DIV/0!, etc.), rangos que no cubren todos los datos, columnas omitidas en filas de totales; 2) números y texto mezclados en una misma columna, formatos de fecha inconsistentes, valores atípicos evidentes y filas duplicadas; 3) totales que no cuadran con el detalle, columnas de porcentajes que no suman 100%. Enumera los problemas encontrados y sugiere correcciones',
  },
  'sheets.analyze': {
    label: 'Análisis IA',
    prompt: 'Analiza los datos de esta hoja y resume los hallazgos clave, tendencias y anomalías',
  },
  'sheets.translate': {
    label: 'Traducir',
    prompt:
      'Traduce el texto del rango seleccionado a {language} y escribe las traducciones en las mismas celdas.',
  },
} satisfies AgentPanelSheetsPresetStrings
