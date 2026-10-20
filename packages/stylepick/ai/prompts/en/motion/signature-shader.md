---
id: signature-shader
dimension: motion
name: "Shader surface"
summary: "A fragment shader for a living surface or background."
---

## How to use
Write one fragment shader for the signature surface, such as noise fields, flowing gradients or dithering, using the page palette as uniforms. Render at reduced resolution and scale up when the look allows, and pause when hidden.

## Avoid
Full-resolution shaders on large screens without need, colours outside the palette, shaders behind body text.
