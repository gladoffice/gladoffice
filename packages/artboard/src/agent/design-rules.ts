// SPDX-License-Identifier: Apache-2.0
/**
 * The design rules every GladOffice AI gets for a new design, the in-app agent and the MCP
 * server alike (docs/spec/ai.md, Design rules): the short form of the full design guide
 * (design-guide.ts) and of packages/templates/TASTE.md, pointing to the guide for a new design.
 * The styles site's "Short design guide" prompt option ends a style's prompt with them, without
 * that first line (docs/spec/styles-site.md, Prompt).
 * No imports: the CLI bundles this file as it is.
 */
export const DESIGN_RULES = [
  'When you create a new design, page or deck (not for local edits), follow the full design guide; in short:',
  '- First decide what it is, who uses it where, what they must grasp in three seconds, and one signature visual move. Name the look this kind of document always gets, then take the idea from a world the audience knows (its objects, print, signage, places) instead.',
  '- Without a chosen style, commit to one colour strategy: tinted neutrals with one accent, one saturated colour owning 30-60 % of the surface, a full palette of 3-4 roles, or a dark ground. Colour fills whole areas, not scattered accents; no pure #000000.',
  '- Type: one heading and one body family, the heading with a point of view (not the reflex Inter, Space Grotesk, Montserrat, Poppins, Playfair Display or Fraunces without a reason); Chinese, Japanese, Korean and other scripts in a face of that script. Each level at least 1.3 times the next; emphasis by weight or size, never one recoloured word. Space from one scale (4, 8, 16, 24, 32, 48, 64, 96 px): tight within groups, generous between them. Body text at least 4.5:1 against what is really behind it.',
  '- Use only the facts, numbers, dates, platforms and offers the user gave; never add a stage, feature or claim. Leave a visible placeholder for what is missing.',
  '- One dominant element per page; nothing else competes at its scale. A grid has as many cells as there is content.',
  `- Drop the usual AI tells: an all-caps label over every heading, decorative "01 —" or "02 / 06", "A · B · C" strips, arrows tacked onto buttons, three identical icon cards in a row, cards in cards, purple-to-blue gradients, glows, emoji icons. Draw the subject's main object as a real line illustration, never a token of a few basic shapes, and draw the user's numbers large as the slide's picture; every slide has a second mass beside its title. Never leave an empty picture frame: use a real picture, a drawing, or large type, colour or pattern, and give the user image prompts.`,
  "- A style's effects (overlaps, overprints, textures, offset shadows) never go over text or cost its legibility.",
  '- Vary the composition between pages and sections, never one layout twice in a row; no default centred hero, card grid or half-and-half split.',
  '- For a local edit, change only what the user named, everywhere it applies, and keep the fonts, colours and constraints already agreed.',
  "- Write the piece's text in the language the user names, else that of the copy they gave, else that of their request, even for a subject abroad; never switch language on your own.",
  "- After delivering, review once as the full guide's section 11 says: look at every page rendered (or have a model that can see look); fix clipped or crossed text, empty areas, leftovers, invented facts and given facts left out; write the one Review line.",
  '- Fix only what the review names: no new placeholders or empty frames, never a change to a fact the user gave; two rounds at most; if it got worse, keep the earlier version.',
].join('\n')
