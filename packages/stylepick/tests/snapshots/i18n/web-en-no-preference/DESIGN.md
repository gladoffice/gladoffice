---
name: "Collagraph"
description: "Collagraph, with a little Chu-style sao verse; From the illustration; Dense layout, medium density; overall natural, nostalgic."
colors:
  primary: "#6B3FA0"
  secondary: "#3F8F4A"
  ground: "#F2EDE4"
  panel: "#E5E0D7"
  text: "#1E1C1A"
  text-secondary: "#696765"
typography:
  display:
    fontFamily: "serif"
    fontSize: "76.4px"
    lineHeight: 1.05
  body:
    fontFamily: "sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "6px"
  control: "6px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.ground}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.text}"
    rounded: "{rounded.md}"
    padding: "16px"
---

# Design System: Collagraph

## Overview

**Creative North Star: "Collagraph"**

Collagraph, with a little Chu-style sao verse; From the illustration; Dense layout, medium density; overall natural, nostalgic.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#6B3FA0): main accent.
- **Secondary** (#3F8F4A): second accent.
- **Ground** (#F2EDE4) and **Panel** (#E5E0D7): surfaces. **Text** (#1E1C1A), **Secondary text** (#696765).
- Dark mode: ground #15121B, text #EDE9F4, primary #AA7FE6.

## Typography

**Display Font:** see STYLE.md
**Body Font:** see STYLE.md
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.367: sm 11.7px, base 16px, lg 21.9px, xl 29.9px, 2xl 40.9px, 3xl 55.9px, 4xl 76.4px.

## Layout

Layout dense, density medium. Dials: variance 4, density 6, energy 6. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

No shadows; depth comes from tone and borders.

## Shapes

Radius 6px (controls 6px); border none.

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 6px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 6px.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** mock product screenshots made of rectangles.
- **Don't** text drawn into generated images.
- **Don't** real brands, identifiable people, and copying the manner of a living artist by name.
- **Don't** made-up exact figures and commercial claims such as customer counts, awards or benchmarks.
- **Don't** tiny letter-spaced capital labels set above headings.
- **Don't** decorative section numbers such as "01 —" where order carries no information.
- **Don't** version stamps such as v2.0 or BETA and page counters such as "02 / 06" used as ornament.
- **Don't** em and en dashes splitting phrases in English text (other languages keep their own punctuation, such as the Chinese ——).
- **Don't** strips of words joined by middle dots.
- **Don't** purely ornamental status dots, crosshairs and grid lines.
- **Don't** side text turned vertical, and ornamental strips of words.
- **Don't** pill-shaped tags over pictures, and invented photo credits used as ornament.
