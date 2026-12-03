---
id: soft-utility-ui
dimension: style
name: "Soft utility UI"
summary: "Friendly everyday app interfaces: a light grey canvas, white cards with large rounded corners, big bold numbers, pill buttons, simple filled icons and one or two soft accent colours."
swatch: ["#F1F2F4", "#1C1E22", "#4C6FFF", "#FF8A65", "#8BD3B5"]
tier: full
---

## How it works
Design as a practical phone app for daily tasks: a light grey canvas, content on white cards with large rounded corners (about 20 to 28 px on a phone) and only a very soft shadow or none. Each card does one job: a big bold number or short title, a small grey label, a progress ring or a simple bar, and a pill-shaped button. Type is a rounded or friendly geometric sans, bold for numbers and titles, regular for labels, with clear size steps. Icons are simple and filled, in small tinted circles. One primary accent (a clear blue or violet) marks actions; one or two soft secondary colours tag categories. Lists are spacious rows with a leading icon and a chevron; the bottom has a tab bar with four or five icons.

## Texture and composition
Flat, soft and tidy, with generous padding inside cards and even gaps between them. Stack cards in one column on a phone and in two or three columns on wider screens. Every tap target is at least 44 px.

## As an accent
Borrow only one white rounded card with a big bold number, a small label and a pill button.

## Avoid
Shapes extruded from the ground with paired light and dark shadows (that is neumorphism); a mosaic of tiles in many sizes (bento grid); frosted translucent panels (glassmorphism); layered paper sheets with crisp shadows (material paper layers); hard edge-to-edge colour tiles (flat tile interface); thin grey text, dense tables, gradients everywhere and decorative illustrations.

## Image prompt template
`Clean flat render of a friendly mobile app interface about {subject}: light grey canvas, white cards with large rounded corners and very soft shadows, big bold numbers as blurred shapes, progress rings and simple bars, pill-shaped buttons, small filled icons in tinted circles, one clear blue accent and one soft coral or mint accent, generous spacing. Text as blurred unreadable shapes. No readable words, no logos, no people, no faces.`

## Code notes
Use a grey ground with white cards (`border-radius` 20 to 28 px), a soft `box-shadow` at 2% to 6% opacity or none, and a rounded geometric sans with tabular figures for numbers. Make buttons full pills with at least 44 px height. Motion is a quick, gentle spring on taps and a short rise for cards entering.
