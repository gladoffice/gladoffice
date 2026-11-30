<!-- SPDX-License-Identifier: Apache-2.0 -->

# Model library sources

Every model of `catalogue.json` comes from one of these packs, each dedicated to the public
domain with CC0 1.0 by its own licence text, kept in `licences/`. Written by
`tools/model-library/import.mjs` (docs/spec/scene3d.md, Model library); do not edit by hand.

## Packs taken

| Pack                         | Name                  | Source     | URL                                                                            | Licence | Licence text                              | Downloaded | Models |
| ---------------------------- | --------------------- | ---------- | ------------------------------------------------------------------------------ | ------- | ----------------------------------------- | ---------- | -----: |
| `gladoffice-originals`       | GladOffice originals  | GladOffice | https://github.com/gladoffice/gladoffice/tree/main/tools/model-library/sources | CC0 1.0 | `licences/gladoffice-originals.txt`       | 2026-11-29 |      1 |
| `kenney-car-kit`             | Car Kit               | Kenney     | https://kenney.nl/assets/car-kit                                               | CC0 1.0 | `licences/kenney-car-kit.txt`             | 2026-11-12 |     22 |
| `kenney-city-kit-commercial` | City Kit (Commercial) | Kenney     | https://kenney.nl/assets/city-kit-commercial                                   | CC0 1.0 | `licences/kenney-city-kit-commercial.txt` | 2026-11-12 |     15 |
| `kenney-city-kit-suburban`   | City Kit (Suburban)   | Kenney     | https://kenney.nl/assets/city-kit-suburban                                     | CC0 1.0 | `licences/kenney-city-kit-suburban.txt`   | 2026-11-12 |     12 |
| `kenney-cube-pets`           | Cube Pets             | Kenney     | https://kenney.nl/assets/cube-pets                                             | CC0 1.0 | `licences/kenney-cube-pets.txt`           | 2026-11-12 |     24 |
| `kenney-food-kit`            | Food Kit              | Kenney     | https://kenney.nl/assets/food-kit                                              | CC0 1.0 | `licences/kenney-food-kit.txt`            | 2026-11-12 |     60 |
| `kenney-furniture-kit`       | Furniture Kit         | Kenney     | https://kenney.nl/assets/furniture-kit                                         | CC0 1.0 | `licences/kenney-furniture-kit.txt`       | 2026-11-12 |     73 |
| `kenney-mini-characters`     | Mini Characters       | Kenney     | https://kenney.nl/assets/mini-characters                                       | CC0 1.0 | `licences/kenney-mini-characters.txt`     | 2026-11-12 |      8 |
| `kenney-nature-kit`          | Nature Kit            | Kenney     | https://kenney.nl/assets/nature-kit                                            | CC0 1.0 | `licences/kenney-nature-kit.txt`          | 2026-11-12 |     36 |
| `kenney-space-kit`           | Space Kit             | Kenney     | https://kenney.nl/assets/space-kit                                             | CC0 1.0 | `licences/kenney-space-kit.txt`           | 2026-11-12 |     14 |
| `polyhaven`                  | Poly Haven models     | Poly Haven | https://polyhaven.com/models                                                   | CC0 1.0 | `licences/polyhaven.txt`                  | 2026-11-12 |     60 |

325 models in all.

## Packs left out

- **Quaternius (every pack)** (https://quaternius.com/): The pack pages link CC0, but the licence page (Quaternius Asset License 1.0, updated 2026-08-28) covers the assets "regardless of the specific site or platform through which they were obtained" and forbids redistributing them "as a standalone asset, asset pack, stock file, template, or similar product". A model library is that. Unclear, so left out until the owner decides. Downloads are Google Drive folders.
- **Kenney Mini Characters: the other 12 characters** (https://kenney.nl/assets/mini-characters): CC0, but rigged (skinned and animated); six characters are taken for people, the rest wait for phase 2 animation.
- **Poly Haven models over the limit** (https://polyhaven.com/models): CC0, but their 1k glTF with its textures is over 2,000,000 bytes or 60,000 triangles; phase 1 takes only models that fit.
