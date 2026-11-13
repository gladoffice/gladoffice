<!-- SPDX-License-Identifier: Apache-2.0 -->

# Writing a recipe

A recipe is a parametric 3D object written as JSON: parameters the user moves with
sliders, and parts built from shapes, groups, repeats and CSG. It is data; nothing in it
is run as code. Add it to a scene as one node: `{ "kind": "recipe", "recipe": {…} }`.

## Format

```json
{
  "name": "Shelf",
  "params": [{ "id": "width", "label": "Width", "value": 0.8, "min": 0.3, "max": 2, "step": 0.05 }],
  "materials": { "wood": { "color": "#b5894f", "roughness": 0.7 } },
  "parts": [
    { "shape": "box", "size": ["width", 0.02, 0.3], "position": [0, 0.01, 0], "material": "wood" }
  ]
}
```

- **Units:** metres, Y up. Angles in degrees (Euler XYZ). Colours `#rrggbb`.
- **params:** `id` (a name), `label`, `value`, `min`, `max`, `step?`, `integer?`
  (whole numbers). A build clamps values to `min`..`max`.
- **materials:** named materials: `color`, `metalness` (0–1), `roughness` (0–1),
  `emissive`, `emissiveIntensity`, `opacity` (0–1), `doubleSided`. A part's `material`
  is one of these names or an inline material object; parts inside a group, repeat, if or
  csg take the material of the part around them unless they set their own. Parts that
  share a material become one mesh.
- **Every part** takes `position`, `rotation`, `scale` (a number or `[x, y, z]`),
  `material` and `name`.
- **Shapes** (each takes `segments`, 3–128, default 24):

  | shape      | fields                                  | placed                                                    |
  | ---------- | --------------------------------------- | --------------------------------------------------------- |
  | `box`      | `size: [x, y, z]`                       | centred on `position`                                     |
  | `sphere`   | `radius`                                | centred                                                   |
  | `cylinder` | `radius`, `height`, `radiusTop?`        | centred, axis Y                                           |
  | `cone`     | `radius`, `height`                      | centred, tip up                                           |
  | `torus`    | `radius` (to the tube's centre), `tube` | centred, lying flat (axis Y)                              |
  | `capsule`  | `radius`, `height` (overall)            | centred, axis Y                                           |
  | `prism`    | `sides` (3–64), `radius`, `height`      | centred, axis Y, flat faces                               |
  | `lathe`    | `points`: `[radius, y]` pairs           | the profile turned around Y; `y` is used as given         |
  | `extrude`  | `points`: outline `[x, z]`, `height`    | the outline as given, from `-height/2` to `height/2` in Y |

  A shape is centred on its `position`, so to stand a box of height `h` on the ground
  give it `"position": [0, "h / 2", 0]`. Start and end a lathe profile at radius 0 to
  close it.

- **Groups:** `{ "group": [parts] }` moves, turns and colours its parts together.
- **Spinning groups:** a group in the recipe's top-level `parts` may take
  `"spin": { "axis": "x" | "y" | "z", "rpm": expression }`: it turns about that axis of
  its own (through its `position`, after its `rotation`) while the scene plays, with no
  keys. Use it for sails, wheels, fans and propellers, and give the speed a parameter.
  The scene's loop takes whole turns: the speed is rounded to the nearest whole number of
  turns per loop (at least one when it is not 0); a negative speed turns the other way.
- **Repeats:** `{ "repeat": count, "as": "i", "part": part }`; the index runs from 0 to
  count − 1 and is a name in the expressions inside. Nested repeats need different names.
- **Conditions:** `{ "if": expression, "part": part }` keeps the part when the value is
  not 0.
- **CSG:** `{ "csg": "union" | "subtract" | "intersect", "parts": [parts] }`: the first
  part with every later one joined to it, cut from it or intersected with it. The result
  takes the csg part's material. Use it for holes and openings; a repeat as one operand
  is fine when its copies do not overlap each other. Cutters should pass through the
  surface they cut (make them a little longer), never end exactly on it.

## Expressions

Any number may be a string expression over the parameters and the repeat indices:
`+ - * / %`, brackets, unary minus, comparisons `< <= > >= == !=` (1 or 0), the functions
`min max abs sign floor ceil round sqrt pow sin cos tan atan2 clamp lerp` and the
constant `pi`. Trigonometry is in degrees. Example: `"(i % 2 * 2 - 1) * (width / 2 - leg)"`.

## Rules and limits

- Rest the object on the ground (lowest point at y = 0) and centre it on the origin in x
  and z. Use real-world sizes.
- Give 3–6 useful parameters with sensible ranges; every size must stay positive at every
  `min` and `max`.
- At most 24 parameters, 2,000 parts after repeats, 500 per repeat, 16 levels of
  nesting, 200,000 triangles and 200 characters per expression.
- An error names the path of the field and the reason, for example
  `parts[1].part.size[0]: unknown name "wdth"`; fix that field and try again. A value
  that is not finite or a size that is not positive is an error.

## Example: a table

```json
{
  "name": "Table",
  "params": [
    { "id": "width", "label": "Width", "value": 1.2, "min": 0.4, "max": 3, "step": 0.05 },
    { "id": "depth", "label": "Depth", "value": 0.7, "min": 0.3, "max": 2, "step": 0.05 },
    { "id": "height", "label": "Height", "value": 0.72, "min": 0.3, "max": 1.2, "step": 0.01 },
    {
      "id": "leg",
      "label": "Leg thickness",
      "value": 0.05,
      "min": 0.02,
      "max": 0.15,
      "step": 0.005
    }
  ],
  "materials": { "wood": { "color": "#b5894f", "roughness": 0.7 } },
  "parts": [
    {
      "shape": "box",
      "size": ["width", 0.04, "depth"],
      "position": [0, "height - 0.02", 0],
      "material": "wood"
    },
    {
      "repeat": 4,
      "as": "i",
      "part": {
        "shape": "box",
        "size": ["leg", "height - 0.04", "leg"],
        "position": [
          "(i % 2 * 2 - 1) * (width / 2 - leg)",
          "(height - 0.04) / 2",
          "(floor(i / 2) * 2 - 1) * (depth / 2 - leg)"
        ],
        "material": "wood"
      }
    }
  ]
}
```

## Example: a mug (a lathe, CSG and a torus handle)

```json
{
  "name": "Mug",
  "params": [
    { "id": "radius", "label": "Radius", "value": 0.045, "min": 0.03, "max": 0.08, "step": 0.005 },
    { "id": "height", "label": "Height", "value": 0.1, "min": 0.06, "max": 0.16, "step": 0.005 },
    { "id": "wall", "label": "Wall", "value": 0.005, "min": 0.003, "max": 0.012, "step": 0.001 }
  ],
  "materials": { "glaze": { "color": "#e8e2d6", "roughness": 0.35 } },
  "parts": [
    {
      "csg": "subtract",
      "material": "glaze",
      "parts": [
        {
          "csg": "union",
          "parts": [
            {
              "shape": "cylinder",
              "radius": "radius",
              "height": "height",
              "position": [0, "height / 2", 0],
              "segments": 40
            },
            {
              "shape": "torus",
              "radius": "height * 0.25",
              "tube": "wall * 1.6",
              "rotation": [90, 0, 0],
              "position": ["radius + height * 0.12", "height * 0.52", 0]
            }
          ]
        },
        {
          "shape": "cylinder",
          "radius": "radius - wall",
          "height": "height",
          "position": [0, "height / 2 + wall", 0],
          "segments": 40
        }
      ]
    }
  ]
}
```

The handle's torus is turned upright (`rotation`) and overlaps the body, the union joins
them, and the subtract hollows the cup from the top with a cutter that reaches past the
rim (it is as tall as the mug but starts `wall` higher).
