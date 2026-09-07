// DeepSeek V4 Pro max — 50-template batch, g2053–g2102
// Run as a Workflow: the orchestrator pre-assigns every slot.
// Import `meta` to inspect the workflow, then call `run({ phase, pipeline, agent, log })`.
// The workflow host supplies these helpers; importing this module does not start generation.

export const meta = {
  name: 'deepseek-v4-pro-max-50',
  description:
    '50 DeepSeek V4 Pro max templates, demand-weighted categories, 21 languages, ~50 distinct subjects',
  phases: [{ title: 'Author', detail: 'one agent per slot, max effort' }],
}

// ─── category → file prefix ───
function pfx(cat) {
  if (cat === 'social-story') return 'story'
  if (cat === 'youtube-thumbnail') return 'youtube'
  return cat
}

// ─── SLOT TABLE (50 slots, hand-crafted creative briefs) ───
const SLOTS = [
  // ═══ social-post ×4 ═══
  {
    cat: 'social-post',
    g: 2053,
    stem: 'turkish-spice-bazaar-misir-carsisi',
    langs: ['tr'],
    region: 'Türkiye / Istanbul',
    brief: `Istanbul Mısır Çarşısı spice-bazaar social carousel cover. Warm terracotta #c67b42 + saffron gold #f0b32e + deep indigo #1e2350 + cream #fdf8f0. Hero: a radial saffron-gold glow behind a circular image frame showing heaped baharat. Decorative eight-pointed Seljuk star motifs at 8% opacity. Turkish copy: "BAHARATIN BAŞKENTİ / Mısır Çarşısı'nda Bir Gün". Fonts: display = Playfair Display 800 for the kicker, body = Fira Sans 500. Signature: a thin indigo frame-border with corner star-4 ornaments. On-canvas copy in Turkish.`,
  },
  {
    cat: 'social-post',
    g: 2054,
    stem: 'senegalese-teranga-wax-print',
    langs: ['fr'],
    region: 'Sénégal / Dakar',
    brief: `Dakar fashion-week social post, bold West African wax-print aesthetic. Palette: burnt orange #d4652b + sunflower #f7c844 + teal #0d6b6b + cream #fef9ee. Repeating diamond motifs (rotated squares at 15% opacity) as background pattern. Central hero image circle framed by a burst-12 in sunflower. French copy: "TERANGA / La mode dakaroise rayonne". Fonts: display = Montserrat 800, accent = Cormorant Garamond 700 italic. Signature: a wave shape in teal at the bottom edge acting as a footer ribbon.`,
  },
  {
    cat: 'social-post',
    g: 2055,
    stem: 'icelandic-knit-lopapeysa-yarn',
    langs: ['en'],
    region: 'Iceland / Reykjavík',
    brief: `Icelandic wool-knitting co-op social post, Nordic minimalism with lopapeysa yoke-pattern motifs. Palette: natural oatmeal #e8dfd3 + charcoal #373b40 + rust #b8553a + moss #5c7a5a. A repeating yoke-pattern band (small diamond/triangle shapes) across the top third. Central hero image with rounded-rect frame, thin charcoal stroke. Copy: "ULLARVINUR / The Lopapeysa Circle". Fonts: display = Barlow Condensed 600, body = Lora 400. Signature: three small leaf shapes in moss green staggered along the bottom.`,
  },
  {
    cat: 'social-post',
    g: 2056,
    stem: 'vietnamese-water-puppet-mua-roi-nuoc',
    langs: ['vi'],
    region: 'Việt Nam / Hà Nội',
    brief: `Hà Nội water-puppet theatre social post, lacquer-painting aesthetic. Palette: crimson lacquer #b5343a + gold leaf #d4a843 + deep teal-water #1a5c63 + warm cream #faf3e0. Central hero image in a rounded-rect frame with a gold stroke. Top decorative band: five semicircles evoking temple roof tiles. Vietnamese copy: "MÚA RỐI NƯỚC / Hồn Việt trên mặt nước". Fonts: display = Be Vietnam (use Google Sans Flex 700 as closest available — actually use Be Vietnam Pro from Google Fonts… use Outfit 700 for display since Be Vietnam not cataloged, with Noto Serif 400 for body text). Actually — use Playfair Display 800 for display Latin + Noto Sans 700 for body to keep vi-subset coverage. Wait — AUTH LIST: for vi subset fonts, use Baloo 2 700 for display, Lora 400 for body. Signature: five droplet shapes (water splashes) ascending from bottom.`,
  },

  // ═══ social-story ×4 ═══
  {
    cat: 'social-story',
    g: 2057,
    stem: 'argentine-mate-ritual-gaucho',
    langs: ['es'],
    region: 'Argentina / Entre Ríos',
    brief: `Argentine mate-ritual story frame, gaucho heritage aesthetic. Palette: warm leather #8b5e3c + yerba green #5d8942 + cream #f5f0e6 + iron-grey #3d3d3d. Soft radial glow center-left. A curved ribbon shape across the top holding the title. Hero image: circular mate cup with bombilla. Spanish copy: "EL RITUAL / Del mate y la ronda gaucha". Fonts: display = Libre Baskerville 700, body = Nunito Sans 400. Signature: a thin iron-grey line rule at bottom with a small star-4 ornament at center.`,
  },
  {
    cat: 'social-story',
    g: 2058,
    stem: 'bhutanese-archery-dha-tsen',
    langs: ['en'],
    region: 'Bhutan / Thimphu',
    brief: `Bhutanese traditional archery tournament story, Himalayan textile aesthetic. Palette: maroon #7a1e2e + saffron #e8a830 + pine #2d5a3f + off-white #faf7f0. Border inspired by Bhutanese kira weaving: a row of small diamond shapes in alternating maroon/saffron along top and bottom edges. Central hero image with soft rounded corners. Copy: "DHA TSEN / Bhutan's National Arrow". Fonts: display = Cormorant Garamond 600, body = Inter 400. Signature: a pair of crossed-line shapes suggesting arrows at the top-right corner.`,
  },
  {
    cat: 'social-story',
    g: 2059,
    stem: 'norwegian-stave-church-solstice',
    langs: ['en'],
    region: 'Norway / Borgund',
    brief: `Norwegian stave-church midsummer story, dark Nordic romantic aesthetic. Palette: tar-black #1a1a1d + pine #2d5330 + gold #c4a03e + mist-grey #d5d3cf. Dramatic vertical composition: a tall central image frame with peaked "roof" shape (triangle above a rect). The carved-dragon silhouette motif: two small crescent shapes flanking. Copy: "SOLSTICE AT BORGUND / Light Through the Dragon's Eye". Fonts: display = Cinzel 500, body = Roboto Slab 300. Signature: vertical hairline frame-border lines on both sides creating a narrow column feel.`,
  },
  {
    cat: 'social-story',
    g: 2060,
    stem: 'balinese-gamelan-gong-kebyar',
    langs: ['id'],
    region: 'Indonesia / Bali',
    brief: `Balinese gamelan gong kebyar ensemble story, temple-relief aesthetic. Palette: gilded bronze #b5893e + volcanic grey #3a3530 + temple-stone cream #f2ead8 + deep red #8b1e1e. Ornamental top band: repeating scalloped-edge shapes in bronze at 20% opacity. Central hero image in rectangular frame with ornate corners (corner brackets from small right-triangle shapes). Indonesian copy: "GONG KEBYAR / Jiwa Gamelan Bali". Fonts: display = Playfair Display 800, body = Work Sans 400. Signature: a row of five small circle shapes (like gong knobs) below the title.`,
  },

  // ═══ presentation ×4 (5-page decks) ═══
  {
    cat: 'presentation',
    g: 2061,
    stem: 'basque-cider-house-sidreria-pitch',
    langs: ['es', 'eu'],
    region: 'Basque Country / Astigarraga',
    brief: `Basque cider-house investment pitch deck, 5 pages. Industrial-rustic meets modern Basque minimalism. Palette: apple-green #6b8f3a + fermented-amber #c17a2e + steel #4a4d52 + off-white #faf8f3. Cover: large "SAGARDOTEGIA" title in Barlow Condensed 800 with a txotx cider-stream motif (three diagonal line segments suggesting pouring). Inner slides: clean grid with green accent rules. Signature: a small wave shape across the bottom of every slide footer. Fonts: display = Barlow Condensed 700, body = Inter 400. Some Basque phrases (Gure Sagardoa / Txotx!) mixed with Spanish deck copy.`,
  },
  {
    cat: 'presentation',
    g: 2062,
    stem: 'singapore-hawker-culture-unesco-deck',
    langs: ['en', 'zh-Hans'],
    region: 'Singapore',
    brief: `Singapore hawker-culture UNESCO heritage education deck, 5 pages. Peranakan-tile geometry meets modern editorial. Palette: Peranakan blue #1e5f8a + tile-pink #d4917a + white #fefefe + charcoal #2c2f33. Cover: a grid of four hexagonal "tile" shapes in alternating blue/pink at 30% opacity behind the title. Inner slides: generous whitespace, left-aligned titles, hexagonal bullet markers. Bilingual decorative touches: some kopitiam terms in parentheses. Fonts: display = Outfit 700, body = Inter 400. Signature: a row of small hexagon shapes as a slide-divider line.`,
  },
  {
    cat: 'presentation',
    g: 2063,
    stem: 'ethiopian-coffee-ceremony-buna-export',
    langs: ['en'],
    region: 'Ethiopia / Addis Ababa',
    brief: `Ethiopian specialty-coffee export business deck, 5 pages. Ethiopian textile border meets modern luxury. Palette: Ethiopian green #2d7640 + coffee-berry red #b3332a + gold #c99b3d + warm ivory #f9f4e8. Cover: a border pattern of small diamond shapes (like tibeb weaving) in green + gold. Central circular image of a jebena pot. Inner slides: generous margins, gold accent rules. Signature: a small crown shape watermark on the cover. Fonts: display = Cormorant Garamond 700, body = DM Sans 400.`,
  },
  {
    cat: 'presentation',
    g: 2064,
    stem: 'portuguese-azulejo-tile-atelier-deck',
    langs: ['pt'],
    region: 'Portugal / Porto',
    brief: `Porto azulejo tile atelier business deck, 5 pages. Blue-white tile aesthetic meets clean Portuguese modernism. Palette: azulejo blue #1e4785 + white #fefefe + warm cream #f7f4eb + terracotta accent #c47a4d. Cover: a geometric tile pattern (grid of 9 squares with rotated diamond insets at 15% opacity) behind title. Portuguese copy for headings. Signature: a thin frame-border with quarter-circle corner ornaments. Fonts: display = Fraunces 700, body = Inter 400.`,
  },

  // ═══ mobile-video ×3 (vertical 1080×1920) ═══
  {
    cat: 'mobile-video',
    g: 2065,
    stem: 'polynesian-tatau-tattoo-reel',
    langs: ['en'],
    region: 'Samoa / Apia',
    brief: `Samoan tatau (traditional tattoo) artist reel cover, Pacific geometric aesthetic. Palette: kava-bowl brown #5c3d2e + coconut-cream #faf5ed + ocean-teal #1c6b73 + tapa-cloth ochre #c4945b. Vertical 1080×1920. Central hero circle with tatau pattern-like decorative elements: repeating small triangles and chevron shapes radiating from edges. Copy: "TATAU / The Living Ink of Samoa". Fonts: display = Playfair Display SC 700, body = Raleway 400. Signature: a row of five small triangle shapes (like tatau comb teeth) across the top.`,
  },
  {
    cat: 'mobile-video',
    g: 2066,
    stem: 'czech-glassblowing-sklo-reel',
    langs: ['cs', 'en'],
    region: 'Czech Republic / Bohemia',
    brief: `Bohemian crystal glassblowing workshop reel, luminous glass-furnace aesthetic. Palette: furnace-amber #e8872a + crystal-clear #eef4f8 + deep furnace-black #1a1410 + cobalt-glass #2a5cbf. Vertical 1080×1920. Dark background with warm amber radial glow center, suggesting furnace light. Central hero image in elegant rounded-rect. Czech+English copy: "ČESKÉ SKLO / Bohemian Crystal". Fonts: display = Cormorant Garamond 600, body = Inter 300. Signature: three sparkle shapes at varying scales suggesting light on cut crystal.`,
  },
  {
    cat: 'mobile-video',
    g: 2067,
    stem: 'colombian-cumbia-gaitero-reel',
    langs: ['es'],
    region: 'Colombia / San Jacinto',
    brief: `Colombian cumbia gaitero music reel cover, Caribbean folk aesthetic. Palette: tropical-sunset coral #e0563a + palm-green #3d7340 + sand #e8d5b0 + night-sky #1b2a40. Vertical 1080×1920. Top third: a row of wave shapes suggesting the Caribbean coast. Central circular hero image with flame-like burst-12 behind it. Spanish copy: "CUMBIA GAITERO / El latido del río Magdalena". Fonts: display = Lilita One 400, body = Nunito Sans 400. Signature: two small flame/lightning shapes flanking the title.`,
  },

  // ═══ youtube-thumbnail ×3 ═══
  {
    cat: 'youtube-thumbnail',
    g: 2068,
    stem: 'greek-olive-oil-tasting-kalamata',
    langs: ['el'],
    region: 'Greece / Kalamata',
    brief: `Greek olive-oil sommelier tasting YouTube thumbnail, Aegean blue-white aesthetic. Palette: Aegean blue #1c5fa0 + olive-leaf green #5e7d3e + white #fefefe + warm gold #c4943d. Hero: large circular image of olive-oil bottle + bread. A thick diagonal banner (ribbon shape) across lower-left with the hook. Greek copy: "TO KALO ΛΑΔΙ / Γευσιγνωσία Καλαμάτα". Fonts: display = Roboto Slab 800, body = Roboto 500. Signature: an olive-branch motif — leaf shape ×2 flanking the title, with small circle "olives".`,
  },
  {
    cat: 'youtube-thumbnail',
    g: 2069,
    stem: 'jamaican-jerk-pitmaster-smoke',
    langs: ['en'],
    region: 'Jamaica / Boston Bay',
    brief: `Jamaican jerk pitmaster cook-off YouTube thumbnail, smoke-and-fire Caribbean aesthetic. Palette: smoke-charcoal #1f1c18 + scotch-bonnet orange #e85d2c + pimento-wood brown #6b4226 + tropical-yellow #f5c842. Dark smoky background with warm orange radial glow lower-right. Hero: large circular image of jerk drum-pan. Large bold hook text with thick stroke outline. Copy: "PITMASTER / Boston Bay Jerk War". Fonts: display = Bebas Neue 400, body = Barlow Condensed 600. Signature: flame shapes (three small droplet shapes in orange/yellow) rising from bottom edge.`,
  },
  {
    cat: 'youtube-thumbnail',
    g: 2070,
    stem: 'kabuki-backstage-kumadori-makeup',
    langs: ['ja'],
    region: 'Japan / Tokyo',
    brief: `Kabuki kumadori makeup backstage documentary YouTube thumbnail, Edo-period theatrical aesthetic. Palette: kabuki-red #c4281c + indigo-noren #1c2850 + gold-obi #c4943d + rice-paper #faf6ed. Hero: large circular image of kumadori face stripes. A bold banner across the bottom with the hook text. Japanese copy: "隈取の秘密 / 歌舞伎の舞台裏". Fonts: display = Noto Sans JP 900, accent = Yuji Mai 400. Signature: a fan shape (semicircle with radiating lines) in the corner.`,
  },

  // ═══ flyer ×3 ═══
  {
    cat: 'flyer',
    g: 2071,
    stem: 'burmese-thanaka-festival-taunggyi',
    langs: ['en'],
    region: 'Myanmar / Taunggyi',
    brief: `Taunggyi thanaka festival flyer, Burmese gold-leaf + lacquer aesthetic. Palette: gold-leaf #d4a843 + thanaka-cream #f8f0dd + deep teak #5c3d2e + vermilion #c43a28. Central panel: rounded-rect card with decorative top border of small diamond shapes. Decorative peacock-motif elements (small fan shapes). Copy: "THANAKA FESTIVAL / Taunggyi · Full Moon of Tazaungmon". Fonts: display = Playfair Display 700, body = Inter 400. Signature: a frame-border in gold with small circle corner ornaments.`,
  },
  {
    cat: 'flyer',
    g: 2072,
    stem: 'georgian-supra-feast-tbilisi-popup',
    langs: ['en', 'ka'],
    region: 'Georgia / Tbilisi',
    brief: `Tbilisi supra (Georgian feast) pop-up restaurant flyer, Georgian alphabet meets modern bistro. Palette: Georgian-wine red #8b1a2b + vine-green #4a6b3a + parchment #f7f2e2 + charcoal #2c2825. Central decorative element: a grapevine motif (wave shape + small circle "grapes"). Bold mkhedruli script lettering for the restaurant name. Copy: "SUPRA / A Georgian Feast in Brooklyn · Tamada: Gio Khutsishvili". Fonts: display = Playfair Display 800, body = Fira Sans 400. Signature: vine-leaf shapes (leaf + small circles) as a top-border garland.`,
  },
  {
    cat: 'flyer',
    g: 2073,
    stem: 'lao-pii-mai-water-festival-luang-prabang',
    langs: ['en'],
    region: 'Laos / Luang Prabang',
    brief: `Luang Prabang Pii Mai (Lao New Year) water festival flyer, temple-gold + river-blue aesthetic. Palette: temple-gold #d4a843 + Mekong-blue #2c7a9a + frangipani-white #faf6ed + monk-robe saffron #e8782a. Central panel: rounded-rect card on a layered background of soft blob shapes in blue/gold at 15% opacity. Decorative top element: three semicircle shapes evoking temple rooflines. Copy: "PII MAI LAO / Luang Prabang Water Festival · April 13–15". Fonts: display = Cinzel 500, body = DM Sans 400. Signature: frangipani flower motif (flower-5 shape at small scale, repeated ×3).`,
  },

  // ═══ infographic ×3 ═══
  {
    cat: 'infographic',
    g: 2074,
    stem: 'global-olive-oil-production-mediterranean',
    langs: ['en'],
    region: 'Mediterranean',
    brief: `Global olive-oil production infographic, Mediterranean terracotta-and-olive editorial aesthetic. Palette: terracotta #c17a4e + olive #5d7a3a + cream #faf6ee + charcoal #33302b. Long vertical scroll (1296×2400). Top: bold title + stats cards in rounded-rect panels. Middle: a horizontal bar-chart section using pill shapes of proportional widths. Bottom: a map-section showing Mediterranean basin with country callouts. Data is fictional but realistic. Fonts: display = Fraunces 700, body = Inter 400, data labels = Inter 600. Signature: olive-branch divider (leaf shapes alternating with small circles).`,
  },
  {
    cat: 'infographic',
    g: 2075,
    stem: 'world-fermented-foods-kimchi-kombucha-miso',
    langs: ['en', 'ko', 'ja'],
    region: 'Global',
    brief: `World fermented foods comparison infographic, warm earthy probiotic aesthetic. Palette: kimchi-red #c2322a + kombucha-amber #d4913d + miso-brown #7a5c3e + cream #faf6ee. Long vertical (1296×2400). Three-column comparison layout with circular hero images for each food. Fun fact callouts in pill-shaped badges. Fermentation-time bars using horizontal pill shapes. Multilingual labels (kimchi in Korean: 김치, miso in Japanese: 味噌, kombucha in English). Fonts: display = DM Serif Display 400, body = Inter 400, CJK labels = Noto Sans KR / Noto Sans JP 500. Signature: three small bubble shapes rising from each food section (fermentation bubbles).`,
  },
  {
    cat: 'infographic',
    g: 2076,
    stem: 'coral-reef-restoration-methods-compared',
    langs: ['en'],
    region: 'Global / Ocean conservation',
    brief: `Coral reef restoration methods comparison infographic, ocean-conservation editorial aesthetic. Palette: deep-ocean #0d3b56 + coral-healthy #e8654a + seagrass #4a8c6f + white #fefefe. Vertical 1296×2200. Top: bold title with a coral-branch decorative element (branching line of small circle shapes). Three method-cards in rounded-rect panels with icon-like shape markers (star-5 for effectiveness, clock-like ring for time). A comparison table section at bottom using thin line rules. Fonts: display = Barlow Condensed 700, body = Inter 400. Signature: wave shape at the very bottom footer.`,
  },

  // ═══ resume ×3 ═══
  {
    cat: 'resume',
    g: 2077,
    stem: 'swiss-modernist-ux-researcher-cv',
    langs: ['en', 'de'],
    region: 'Switzerland / Zürich',
    brief: `Zürich-based UX researcher CV, Swiss-modernist typographic aesthetic. Palette: helvetica-black #1a1a1d + white #fefefe + grid-grey #e5e5e5 + accent-slate #4a5568. Single-page 1296×1728. Clean two-column layout: left narrow sidebar (30%) with a subtle grey background strip, right main content with generous whitespace. Timeline entries separated by thin horizontal rules. Name in large display type. Some German section labels (Berufserfahrung / Ausbildung). Fonts: display = Inter Tight 700, body = Inter 400, mono labels = JetBrains Mono 500. Signature: a single thin vertical rule separating the sidebar.`,
  },
  {
    cat: 'resume',
    g: 2078,
    stem: 'italian-fashion-curator-creativo-cv',
    langs: ['it'],
    region: 'Italy / Milano',
    brief: `Milan fashion curator CV, elegant Italian editorial aesthetic. Palette: warm-ivory #faf6ed + editorial-black #1e1b18 + terracotta-accent #c47a4d + soft-gold #c4a03e. Single-page 1296×1728. Centered single-column layout with very generous margins (10%). Name in elegant serif display, section dividers are thin gold line rules. Timeline in a clean vertical stack. Italian section labels (Esperienza / Formazione / Competenze). Fonts: display = Bodoni Moda 600, body = Inter 300. Signature: a small gold seal-fine shape as a personal monogram placeholder at top center.`,
  },
  {
    cat: 'resume',
    g: 2079,
    stem: 'dutch-circular-economy-consultant-cv',
    langs: ['nl'],
    region: 'Netherlands / Amsterdam',
    brief: `Amsterdam circular-economy consultant CV, Dutch functionalist + sustainability aesthetic. Palette: canal-blue #2c5a7a + bike-lane-green #5a8a4a + paper-white #fefefe + dark-grey #3a3d40. Single-page 1296×1728. Clean two-column: left skills/contact column with green accent dots for skill levels, right experience column. Timeline with green vertical rule connecting entries. Dutch labels (Werkervaring / Opleiding / Vaardigheden). Fonts: display = Work Sans 600, body = Inter 400. Signature: three small circle shapes in green (sustainability loop motif) at the header.`,
  },

  // ═══ logo ×3 ═══
  {
    cat: 'logo',
    g: 2080,
    stem: 'mediterranean-coral-conservation-npo-mark',
    langs: ['en'],
    region: 'Mediterranean',
    brief: `Mediterranean coral-conservation NPO logo mark, organic-minimalist marine aesthetic. Palette: coral #e8654a + deep-sea #0d4c63 + white #fefefe. Clean mark: a stylized coral branch built from small circle + droplet shapes arranged in a branching pattern, combined with a ring shape suggesting protection. Wordmark below in elegant sans. Square canvas 800×800. Fonts: Outfit 500 for wordmark. Signature: the coral branch mark is the hero — organic, recognizable at small scale, conveys growth + protection.`,
  },
  {
    cat: 'logo',
    g: 2081,
    stem: 'kyoto-tea-house-mon-kamon-mark',
    langs: ['ja'],
    region: 'Japan / Kyoto',
    brief: `Kyoto tea-house kamon (家紋) inspired logo mark, Japanese heraldic-minimalist aesthetic. Palette: matcha-green #5c824a + sumi-black #1c1a18 + rice-paper #faf6ed. Clean circular mark: a stylized tea-leaf arrangement inside a ring, evoking a traditional family crest. Shape vocabulary: leaf shapes rotated in symmetry + ring frame. Japanese house name below in horizontal layout. Square canvas 800×800. Fonts: Noto Serif JP 500 for the kanji name. Signature: the circular kamon mark reads as both traditional and contemporary.`,
  },
  {
    cat: 'logo',
    g: 2082,
    stem: 'nordic-sauna-bathhouse-mark',
    langs: ['fi'],
    region: 'Finland / Helsinki',
    brief: `Helsinki sauna bathhouse logo mark, Nordic minimalist-organic aesthetic. Palette: birch-wood #d4c9b8 + charcoal #2c2a27 + steam-white #faf8f4 + löyly-red #c4553a. Clean mark: three ascending wave/steam shapes above a horizontal bar (bench), simple and iconic. Finnish name below. Square canvas 800×800. Fonts: Sora 600 for the wordmark. Signature: the steam-wave mark is stripped to absolute essentials — three curved lines above a straight line.`,
  },

  // ═══ business-card ×3 ═══
  {
    cat: 'business-card',
    g: 2083,
    stem: 'moroccan-zellige-tile-studio-card',
    langs: ['fr', 'ar'],
    region: 'Morocco / Marrakech',
    brief: `Marrakech zellige tile atelier business card, Moroccan geometric splendor. Palette: zellige-blue #1e5f8a + terracotta #c4794a + white #fefefe + gold-accent #c9a03d. Horizontal 1296×864. Front: name in elegant French serif, a zellige star pattern (8-point star built from overlapping squares rotated 45°) as a subtle background element at 10% opacity. Back: contact details, Arabic script for the Arabic name version. Fonts: display = Playfair Display 700, body = Inter 400, Arabic = Noto Naskh Arabic 500. Signature: the zellige star pattern background on the front face.`,
  },
  {
    cat: 'business-card',
    g: 2084,
    stem: 'peruvian-alpaca-textile-weaver-card',
    langs: ['es'],
    region: 'Perú / Cusco',
    brief: `Cusco alpaca-textile weaving studio business card, Andean textile aesthetic. Palette: alpaca-cream #f5f0e4 + Andean-red #b8452e + mountain-grey #5c5548 + indigo #2c3050. Horizontal 1296×864. Front: name with a decorative top-border band of small diamond shapes (like Andean textile patterns) in red + indigo. A subtle llama/alpaca silhouette (built from a small blob-2 shape). Spanish copy. Fonts: display = Cormorant Garamond 600, body = Nunito Sans 400. Signature: the textile-pattern band across the top edge.`,
  },
  {
    cat: 'business-card',
    g: 2085,
    stem: 'kerala-ayurveda-wellness-clinic-card',
    langs: ['en', 'ml'],
    region: 'India / Kerala',
    brief: `Kerala Ayurveda wellness clinic business card, Ayurvedic herbal + Kerala backwaters aesthetic. Palette: neem-green #5c824a + turmeric-gold #d4a03d + coconut-cream #faf6ed + deep-wood #4a3525. Horizontal 1296×864. Front: elegant serif name with a decorative leaf-motif border along the left edge (small leaf shapes alternating up-down). A subtle palm-frond silhouette. English + Malayalam text. Fonts: display = Cormorant Garamond 700, body = Inter 400. Signature: the vertical leaf-border on the left side.`,
  },

  // ═══ poster ×2 ═══
  {
    cat: 'poster',
    g: 2086,
    stem: 'mexican-alebrije-folk-art-exhibition',
    langs: ['es'],
    region: 'México / Oaxaca',
    brief: `Oaxaca alebrije folk-art exhibition poster, vibrant Mexican fantastical aesthetic. Palette: magenta #c4245e + lime #7db83a + cobalt #2c5fc4 + marigold #e8a830 + deep-indigo #1c1840. 1296×1728. Dark indigo background with explosive color bursts (burst-12 shapes at varying scales and colors, 8-15% opacity). Central hero image area framed by a decorative pennant/banner shape. Bold Spanish display type. Copy: "ALEBRIJES / Sueños Tallados en Madera · Museo de Arte Popular Oaxaca". Fonts: display = Lilita One 400, body = Nunito Sans 600. Signature: four small star-4 shapes in different colors scattered like confetti.`,
  },
  {
    cat: 'poster',
    g: 2087,
    stem: 'scottish-isle-of-skye-dark-sky-festival',
    langs: ['en', 'gd'],
    region: 'Scotland / Isle of Skye',
    brief: `Isle of Skye Dark Sky Festival poster, Scottish Highland celestial aesthetic. Palette: highland-night #0d1130 + aurora-green #4a8c6f + aurora-purple #6c5c9c + star-white #faf8f4 + heather #8c7a9c. 1296×1728. Dramatic dark night-sky background with aurora borealis effect (three diagonal wave shapes in green/purple at very low opacity, 8-12%, blending). Star field: 15-20 small star-4 and sparkle shapes at varying sizes and opacities. Bold title in elegant serif. Copy: "DARK SKY FESTIVAL / An T-Eilean Sgitheanach · Fèis nan Reul". Fonts: display = Cinzel 500, body = Inter 300. Signature: the aurora wave bands across the sky.`,
  },

  // ═══ invitation ×2 ═══
  {
    cat: 'invitation',
    g: 2088,
    stem: 'taiwanese-tea-harvest-spring-invitation',
    langs: ['zh-Hant'],
    region: 'Taiwan / Alishan',
    brief: `Alishan spring tea-harvest invitation, Taiwanese tea-culture 茶席 aesthetic. Palette: tea-green #6b8a5a + bamboo-cream #f5f0e2 + mountain-mist #c8d0c0 + clay-pot-brown #7a5040. 1296×1728. Elegant vertical composition with a misty watercolor-feel background (soft blob-2 and blob-3 shapes in pale green at 8% opacity). Central content panel on a cream rounded-rect card with generous padding. Small tea-leaf decorative motifs (leaf shapes in tea-green) at the corners. Traditional Chinese copy: "春茶邀約 / 阿里山高山茶 · 清明前採製". Fonts: display = Noto Serif TC 600 for the title, body = Noto Sans TC 300. Signature: four leaf shapes at the card corners.`,
  },
  {
    cat: 'invitation',
    g: 2089,
    stem: 'nigerian-owambe-iro-and-buba-wedding',
    langs: ['en', 'yo'],
    region: 'Nigeria / Lagos',
    brief: `Lagos Yorùbá owambe wedding invitation, Nigerian aso-oke textile + gold-foil luxury aesthetic. Palette: royal-purple #5c2070 + aso-oke-gold #d4a843 + ivory #faf6ed + coral-accent #e8654a. 1296×1728. Luxe layered design: a deep purple background with subtle gold geometric pattern (small diamond shapes in gold at 12% opacity). Central ivory card panel with decorative gold frame-border. Bold couple names in elegant display serif. Some Yorùbá phrases (Ẹ kú ìgbéyàwó). Fonts: display = Playfair Display SC 700, body = Cormorant Garamond 400. Signature: the gold geometric background pattern + a small crown shape above the couple names.`,
  },

  // ═══ card ×2 ═══
  {
    cat: 'card',
    g: 2090,
    stem: 'lebanese-eid-al-fitr-moubarak-card',
    langs: ['ar'],
    region: 'Lebanon / Beirut',
    brief: `Eid al-Fitr greeting card, Lebanese celebration aesthetic with mashrabiya geometry. Palette: deep-navy #1c2a40 + gold #c9a03d + cream #faf6ed + olive #6b8a4a. 1296×1728. Elegant mashrabiya-inspired geometric pattern (interlocking circles + diamond shapes in gold at 15% opacity) as background. Central decorative medallion (ring + seal-fine) in gold. Arabic calligraphy-style display text: "عيد مبارك / كل عام وأنتم بخير". Fonts: display = Noto Naskh Arabic 700, body = Cairo 400. Signature: the central medallion + a crescent moon shape at the top.`,
  },
  {
    cat: 'card',
    g: 2091,
    stem: 'swedish-midsommar-krans-flower-card',
    langs: ['sv'],
    region: 'Sweden / Dalarna',
    brief: `Swedish Midsommar flower-wreath greeting card, Dalarna folk-painting (kurbits) aesthetic. Palette: midsummer-green #5c8a4a + daisy-white #faf8f4 + cornflower-blue #4c7cc4 + strawberry-red #c43a3a + birch #d4c9b8. 1296×1728. A decorative flower-wreath motif around the central message: 10-12 small flower-5 shapes arranged in a ring at varying sizes and rotations, in green/blue/red/white. Central text on a soft cream ground. Swedish copy: "GLAD MIDSOMMAR / En krans av blomster till dig". Fonts: display = Fraunces 600, body = Inter 300. Signature: the flower-5 wreath circle.`,
  },

  // ═══ announcement ×2 ═══
  {
    cat: 'announcement',
    g: 2092,
    stem: 'south-african-karoo-biltong-launch',
    langs: ['en', 'af'],
    region: 'South Africa / Karoo',
    brief: `Karoo biltong brand launch announcement, South African farm-style butcher aesthetic. Palette: biltong-brown #6b3a2a + Karoo-dust #c4a882 + cream #faf5ed + spice-red #b8452e. 1296×1728. Rustic-chic design: a kraft-paper-texture feel (cream background with subtle noise conveyed by small scattered dot shapes at 3% opacity). A bold central banner (ribbon shape) in biltong-brown holding the headline. Product hero image area with rounded-rect frame. Copy: "DIE KAROO BILTONG CO. / Now Open · Stellenbosch". Fonts: display = Bebas Neue 400, body = Inter 400. Signature: a pair of small horn-like shapes (crescents) flanking the logo mark.`,
  },
  {
    cat: 'announcement',
    g: 2093,
    stem: 'chilean-observatory-cosmic-discovery',
    langs: ['es'],
    region: 'Chile / Atacama',
    brief: `Atacama observatory cosmic-discovery announcement, astronomical-data aesthetic meets desert-night minimalism. Palette: observatory-white #fefefe + Atacama-night #0a0e1a + data-cyan #00b4d8 + copper-desert #c4794a. 1296×1728. Dark background with a data-visualization feel: thin white line rules suggesting spectrometer readings across the top. Central circular hero image area with a thin ring frame. Spanish copy: "NUEVO EXOPLANETA / El Observatorio Paranal Anuncia". Fonts: display = Oxanium 500, body = Inter 300. Signature: three horizontal line segments of varying lengths (like spectrum lines) at the header.`,
  },

  // ═══ quote ×2 ═══
  {
    cat: 'quote',
    g: 2094,
    stem: 'persian-rumi-poetry-hafez-garden',
    langs: ['en'],
    region: 'Iran / Shiraz',
    brief: `Rumi poetry quote card, Persian garden miniature-painting aesthetic. Palette: Persian-blue #2c5f8a + rose-garden #c47a7a + gold-illumination #d4a843 + parchment #f7f2e2. 1296×1728. Elegant central quote panel on a parchment-toned card. Decorative Persian floral border: repeating small leaf and flower-5 shapes along top and bottom in blue + rose at 18% opacity. A large decorative quote-mark shape at the opening. Rumi quote in elegant serif italic, attributed below. Fonts: display = Cormorant Garamond 500 italic, attribution = Inter 400. Signature: the Persian floral border pattern + a large opening quote-mark.`,
  },
  {
    cat: 'quote',
    g: 2095,
    stem: 'brazilian-paulo-freire-pedagogy-quote',
    langs: ['pt'],
    region: 'Brazil',
    brief: `Paulo Freire pedagogy quote card, Brazilian modernist + street-mural aesthetic. Palette: tropical-green #3d8c40 + earth-clay #c4794a + paper #faf6ed + deep-charcoal #2c2825. 1296×1728. Bold typographic treatment: the quote in large display type with generous line-height. A bold geometric accent: two thick vertical bars (rect shapes) in green and clay on the left margin. Portuguese quote in Portuguese. Fonts: display = Fraunces 700, body = Inter 400. Signature: the two bold vertical margin bars (Brazilian modernist graphic device).`,
  },

  // ═══ certificate ×2 ═══
  {
    cat: 'certificate',
    g: 2096,
    stem: 'wine-spirit-sommelier-wset-certificate',
    langs: ['en', 'fr'],
    region: 'France / Bordeaux',
    brief: `Wine & Spirit sommelier certificate, Bordeaux château cellar-meets-contemporary elegance. Palette: bordeaux #6b1a2a + gold-foil #c9a03d + cream-laid #f7f2e2 + charcoal #2c2825. 1296×1728. Classic certificate layout with a contemporary refresh: a fine gold frame-border (frame-border shape with gold stroke) enclosing the content. Decorative corner elements: small fleur-de-lis-like motifs (using leaf + droplet shapes) in gold at each corner. Title "CERTIFICAT DE SOMMELLERIE" in elegant display. Body text in French. Fonts: display = Bodoni Moda 600, body = Cormorant Garamond 400. Signature: the corner fleur-de-lis ornaments + gold frame.`,
  },
  {
    cat: 'certificate',
    g: 2097,
    stem: 'bali-yoga-teacher-training-certificate',
    langs: ['en'],
    region: 'Indonesia / Bali / Ubud',
    brief: `Bali yoga-teacher-training completion certificate, Ubud rice-terrace serenity aesthetic. Palette: temple-stone #c4b8a8 + lotus-petal #f5ebe0 + palm-green #5c8a4a + meditation-ochre #c4945d. 1296×1728. Serene, open design: a wide border of lotus-petal cream with a subtle batik-inspired pattern (small diamond + circle shapes at 8% opacity in ochre) along the edges. Central content area with generous whitespace. A decorative top element: three flower-5 shapes (lotus) in a row. Copy: "YOGA ALLIANCE / 200-Hour Teacher Training". Fonts: display = Cormorant Garamond 600, body = Inter 300. Signature: the three lotus flowers at the top + the batik-inspired border pattern.`,
  },

  // ═══ email ×2 ═══
  {
    cat: 'email',
    g: 2098,
    stem: 'french-patisserie-eclair-newsletter',
    langs: ['fr'],
    region: 'France / Paris',
    brief: `Parisian pâtisserie email newsletter, French confectionery elegance. Palette: chocolat #4a2c2a + crème-pâtissière #faf3e0 + framboise #c43a5a + pistache #7da85c. 800×2200. Tall single-column email with generous padding. Header: elegant pâtisserie name with a decorative row of three small eclair-iconic pill shapes. Hero image area with rounded-rect frame. Content sections separated by thin pistache-green line rules. CTA button: a rounded-rect pill in framboise. French copy: "Les Éclairs de Printemps / Nouvelle Collection". Fonts: display = Playfair Display 700, body = Inter 400. Signature: the three pill-shape eclairs in the header.`,
  },
  {
    cat: 'email',
    g: 2099,
    stem: 'australian-bush-tucker-native-ingredients',
    langs: ['en'],
    region: 'Australia / Northern Territory',
    brief: `Australian native-ingredient bush-tucker brand email, earthy contemporary Outback aesthetic. Palette: red-earth #b85a3a + eucalyptus #5c7a6b + paperbark #f5efe4 + wattleseed #4a3525. 800×2200. Single-column email with warm, earthy photography-forward layout. Header: bold brand name with a decorative native-leaf motif (three leaf shapes in eucalyptus green). Product cards in alternating earth-tone rounded-rect panels. CTA: rounded-rect pill in red-earth. Copy: "Taste the Outback / Native Bush Tucker Box". Fonts: display = Barlow Condensed 700, body = Inter 400. Signature: the eucalyptus leaf trio at the header.`,
  },

  // ═══ photo-collage ×1 ═══
  {
    cat: 'photo-collage',
    g: 2100,
    stem: 'mongolian-naadam-festival-eagle-hunter',
    langs: ['en'],
    region: 'Mongolia / Ulaanbaatar',
    brief: `Mongolian Naadam festival / eagle-hunter photo collage, steppe-nomad aesthetic with contemporary editorial layout. Palette: steppe-gold #c9a03d + sky-blue #5c8cc4 + leather-brown #6b4a2e + ger-white #faf6ed. 1296×1728. Multi-photo collage layout: one large hero image area (top 55%) with wide rectangular frame, three smaller square image frames below in a row, separated by thin gold rules. A decorative Mongolian cloud (ulzii) motif: a small repeating pattern of interlocking shapes along the top border. Copy: "NAADAM / Eagles, Arrows & Endless Sky". Fonts: display = Cinzel 600, body = Inter 400. Signature: the ulzii-pattern top border + thin gold divider rules.`,
  },

  // ═══ banner ×1 ═══
  {
    cat: 'banner',
    g: 2101,
    stem: 'hungarian-paprika-harvest-festival-szeged',
    langs: ['hu'],
    region: 'Hungary / Szeged',
    brief: `Szeged paprika harvest festival web banner, Hungarian folk-embroidery + fresh-produce aesthetic. Palette: paprika-red #c43a2a + folk-embroidery-green #4a8c40 + cream #faf6ed + gold #d4a03d. 1500×900. Wide horizontal banner. Left: bold title with decorative Hungarian embroidery-inspired border bands (small repeating diamond + triangle shapes in red/green/gold at top and bottom edges). Right: large hero image area with paprika-red frame border. Hungarian copy: "SZEGEDI PAPRIKA FESZTIVÁL / Ízek és Színek Ünnepe". Fonts: display = Fraunces 700, body = Inter 400. Signature: the embroidery-pattern border bands.`,
  },

  // ═══ menu ×1 ═══
  {
    cat: 'menu',
    g: 2102,
    stem: 'peruvian-nikkei-fusion-cuisine-menu',
    langs: ['es', 'ja'],
    region: 'Perú / Lima',
    brief: `Lima Nikkei (Peruvian-Japanese) fusion restaurant menu, Japanese minimalism meets Peruvian color. Palette: sumi-black #1c1a18 + ceviche-lime #7db83a + aji-amarillo #e8a830 + rice-paper #faf6ed + rocoto-red #c43a2a. 1296×1728. Elegant bifold-style menu: title page with large restaurant name in a bold display type + a small decorative element combining a Japanese wave shape with a Peruvian aji pepper silhouette (small droplet shapes). Inner spread (simulated as a single tall page): dishes listed in clean sections with Japanese-style thin divider rules. Spanish dish names with Japanese ingredient annotations. Fonts: display = Playfair Display 800, body = Inter 400, Japanese annotations = Noto Sans JP 300. Signature: the wave + aji hybrid top decoration.`,
  },
]

// ─── Build agent prompts ───
const AGENTS = SLOTS.map((s) => {
  const slug = `${pfx(s.cat)}-${s.stem}-g${s.g}`
  const langsTag = s.langs.join(',')
  return { ...s, slug, langsTag }
})

export async function run({ phase, pipeline, agent, log }) {
  phase('Author')

  const results = await pipeline(AGENTS, (slot) => {
    const { cat, langsTag, region, brief, slug } = slot
    const isPresentation = cat === 'presentation'
    const pageCount = isPresentation ? 5 : 1
    const dims = (() => {
      if (cat === 'mobile-video') return { w: 1080, h: 1920 }
      if (cat === 'youtube-thumbnail') return { w: 1280, h: 720 }
      if (cat === 'banner') return { w: 1500, h: 900 }
      if (cat === 'logo') return { w: 800, h: 800 }
      if (cat === 'business-card') return { w: 1296, h: 864 }
      if (cat === 'email') return { w: 800, h: 2200 }
      if (cat === 'infographic') return { w: 1296, h: 2400 }
      if (cat === 'presentation') return { w: 1920, h: 1080 }
      return { w: 1296, h: 1728 }
    })()

    const prompt = `You are a world-class template designer for Artboard. Create ONE template file at packages/templates/templates/${slug}.json

CATEGORY: ${cat}
SLUG: ${slug}
LANGUAGES for on-canvas copy: ${langsTag}
REGION: ${region}
DIMENSIONS: ${dims.w}×${dims.h} (width × height)
${isPresentation ? `PAGES: ${pageCount} (cover + 4 content slides)` : ''}

CREATIVE BRIEF:
${brief}

IMPORTANT RULES — read carefully:

1. SCHEMA: Follow packages/templates/AUTHORING.md EXACTLY. Read it first: node -e "require('fs').readFileSync('packages/templates/AUTHORING.md','utf8')" — pay special attention to:
   - REQUIRED fields: id, name, category, author, tags (≥3), width, height, palette (2-6 hex), description, i18n (zh + fr REQUIRED), pages
   - author field: "DeepSeek V4 Pro max" (verbatim — placed right after category)
   - Fill objects: gradients NEED type+angle+≥2 stops; angle is REQUIRED even for radial (set 0)
   - Every text element: fontSize 6–600, fontWeight numeric (use weight the font ships), italic/underline/strike ALL THREE booleans REQUIRED, letterSpacing REQUIRED number, align REQUIRED
   - Image elements: src MUST be "", cropX/cropY/cropScale REQUIRED numbers, filters object REQUIRED
   - shapeId MUST be from the valid list
   - Colors: hex/rgba only. NO hsl(), NO named colors (except transparent for fill)

2. FONT→SCRIPT MATCHING (CRITICAL):
   - Latin text → use fonts from the Sans-serif/Serif/Display/Handwriting/Mono sections
   - Chinese (简体) text → MUST use fonts from the Chinese Simplified section ONLY
   - Chinese (繁體) text → MUST use fonts from the Chinese Traditional section ONLY
   - Japanese text → MUST use fonts from the Japanese section ONLY
   - Korean text → MUST use fonts from the Korean section ONLY
   - Arabic text → MUST use fonts from the Arabic section ONLY
   - Thai text → MUST use fonts from the Thai section ONLY
   - Devanagari/Hindi text → MUST use fonts from the Devanagari section ONLY
   - Hebrew text → MUST use fonts from the Hebrew section ONLY
   - Bengali text → MUST use fonts from the Bengali section ONLY
   - Tamil text → MUST use fonts from the Tamil section ONLY
   - Vietnamese text (Latin script) → prefer fonts from the list that carry the 'vietnamese' subset: Baloo 2, Inter, Montserrat, Lora, Nunito Sans, DM Sans, Playfair Display, Roboto Slab, etc.
   Run this to check: node -e "const c=require('./packages/editor/src/fonts/catalog.json');const f=c.find(x=>x.f==='FONTNAME');console.log('subsets:',f.s.join(','),'| weights:',f.w.join(','))"
   NEVER put CJK/Arabic/Thai text in a Latin-only font — it WILL render as tofu.

3. TEXT OVERFLOW (the #1 validator failure):
   Latin: width ≥ 0.65 × fontSize × longestLineCharCount (count spaces!)
   CJK: width ≥ 1.05 × fontSize × longestLineCharCount
   letterSpacing multiplies the estimate. Negative tracking relaxes it.
   Break long titles with \\n. Size against the LONGEST line.

4. DESIGN QUALITY:
   - Clear visual hierarchy: one dominant focal element → supporting tier → fine print
   - 60/30/10 color split. Check contrast.
   - Palette MUST match the creative brief — commit to it
   - Type scale jumps ≥1.5× between hierarchy levels
   - NO cliché AI-template defaults: avoid cream #F4F1EA + terracotta + high-contrast serif trio; avoid near-black + acid-green/vermilion; avoid broadsheet hairline columns — UNLESS the culture genuinely calls for it
   - Draw palette/motifs from the SUBJECT'S OWN MATERIAL WORLD
   - 10-25 elements typical. Place decor/shadows below, text on top (z-order = array order)
   - i18n.zh MUST be 简体中文 (simplified Chinese), even for zh-Hant/Taiwan/HK templates

5. ON-CANVAS COPY:
   - Use REALISTIC fictional copy in the target language(s) — invented brands, names, dates in 2026
   - NEVER lorem ipsum, NEVER real brands/celebrities
   - If the language is not English, the PRIMARY on-canvas text should be in that language
   - Vietnamese: use real Vietnamese words with proper diacritics (đ, ươ, ơ, ạ, ả, ã, ắ, ặ, etc.)

6. SELF-VALIDATE (STEP 0 — run FIRST, before any creative work):
   node packages/templates/scripts/validate.mjs ${slug}
   If it prints "✓ … valid" → skip file creation entirely (already done)
   If it prints errors → create the file, then re-run validate and FIX all errors until it passes

7. AFTER WRITING, run validate and fix any errors. If validation passes, report "VALID: ${slug}".

WRITE THE FILE NOW. Return ONLY the valid JSON.`

    return agent(prompt, {
      label: `${slug}`,
      phase: 'Author',
    })
  })

  // Report
  const done = results.filter(Boolean).length
  log(`Batch complete: ${done}/${AGENTS.length} agents returned.`)
  return { done, total: AGENTS.length, slugs: AGENTS.map((a) => a.slug) }
}
