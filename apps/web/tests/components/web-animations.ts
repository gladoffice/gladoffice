// SPDX-License-Identifier: Apache-2.0
// jsdom has no Web Animations. Svelte's `animate:` directive asks a leaving keyed item
// for its running animations (Home's create cards, docs/spec/shell.md › Card move
// motion), so every component test gets an element that has none.
if (typeof Element !== 'undefined' && !Element.prototype.getAnimations)
  Element.prototype.getAnimations = () => []
