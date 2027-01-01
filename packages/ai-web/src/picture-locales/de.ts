// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Bild generieren',
  fillTitle: 'Generatives Füllen',
  prompt: 'Beschreiben Sie das Bild',
  fillPrompt: 'Beschreiben Sie, was in die Auswahl eingefügt werden soll',
  shape: 'Format',
  fromFrame: 'Format des Rahmens',
  landscape: 'Querformat',
  square: 'Quadratisch',
  portrait: 'Hochformat',
  model: 'Modell-ID',
  cost: '„Generieren“ sendet die Beschreibung an {provider}, Ihren eigenen KI-Anbieter, der Ihnen das Bild berechnet.',
  fillCost:
    '„Generieren“ sendet die Beschreibung und den Bildbereich um die Auswahl an {provider}, Ihren eigenen KI-Anbieter, der Ihnen das Bild berechnet.',
  generate: 'Generieren',
  cancel: 'Abbrechen',
  close: 'Schließen',
  started: 'Generating the picture…',
  working:
    'Bild wird generiert… {seconds} s. {provider} kann Ihnen auch bei einem Abbruch Kosten berechnen.',
  refused:
    '{provider} hat diese Beschreibung aufgrund seiner Inhaltsregeln abgelehnt. Ändern Sie sie und versuchen Sie es erneut.',
  noPicture:
    '{provider} hat kein Bild gesendet. Möglicherweise wurde die Beschreibung abgelehnt: Ändern Sie sie und versuchen Sie es erneut.',
  changed:
    'Die KI-Einstellungen haben sich geändert, daher wurde nichts gesendet. Schließen Sie dieses Fenster und versuchen Sie es erneut.',
  change: 'Vorhandenes Bild ändern',
  changePrompt: 'Beschreiben Sie, was geändert werden soll',
  changeCost:
    '„Generieren“ sendet die Beschreibung und das vorhandene Bild (zugeschnitten, aber ohne Filter und Form) an {provider}, Ihren eigenen KI-Anbieter, der Ihnen das Bild berechnet.',
  count: 'Bilder zur Auswahl',
  each: '{provider} berechnet Ihnen jedes Bild.',
  choose:
    'Wählen Sie das Bild, das Sie verwenden möchten. Die anderen werden nicht behalten, und „Abbrechen“ verwirft alle.',
  option: 'Bild {number}',
  unreadable: 'Dieses Bild konnte nicht gelesen werden, daher wurde nichts gesendet.',
} satisfies PictureStrings
