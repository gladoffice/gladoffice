// SPDX-License-Identifier: Apache-2.0
/** Preserve legacy signature width unless a caller requests small document artwork. */
export function imageStampSize(
  image: { width: number; height: number },
  page: { width: number; height: number },
  preferredWidth?: number,
): { width: number; height: number } {
  const desired =
    preferredWidth !== undefined && Number.isFinite(preferredWidth) && preferredWidth > 0
      ? preferredWidth
      : 150;
  const width = Math.min(desired, page.width * 0.4);
  const height = (width * image.height) / Math.max(1, image.width);
  const fit = height > page.height ? page.height / height : 1;
  return { width: width * fit, height: height * fit };
}
