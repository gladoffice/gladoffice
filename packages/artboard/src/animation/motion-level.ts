// SPDX-License-Identifier: Apache-2.0
// The viewer's motion level (docs/spec/motion.md, 1.5), in a module of its own so a card
// (Home's and the gallery's video cards) reads it without the timeline reduction. It lives in
// the platform package, beside the stored setting, where the shell's icon motion reads it too.
export { motionLevel, type MotionLevel } from '@gladoffice/platform/motion-level'
