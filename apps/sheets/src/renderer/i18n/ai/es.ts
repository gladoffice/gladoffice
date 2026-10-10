// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const es = {
  aiOpenAssistant: 'Abrir el asistente de IA',
  aiAskBtn: 'Pedir a la IA',
  aiCheckBtn: 'Revisión IA',
  aiCheckPrompt:
    'Revisa esta hoja en busca de problemas: 1) errores de fórmula (#REF!, #DIV/0!, etc.), rangos que no cubren todos los datos, columnas omitidas en filas de totales; 2) números y texto mezclados en una misma columna, formatos de fecha inconsistentes, valores atípicos evidentes y filas duplicadas; 3) totales que no cuadran con el detalle, columnas de porcentajes que no suman 100%. Enumera los problemas encontrados y sugiere correcciones',
  aiAnalyzeBtn: 'Análisis IA',
  aiAnalyzePrompt:
    'Analiza los datos de esta hoja y resume los hallazgos clave, tendencias y anomalías',
  aiComposerPlaceholder: 'Pide a la IA que analice o modifique este libro…',
  aiSend: 'Enviar',
  aiCancel: 'Cancelar',
  aiToolWorkbookContext: 'Leer información del libro',
  aiToolReadRange: 'Leer rango',
  aiToolReadRangeOf: 'Leer rango {range}',
  aiToolAggregate: 'Agregar rango',
  aiToolAggregateOf: 'Agregar rango {range}',
  aiToolLoadGuide: 'Cargar guía',
  aiToolLoadGuideOf: 'Cargar guías {names}',
  aiToolReadFormats: 'Leer formatos',
  aiToolReadFormatsOf: 'Leer formatos {range}',
  aiToolSheetFeatures: 'Leer el estado de las características de la hoja',
  aiToolReadCells: 'Leer celdas',
  aiToolReadCellsCount: 'Leer {count} celdas',
  aiToolPropose: 'Generar vista previa de cambios',
  aiToolCreateDocument: 'Crear archivo nuevo',
  aiToolCreatedDocument: '{name} creado',
  aiToolFindCells: 'Buscar celdas',
  aiToolFindCellsOf: 'Se buscó "{query}" ({count} coincidencias)',
  aiToolFindErrors: 'Análisis de errores de fórmula ({count})',
  aiToolSelectRange: 'Seleccionar rango',
  aiToolSelectRangeOf: 'Se seleccionó {range}',
  aiToolTracePrecedents: 'Rastrear precedentes',
  aiToolTracePrecedentsOf: 'Precedentes de {address}',
  aiToolTraceDependents: 'Rastrear dependientes',
  aiToolTraceDependentsOf: 'Dependientes de {address} ({count})',
} satisfies Record<keyof typeof zh, string>
