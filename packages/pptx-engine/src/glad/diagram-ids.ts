// SPDX-License-Identifier: Apache-2.0
/**
 * GenOffice's names for its SmartArt layouts, colours and styles, as a file it wrote has them.
 * The vendor rules (tools/upstream.mjs) give the engine our names, so its diagrams are read
 * under those; every part of a file is renamed, as a data part names its layout part.
 */
export const ownDiagramIds = (xml: string): string =>
  xml.replaceAll('urn:genoffice/officeart/', 'urn:gladoffice/officeart/')
