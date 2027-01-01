// SPDX-License-Identifier: Apache-2.0
/** The words of the Generate a picture and Generative fill dialog (docs/spec/generated-pictures.md). */
export const en = {
  title: 'Generate a picture',
  fillTitle: 'Generative fill',
  prompt: 'Describe the picture',
  fillPrompt: 'Describe what to put in the selection',
  shape: 'Shape',
  fromFrame: 'The shape of the frame',
  landscape: 'Landscape',
  square: 'Square',
  portrait: 'Portrait',
  model: 'Model ID',
  cost: 'Generate sends the description to {provider}, your own AI provider, which charges you for the picture.',
  fillCost:
    'Generate sends the description and the part of the picture around the selection to {provider}, your own AI provider, which charges you for the picture.',
  generate: 'Generate',
  cancel: 'Cancel',
  close: 'Close',
  started: 'Generating the picture…',
  working: 'Generating the picture… {seconds} s. {provider} may still charge you if you cancel.',
  refused: '{provider} refused this description under its content rules. Change it and try again.',
  noPicture:
    '{provider} sent no picture. It may have refused the description: change it and try again.',
  changed: 'The AI settings changed, so nothing was sent. Close this window and try again.',
  change: 'Change the picture that is there',
  changePrompt: 'Describe what to change',
  changeCost:
    'Generate sends the description and the picture that is there, as cropped but without its filters and shape, to {provider}, your own AI provider, which charges you for the picture.',
  count: 'Pictures to choose from',
  each: '{provider} charges you for each picture.',
  choose: 'Choose the picture to use. The others are not kept, and Cancel drops them all.',
  option: 'Picture {number}',
  unreadable: 'This picture could not be read, so nothing was sent.',
}
export type PictureStrings = Record<keyof typeof en, string>
