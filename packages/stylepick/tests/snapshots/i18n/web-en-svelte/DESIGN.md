---
name: "Screen-printed gig poster"
description: "Screen-printed gig poster, with a little Gothic stop-motion; Committed colour; Pixel; Image-led layout, medium density; Glass."
colors:
  primary: "#E159BB"
  secondary: "#8A2470"
  ground: "#F2F7FD"
  panel: "#E3EAF3"
  text: "#141B24"
  text-secondary: "#636A73"
typography:
  display:
    fontFamily: "Silkscreen, sans-serif"
    fontSize: "86.1px"
    lineHeight: 1.05
  body:
    fontFamily: "Pixelify Sans, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "16px"
  control: "12px"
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

# Design System: Screen-printed gig poster

## Overview

**Creative North Star: "Screen-printed gig poster"**

Screen-printed gig poster, with a little Gothic stop-motion; Committed colour; Pixel; Image-led layout, medium density; Glass.

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#E159BB): main accent.
- **Secondary** (#8A2470): second accent.
- **Ground** (#F2F7FD) and **Panel** (#E3EAF3): surfaces. **Text** (#141B24), **Secondary text** (#636A73).
- Dark mode: ground #1A1017, text #F3E7EE, primary #E45CBE.

## Typography

**Display Font:** Silkscreen
**Body Font:** Pixelify Sans
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.4: sm 11.4px, base 16px, lg 22.4px, xl 31.4px, 2xl 43.9px, 3xl 61.5px, 4xl 86.1px.

## Layout

Layout gallery, density medium. Dials: variance 7, density 5, energy 7. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 8px 32px rgb(0 0 0 / 0.18)`.

## Shapes

Radius 16px (controls 12px); border 1px solid rgb(255 255 255 / 0.35).

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 12px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 16px.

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
