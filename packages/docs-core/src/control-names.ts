// SPDX-License-Identifier: Apache-2.0
/** What a content control is known by: its w:id and its binding, which w15 has one of its own for. */
export const NAMES = /<w:id\b[^>]*>|<(w\d*):dataBinding\b[^>]*?(?:\/>|>[^]*?<\/\1:dataBinding>)/g
