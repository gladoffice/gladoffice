<!-- SPDX-License-Identifier: Apache-2.0 -->

### addLayout

`{copy:<name>|<index>|<path>,name} — no target`

Adds a layout: a copy of `copy` under the same master, named `name` (a name
another layout has is refused). Its part path is in `created`. To change its
shapes, use element ops with `target:{part}` in a later batch.

```json
{ "op": "addLayout", "copy": "Blank", "name": "Two pictures" }
```

### renameLayout

`{layout:<name>|<index>|<path>,name} — no target`

Renames a layout; a name another layout has is refused.

```json
{ "op": "renameLayout", "layout": "ppt/slideLayouts/slideLayout2.xml", "name": "Agenda" }
```

### removeLayout

`{layout:<name>|<index>|<path>} — no target`

Deletes a layout no slide is on and that is not its master's last one; move
its slides with `setSlideLayout` first.

```json
{ "op": "removeLayout", "layout": "Quote" }
```
