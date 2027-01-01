// SPDX-License-Identifier: Apache-2.0
// Gives Smooth Skin and Replace Sky their pixel code (docs/spec/image-editor.md, Smooth Skin and
// Replace Sky). Only the filter worker and the command line import it, so no page chunk holds it.
import { useSkies } from '../filters/replace-sky'
import { useSkin } from '../filters/smooth-skin'
import { replaceSky } from './replace-sky'
import { drawSky } from './skies'
import { skyMask } from './sky-mask'
import { smoothedSkin } from './smooth-skin'

useSkin(smoothedSkin)
useSkies({ drawSky, replaceSky, skyMask })
