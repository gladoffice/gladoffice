// SPDX-License-Identifier: Apache-2.0
/* global document, plainClick */
// The About icon opens the app's About dialog in place (docs/spec/shell.md, Top bar). It
// stays a link into the app: a modified click, and a page without JavaScript, follow it.
const dialog = document.getElementById('about-dialog')
const buttons = [
  document.getElementById('about-button'),
  // its twin in the site links' menu on a phone
  ...document.querySelectorAll('[data-about]'),
].filter(Boolean)
if (dialog && buttons.length) {
  for (const button of buttons)
    button.addEventListener('click', (event) => {
      if (!plainClick(event)) return
      event.preventDefault()
      dialog.showModal()
    })
  dialog.querySelector('.ai-dialog-heading button').addEventListener('click', () => dialog.close())
  // a click on the backdrop closes it, as in the app; a press that starts inside does not
  const outside = (event) => {
    const box = dialog.getBoundingClientRect()
    return (
      event.target === dialog &&
      (event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom)
    )
  }
  let pressedOutside = false
  dialog.addEventListener('mousedown', (event) => (pressedOutside = outside(event)))
  dialog.addEventListener('click', (event) => {
    if (pressedOutside && outside(event)) dialog.close()
  })
}
