---
id: liquid-glass
dimension: style
name: "Liquid glass"
summary: "Thick, clear glass capsules and lenses that bend and magnify what lies behind them at their edges, with bright rim highlights that shift as things move."
swatch: ["#F3F5F9", "#0F1218", "#2E6BE6", "#F27D52", "#8FD6C8"]
winsBack: [glassmorphism]
finish: [gradient]
tier: full
---

## How it works
Build panels, buttons and lenses from thick, perfectly clear glass: rounded capsules, circles and soft rectangles. The glass bends what lies behind it rather than blurring it: near each curved edge the content is magnified and pulled around the curve, as through a lens or a drop of water, while the centre stays almost undistorted. A thin, bright specular highlight runs along the rim from one light direction, a faint inner shadow gives the glass thickness, and it takes a soft tint from the colours behind. Glass sits over vivid photographs or colour fields so the refraction shows. In motion, highlights slide along the rims, shapes stretch and settle with a springy wobble, and neighbouring drops merge and split.

## Texture and composition
Bright, clean and glossy, lit from one side. Use one or two glass layers over a full-bleed picture, never stacks of panels, with plenty of picture around them. Keep text on glass large and high in contrast.

## As an accent
Borrow only one thing: a single clear glass capsule with a bright rim highlight over a picture.

## Avoid
Frosted, heavily blurred translucent cards with a thin border (that is glassmorphism), soft extruded plastic (neumorphism), glass over plain white where nothing shows the refraction, heavy drop shadows, purple-to-blue blobs as the only content behind the glass, low-contrast text on glass, bevelled skeuomorphic chrome.

## Image prompt template
`Liquid glass render of {subject}: thick perfectly clear glass lenses and rounded capsule shapes over the subject, bending and magnifying it near their curved edges like water drops, almost no blur, bright thin specular highlights along the rims, soft inner shadows, vivid colours seen through the glass, clean bright light from one side. No text, no logos, no interface text, no people, no faces.`

## Code notes
Use little or no `backdrop-filter` blur, an SVG displacement filter (`feDisplacementMap`) for the edge refraction where supported, an inset white highlight and a gradient rim, and full capsules or large radii. Animate highlights and size changes with spring easing; for reduced motion and browsers without the filter, fall back to clear glass with the rim highlight only. Pair with a clean neo-grotesque for headings and text.
