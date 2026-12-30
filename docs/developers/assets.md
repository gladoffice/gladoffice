<!-- SPDX-License-Identifier: Apache-2.0 -->

# Licences and assets

Which licence covers what in GladOffice, and how to get the files that are not in the Git repository.

## Licences

| What                             | Licence      |
| -------------------------------- | ------------ |
| Code, and text in the app or CLI | Apache-2.0   |
| Templates                        | MIT          |
| Pictures and SVG artwork         | CC0-1.0      |
| Music library scores             | CC0-1.0      |
| Text only on the websites        | CC BY-SA 4.0 |
| Prompts to copy                  | CC0-1.0      |
| Fonts and third-party components | their own    |

What you make with GladOffice's templates, pictures, icons, music and sounds may be used for any
purpose, also a commercial one, without naming GladOffice and without a licence notice. The fonts
in it keep their own licence.

- [Licences and credits](https://gladoffice.com/licenses) lists the components and the fonts.
- [NOTICE.md](../../NOTICE.md) is the notice that goes with every copy of the code.
- [ASSET-MODIFICATIONS.md](../../ASSET-MODIFICATIONS.md) records what was changed in copied
  files.
- [assets-sources.md](../spec/assets-sources.md) says which outside sources are allowed: CC0,
  the public domain and the like, never CC BY.

## Get the files

Pictures, fonts, templates, scores and model files are too large for Git. They are packed into TAR
files on the releases of [gladoffice/assets](https://github.com/gladoffice/assets), and
`packs.json` in the repository names each pack with its SHA-256.

```bash
bun run assets:fetch
bun run assets:status
```

- The first fetch downloads about 9 GB. The packs stay in a cache for all checkouts on the
  computer (`~/.cache/gladoffice/packs` on Linux), so another checkout takes little space and
  time.
- Run it again after each pull. It downloads only the packs that changed.
- `bun run assets:fetch --group fonts` fetches one group.
- The files in the checkout are read-only links into the cache. Never edit one in place.

## Change the templates or the music

Their sources are plain files in `gladoffice/assets`. Clone it beside the checkout, copy the
files in, change them and copy them back:

```bash
git clone https://github.com/gladoffice/assets ../assets
bun run assets:edit templates
bun run assets:save templates
```

Then commit the change in the clone. `music` works the same way. Making and uploading a new pack
is part of the project's own release work ([tools/packs](../../tools/packs/README.md)).
