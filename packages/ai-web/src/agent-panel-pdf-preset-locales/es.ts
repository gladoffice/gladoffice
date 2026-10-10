// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Resumir',
    prompt:
      'Resume la selección capturada, o el PDF si no se capturó ninguna selección. Lee más páginas solo cuando el alcance lo permita. Mantén el PDF sin cambios.',
  },
  'pdf.key-points': {
    label: 'Puntos clave',
    prompt:
      'Enumera los puntos clave de la selección capturada, o del PDF si no se capturó ninguna selección. Mantén el PDF sin cambios.',
  },
  'pdf.review-summary': {
    label: 'Resumen de revisión',
    prompt:
      'Resume los problemas, las preguntas y las acciones de seguimiento de la selección capturada. Si no hay selección, lee el PDF y sus comentarios de revisión. Mantén el PDF sin cambios.',
  },
  'pdf.process-notes': {
    label: 'Procesar comentarios',
    prompt:
      'Lee los comentarios de revisión del PDF dentro del alcance actual y propone las siguientes acciones. Pregunta antes de aplicar cambios al documento que el usuario no haya solicitado.',
  },
  'pdf.fill-form': {
    label: 'Rellenar formulario',
    prompt:
      'Examina los campos editables del formulario. Pregunta por las respuestas que falten; nunca inventes datos personales. Rellena solo los valores que el usuario proporcione explícitamente. Nunca firmes, guardes ni exportes.',
  },
  'pdf.explain': {
    label: 'Explicar selección',
    prompt: 'Explica solo el texto seleccionado capturado. Mantén el PDF sin cambios.',
  },
  'pdf.translate': {
    label: 'Traducir selección',
    prompt:
      'Traduce solo el texto seleccionado capturado al idioma solicitado por el usuario. Pregunta por el idioma de destino si falta. Presenta la traducción en la conversación y mantén el PDF sin cambios salvo que el usuario pida explícitamente reemplazar el texto.',
  },
  'pdf.rewrite': {
    label: 'Reescribir selección',
    prompt:
      'Mejora la claridad del texto seleccionado capturado sin inventar hechos ni cambiar su significado. Aplica la reescritura solo dentro de esa selección capturada con la herramienta de reemplazo de selección. Nunca guardes ni exportes.',
  },
  'pdf.redact': {
    label: 'Censurar selección',
    prompt:
      'Aplica censura real con eliminación del contenido solo al texto seleccionado capturado mediante la herramienta de censura de selección. No censures ningún otro contenido. Nunca guardes ni exportes. Indica que esta operación solo se puede deshacer mientras sea la edición más reciente.',
  },
} satisfies AgentPanelPdfPresetStrings
