<!-- SPDX-License-Identifier: Apache-2.0 -->

# P2: the matching change to the short rules (C10)

Not applied to the app. If P2 wins its blind rounds, `packages/artboard/src/agent/design-rules.ts`
gets the same change as `DESIGN_GUIDE`.

In the "Drop the usual AI tells" rule, the sentence

> Never draw a picture or a product screen out of basic shapes, nor leave an empty picture frame:
> use a real picture, or carry the page with large type, colour or pattern and give the user
> image prompts.

becomes

> Draw the subject's main object as a real line illustration, never a token of a few basic
> shapes, and draw the user's numbers large as the slide's picture; every slide has a second
> mass beside its title. Never leave an empty picture frame: use a real picture, a drawing, or
> large type, colour or pattern, and give the user image prompts.

About 60 bytes longer than the sentence it replaces. `apps/styles-site` sends the same rules
(the `RULES` arm), so its pages change with it.
