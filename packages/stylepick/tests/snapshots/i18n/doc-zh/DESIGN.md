---
name: "Hair and nail salon"
description: "Design profile from the byeskills visual taste test"
colors:
  primary: "#D2763F"
  secondary: "#A96339"
  ground: "#F7F7F7"
  panel: "#E9E9E9"
  text: "#1B1B1B"
  text-secondary: "#6A6A6A"
typography:
  display:
    fontFamily: "Shrikhand, serif"
    fontSize: "96.7px"
    lineHeight: 1.05
  body:
    fontFamily: "Hanken Grotesk, sans-serif"
    fontSize: "16px"
    lineHeight: 1.55
rounded:
  md: "20px"
  control: "999px"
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

# Design System: Hair and nail salon

## Overview

**Creative North Star: "Hair and nail salon"**

This design system was chosen by the user with the byeskills visual taste test. STYLE.md next to this file holds the full rules; follow it where this summary is shorter.

## Colors

- **Primary** (#D2763F): main accent.
- **Secondary** (#A96339): second accent.
- **Ground** (#F7F7F7) and **Panel** (#E9E9E9): surfaces. **Text** (#1B1B1B), **Secondary text** (#6A6A6A).
- Dark mode: ground #1B110C, text #F4E9E2, primary #D97D46.

## Typography

**Display Font:** Shrikhand
**Body Font:** Hanken Grotesk
**Label/Mono Font:** JetBrains Mono

Scale ratio 1.433: sm 11.2px, base 16px, lg 22.9px, xl 32.9px, 2xl 47.1px, 3xl 67.5px, 4xl 96.7px.

## Layout

Layout split, density medium. Dials: variance 4, density 5, energy 8. Spacing 4, 8, 12, 16, 24, 32, 48, 64 px.

## Elevation & Depth

Shadow: `0 2px 6px rgb(0 0 0 / 0.08)`.

## Shapes

Radius 20px (controls 999px); border none.

## Components

### Buttons
- **Primary:** primary background, ground-coloured text, radius 999px.

### Cards / Containers
- **Background:** panel. **Corner Style:** 20px.

## Do's and Don'ts

### Do:
- **Do** keep the chosen style, palette and type exactly as specified in STYLE.md.

### Don't:
- **Don't** fake product screenshots built from rectangles.
- **Don't** text drawn into images.
- **Don't** real brands, identifiable people, or imitation of a named living artist in images.
- **Don't** invented precise data and commercial claims (customers, awards, benchmarks).
- **Don't** a small, tracked, all-caps eyebrow label above headings.
- **Don't** decorative section numbers (01 —, 001 · About) unless the order itself is information.
- **Don't** pagination labels (02 / 06) and version stamps (v2.0, BETA).
- **Don't** em or en dashes used as separators in English copy; native punctuation in other languages (such as Chinese ——) is fine.
- **Don't** middle-dot strips (A · B · C · D).
- **Don't** decorative status dots, and crosshairs or grid lines drawn only to look designed.
- **Don't** rotated vertical side text and decorative word strips.
- **Don't** pills or tags laid over images, and fake photo credits as decoration.
