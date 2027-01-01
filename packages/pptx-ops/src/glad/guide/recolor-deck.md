<!-- SPDX-License-Identifier: Apache-2.0 -->

### recolorDeck

`{palette:["#RRGGBB",…],mode?:"whole"|"accents"} — whole deck`

Moves the whole deck onto a palette of 2 to 8 colors: the theme's and those written on
shapes, tables, charts and diagrams, on every slide, layout and master. Each color goes to the
palette color of its rank from dark to light; an ink and a paper are made where the palette
has none, a chart's series stay apart, and a text that would be hard to read on its shape or
slide takes the color that reads best. `"accents"` leaves blacks, whites and greys. Pictures
keep their colors. To set the theme's slots one by one, use `applyTheme`.

```json
{ "op": "recolorDeck", "palette": ["#0B1F3A", "#1A73E8", "#34A853", "#FBBC04", "#F5F7FA"] }
```
