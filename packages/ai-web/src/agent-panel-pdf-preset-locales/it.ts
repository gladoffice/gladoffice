// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Riassumi',
    prompt:
      'Riassumi la selezione acquisita, oppure il PDF se non è stata acquisita alcuna selezione. Leggi altre pagine solo se l’ambito lo consente. Lascia il PDF invariato.',
  },
  'pdf.key-points': {
    label: 'Punti chiave',
    prompt:
      'Elenca i punti chiave della selezione acquisita, oppure del PDF se non è stata acquisita alcuna selezione. Lascia il PDF invariato.',
  },
  'pdf.review-summary': {
    label: 'Riepilogo della revisione',
    prompt:
      'Riassumi problemi, domande e azioni successive nella selezione acquisita. In assenza di una selezione, leggi il PDF e i suoi commenti di revisione. Lascia il PDF invariato.',
  },
  'pdf.process-notes': {
    label: 'Elabora i commenti',
    prompt:
      'Leggi i commenti di revisione del PDF nell’ambito attuale e proponi le azioni successive. Chiedi conferma prima di applicare modifiche al documento che l’utente non ha richiesto.',
  },
  'pdf.fill-form': {
    label: 'Compila il modulo',
    prompt:
      'Esamina i campi modificabili del modulo. Chiedi le risposte mancanti; non inventare mai dati personali. Compila solo i valori che l’utente fornisce esplicitamente. Non firmare, salvare o esportare mai.',
  },
  'pdf.explain': {
    label: 'Spiega la selezione',
    prompt: 'Spiega solo il testo selezionato acquisito. Lascia il PDF invariato.',
  },
  'pdf.translate': {
    label: 'Traduci la selezione',
    prompt:
      'Traduci solo il testo selezionato acquisito nella lingua richiesta dall’utente. Chiedi la lingua di destinazione se non è indicata. Presenta la traduzione nella conversazione e lascia il PDF invariato, a meno che l’utente non chieda esplicitamente di sostituire il testo.',
  },
  'pdf.rewrite': {
    label: 'Riscrivi la selezione',
    prompt:
      'Migliora la chiarezza del testo selezionato acquisito senza inventare fatti o modificarne il significato. Applica la riscrittura solo all’interno di quella selezione acquisita usando lo strumento di sostituzione della selezione. Non salvare o esportare mai.',
  },
  'pdf.redact': {
    label: 'Oscura la selezione',
    prompt:
      'Applica un oscuramento effettivo con rimozione del contenuto solo al testo selezionato acquisito usando lo strumento di oscuramento della selezione. Non oscurare altri contenuti. Non salvare o esportare mai. Segnala che questa operazione può essere annullata solo finché è la modifica più recente.',
  },
} satisfies AgentPanelPdfPresetStrings
