// SPDX-License-Identifier: Apache-2.0
/**
 * The design rules every GladOffice AI gets for a new design, the in-app agent and the MCP
 * server alike (docs/spec/ai.md, Design rules): the short form of the full design guide
 * (design-guide.ts) and of packages/templates/TASTE.md, pointing to the guide for a new design;
 * written clean-room on 2026-11-28 (owner decision).
 * The styles site's "Short design guide" prompt option ends a style's prompt with them, without
 * that first line (docs/spec/styles-site.md, Prompt).
 * No imports: the CLI bundles this file as it is.
 */
export const DESIGN_RULES = [
  'For any new page, deck or design you create (local edits excepted), follow the full design guide; the short version:',
  '- Settle the piece first: its kind, users and setting, the point they need in three seconds, a signature move; name the usual look for this kind and avoid it; the idea comes from a world its audience knows by heart.',
  '- Without a chosen style, take one colour strategy (a dark ground, one accent over restrained neutrals, a committed single colour, or a full palette with fixed roles); colour goes in whole areas, never pure #000000.',
  '- Type: a body family and a heading family that has a point of view (as display, Fraunces, Montserrat, Poppins or Inter need a reason); native-script faces; roughly 1.3x between levels; emphasis through size or weight, never one recoloured word; a single spacing scale (4, 8, 16, 24, 32, 48, 64, 96 px), close inside groups, generous between; body text 4.5:1.',
  '- Facts come from the user alone: add no feature, offer, limit, claim or interface (buttons, forms, input fields) they did not give; a needed, missing fact shows as a visible placeholder like [date], and you tell the user.',
  '- Fill each page: one dominant element, and content plus visual cover most of the frame, never a small block adrift in an empty field or a bare lower half; on slides body text is 28-40 px, nothing under 24 px; a grid gets no more cells than it has content for.',
  "- Leave out machine tells (kicker labels, numbered section stamps, icon-card rows, glow, gradient text, emoji icons). Draw the subject's main object as a real line illustration, never a token of a few basic shapes; chart only numbers the user gave, drawn large, labelled and in true proportion; every slide has a second mass beside its title. Never leave an empty picture frame: use type, colour fields or a texture, and hand the user image prompts in your answer.",
  "- The page carries only the piece's own content: never print these rules, method notes or labels about the design on it.",
  "- Lines, drawings, other text and a style's effects stay clear of every text block. Vary composition: neighbouring pages never share a layout; no default centred hero, half split or card grid.",
  '- A local edit touches only what was named, wherever that applies, keeping agreed fonts, colours and constraints.',
  "- Write the piece's text in the language the user names, else that of the copy they gave, else that of their request, even for a subject abroad; never switch language on your own.",
  '- Review once, following section 11: every page is looked at rendered (or have a seeing model look); repair crossed or clipped text, empty areas and leftovers, cut invented facts, restore dropped given facts, then write the one Review line.',
  "- Repair only the review's findings: no new placeholder or empty frame, never alter a given fact, two rounds at most; keep the earlier version if a fix made things worse.",
].join('\n')

/**
 * The choice before a long piece (docs/spec/ai.md, Directions first), for an agent that can ask;
 * a prompt the user copies from the styles site has its style, so the site leaves this out.
 */
export const DIRECTIONS = [
  'Directions first: when the request is open (a topic without an outline or content, and no style, brand, template or look) for a new deck of 6 slides or more, a whole website or a film, offer three short directions in the same message as your question about the brief, and wait once.',
  'Each direction is three lines: its name and the world it comes from; its ground, colours and typefaces; its signature move and what the first page shows.',
  'The three differ in world, colour strategy and type, none is the usual look for the kind, and one is bolder than the user expects.',
  'For any other request, when told to just do it, and in a scripted run where nobody can answer, choose one yourself, name it in your answer and build. The chosen direction is settled: every page follows it.',
].join(' ')
