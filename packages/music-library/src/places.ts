// SPDX-License-Identifier: Apache-2.0
/**
 * Countries and cultures per style (docs/spec/music-library.md, Places): what a search for
 * "Chinese", "Irish" or "Brazilian" finds, and the Country filter's values. A place id's
 * name and people word are the dictionary's `place_<id>` and `people_<id>`. Countries where
 * a style belongs to one; a well-known region or culture where it does not.
 */
export const STYLE_PLACES: Record<string, readonly string[]> = {
  // background and other genres with a clear home
  'east-asian': ['china', 'japan', 'korea'],
  'bossa-nova': ['brazil'],
  reggae: ['jamaica'],
  'gospel-organ': ['usa'],
  funk: ['usa'],
  disco: ['usa'],
  'contemporary-rnb': ['usa'],
  'trap-beat': ['usa'],
  'surf-rock': ['usa'],
  ska: ['jamaica'],
  'polka-waltz': ['austria', 'czechia', 'poland'],
  'waltz-orchestra': ['austria'],
  // world: East Asia
  'chinese-jiangnan': ['china'],
  'chinese-festive': ['china'],
  'c-pop': ['china', 'taiwan'],
  cantopop: ['hong-kong', 'china'],
  'japanese-traditional': ['japan'],
  'japanese-city-pop': ['japan'],
  'j-pop-anime': ['japan'],
  okinawan: ['okinawa', 'japan'],
  'korean-traditional': ['korea'],
  'k-pop': ['korea'],
  // Central, South and Southeast Asia
  'mongolian-steppe': ['mongolia'],
  'indian-classical': ['india'],
  bollywood: ['india'],
  bhangra: ['punjab', 'india'],
  gamelan: ['indonesia', 'bali'],
  'thai-southeast-asian': ['thailand'],
  vietnamese: ['vietnam'],
  // Middle East
  persian: ['iran'],
  arabic: ['arab-world', 'egypt'],
  turkish: ['turkey'],
  // Europe
  klezmer: ['jewish'],
  celtic: ['ireland', 'scotland', 'celtic'],
  'irish-folk': ['ireland'],
  flamenco: ['spain', 'andalusia'],
  'french-musette': ['france'],
  'italian-tarantella': ['italy'],
  balkan: ['balkans'],
  'nordic-folk': ['scandinavia', 'sweden', 'norway'],
  'slavic-folk': ['slavic', 'russia', 'ukraine', 'poland'],
  greek: ['greece'],
  fado: ['portugal'],
  'german-oompah': ['germany', 'bavaria'],
  // Latin America and the Caribbean
  tango: ['argentina'],
  samba: ['brazil'],
  'cuban-salsa': ['cuba'],
  mariachi: ['mexico'],
  andean: ['andes', 'peru', 'bolivia'],
  caribbean: ['caribbean', 'trinidad'],
  cumbia: ['colombia'],
  reggaeton: ['puerto-rico'],
  dancehall: ['jamaica'],
  // North America
  'country-bluegrass': ['usa'],
  blues: ['usa'],
  'swing-big-band': ['usa'],
  'hip-hop': ['usa'],
  'cajun-zydeco': ['louisiana', 'usa'],
  'boogie-woogie': ['usa'],
  ragtime: ['usa'],
  // Africa
  afrobeat: ['nigeria', 'ghana', 'west-africa'],
  highlife: ['ghana', 'nigeria', 'west-africa'],
  'kora-west-africa': ['west-africa', 'mali', 'senegal'],
  mbira: ['zimbabwe'],
  'south-african': ['south-africa'],
  ethiopian: ['ethiopia'],
  'desert-blues': ['sahara', 'mali'],
  // Oceania
  hawaiian: ['hawaii', 'pacific'],
}

/** World styles without a place of their own: global by nature, or shared by many countries. */
export const PLACELESS_WORLD_STYLES = new Set([
  'tropical-house',
  'medieval-renaissance',
  'sea-shanty',
])

/** "East Asia" → "east-asia" */
export const slug = (text: string): string =>
  text
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
