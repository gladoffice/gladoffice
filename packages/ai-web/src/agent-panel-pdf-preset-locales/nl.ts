// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Samenvatten',
    prompt:
      'Vat de vastgelegde selectie samen, of de PDF als er geen selectie is vastgelegd. Lees alleen meer pagina’s als de reikwijdte dit toestaat. Laat de PDF ongewijzigd.',
  },
  'pdf.key-points': {
    label: 'Kernpunten',
    prompt:
      'Noem de kernpunten van de vastgelegde selectie, of van de PDF als er geen selectie is vastgelegd. Laat de PDF ongewijzigd.',
  },
  'pdf.review-summary': {
    label: 'Samenvatting van controle',
    prompt:
      'Vat problemen, vragen en vervolgacties in de vastgelegde selectie samen. Lees zonder selectie de PDF en de bijbehorende controleopmerkingen. Laat de PDF ongewijzigd.',
  },
  'pdf.process-notes': {
    label: 'Opmerkingen verwerken',
    prompt:
      'Lees de controleopmerkingen van de PDF binnen de huidige reikwijdte en stel volgende acties voor. Vraag toestemming voordat je documentwijzigingen toepast waar de gebruiker niet om heeft gevraagd.',
  },
  'pdf.fill-form': {
    label: 'Formulier invullen',
    prompt:
      'Bekijk de bewerkbare formuliervelden. Vraag naar ontbrekende antwoorden; verzin nooit persoonlijke gegevens. Vul alleen waarden in die de gebruiker uitdrukkelijk verstrekt. Onderteken nooit, sla nooit op en exporteer nooit.',
  },
  'pdf.explain': {
    label: 'Selectie uitleggen',
    prompt: 'Leg alleen de vastgelegde geselecteerde tekst uit. Laat de PDF ongewijzigd.',
  },
  'pdf.translate': {
    label: 'Selectie vertalen',
    prompt:
      'Vertaal alleen de vastgelegde geselecteerde tekst naar de taal die de gebruiker heeft gevraagd. Vraag naar de doeltaal als die ontbreekt. Toon de vertaling in de conversatie en laat de PDF ongewijzigd, tenzij de gebruiker uitdrukkelijk vraagt de tekst te vervangen.',
  },
  'pdf.rewrite': {
    label: 'Selectie herschrijven',
    prompt:
      'Maak de vastgelegde geselecteerde tekst duidelijker zonder feiten te verzinnen of de betekenis te veranderen. Pas de herschrijving alleen binnen die vastgelegde selectie toe met het hulpmiddel voor het vervangen van de selectie. Sla nooit op en exporteer nooit.',
  },
  'pdf.redact': {
    label: 'Selectie redigeren',
    prompt:
      'Pas echte redactie met verwijdering van de inhoud alleen toe op de vastgelegde geselecteerde tekst met het hulpmiddel voor het redigeren van de selectie. Redigeer geen andere inhoud. Sla nooit op en exporteer nooit. Meld dat deze bewerking alleen ongedaan kan worden gemaakt zolang dit de laatste bewerking is.',
  },
} satisfies AgentPanelPdfPresetStrings
