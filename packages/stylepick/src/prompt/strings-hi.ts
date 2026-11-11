// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Hindi (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_HI: Record<PageKind, string> = {
  deck: 'प्रस्तुति',
  poster: 'पोस्टर',
  site: 'वेबसाइट',
  doc: 'दस्तावेज़',
  social: 'सोशल मीडिया पोस्ट',
  card: 'कार्ड',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} और ${xs.at(-1)}`

export const PROMPT_HI: PromptStrings = {
  punct: { colon: ': ', stop: '।', space: ' ', open: ' (', close: ')' },
  look: 'दृश्य रूप',
  palette: 'पैलेट',
  type: 'टाइपोग्राफ़ी',
  detail: 'रेखाएँ, आकृतियाँ और चित्र',
  composition: 'संयोजन',
  pictures: 'चित्र',
  avoid: 'इनसे बचें',
  accentOnly: 'बहुत कम मात्रा में',
  picture: {
    lead: '{name} शैली',
    palette: 'पैलेट',
    roles: {
      ground: 'पृष्ठभूमि',
      text: 'अग्रभूमि के निशान',
      primary: 'मुख्य रंग',
      accent: 'उभारने वाला रंग',
      accent2: 'रंग के सबसे छोटे अंश',
    },
    aspect: 'पक्षानुपात: 3:2 (ज़रूरत के अनुसार बदलें)',
    avoid: 'इनसे बचें',
    exclusions: {
      text: 'पाठ या अक्षरांकन',
      logos: 'लोगो',
      watermarks: 'वॉटरमार्क',
      brands: 'असली ब्रांड',
      people: 'वास्तविक लोग',
    },
  },
  forKind: (name, kind) => `${name} शैली में ${KIND_HI[kind]} का एक टेम्पलेट बनाएँ।`,
  forUser: (name) => `${name} शैली में डिज़ाइन करें।`,
  forAi: (name) => `शैली: ${name}। डिज़ाइन इसी शैली में बनाएँ।`,
  reference:
    'इसे संदर्भ मानें, नियमावली नहीं: इसका मूल भाव बनाए रखें और विवरण सामग्री के अनुसार ढालें।',
  roles: {
    ground: 'पेज की पृष्ठभूमि',
    surface: 'पैनल और कार्ड',
    text: 'पाठ',
    muted: 'गौण पाठ',
    primary: 'मुख्य रंग: शीर्षक, प्रमुख आकृतियाँ, बटन',
    accent: 'दूसरा रंग, छोटे हिस्सों में',
    accent2: 'तीसरा रंग, सबसे छोटे अंशों में',
    line: 'विभाजक रेखाएँ और बॉर्डर',
  },
  lightSet: 'हल्के पेज',
  darkSet: 'गहरे पेज',
  voiceLabel: 'लेखन का लहजा',
  cjk: 'चीनी, जापानी और कोरियाई पाठ के लिए',
  heading: 'शीर्षक',
  body: 'मुख्य पाठ',
  accentFace: 'उद्धरण और प्रमुख अंश',
  lines: 'रेखाएँ',
  shapes: 'आकृतियाँ और चित्रों के फ़्रेम',
  photos: 'फ़ोटो का रूप',
  icons: 'आइकन',
  density: 'सघनता',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'दोहरी रेखा',
          thickThin: 'पहले मोटी, फिर पतली रेखा',
          thinThick: 'पहले पतली, फिर मोटी रेखा',
          tri: 'तिहरी रेखा',
        }[l.compound],
      l.dash &&
        {
          dashed: 'डैश वाली रेखा',
          dotted: 'बिंदुओं वाली रेखा',
          'dash-dot': 'बारी-बारी से डैश और बिंदु',
        }[l.dash],
      `${l.px} px की विभाजक रेखाएँ`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'इस आकृति में कटे हुए चित्र'
        : s.corners === 0
          ? 'समकोण वाले कोने'
          : `कोनों के घुमाव की त्रिज्या छोटे किनारे की लंबाई की ${Math.round(s.corners * 100)} %`,
      s.shadow && 'नरम छाया',
      s.glow && 'चमक',
      s.outlined && 'बाहरी रेखा वाले कार्ड',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'बारी-बारी से इस्तेमाल करने वाले लेआउट:',
  plan: {
    deck: (l) =>
      `स्लाइडों की योजना बनाएँ: कवर के लिए ${l[0]}, खंडों की शुरुआत के लिए ${l[1] ?? l[0]}, और सामग्री वाली स्लाइडों में बारी-बारी से ${list(l)} अपनाएँ। लगातार दो स्लाइडों में एक ही लेआउट कभी न रखें; हर स्लाइड में ध्यान का एक स्पष्ट केंद्र हो।`,
    poster: (l) =>
      `एक लेआउट चुनें, ${l[0]}${l[1] ? ` या ${l[1]}` : ''}, और उसी पर टिके रहें: एक तत्व हावी हो, बाकी सभी उससे साफ़ तौर पर छोटे हों।`,
    site: (l) =>
      `शुरुआती मुख्य खंड के लिए ${l[0]} अपनाएँ; नीचे के खंडों में एक ही ग्रिड पर ${list(l.slice(1).length ? l.slice(1) : l)} बारी-बारी से इस्तेमाल करें।`,
    doc: (l) =>
      `कवर के लिए ${l[0]}, अंदर के पेजों के लिए ${l[1] ?? l[0]} और विशेष सामग्री वाले पेजों के लिए ${l[2] ?? l[0]} अपनाएँ।`,
    social: (l) =>
      `हर पोस्ट का एक ही लेआउट हो, ${l[0]}; पूरी शृंखला में ${list(l)} बारी-बारी से अपनाएँ।`,
    card: (l) => `सामने ${l[0]} अपनाएँ; पीछे ${l[1] ?? l[0]}, अधिक सादगी के साथ।`,
  },
  examples: {
    title: 'अध्ययन के लिए उदाहरण',
    intro:
      'अगर वेब लिंक खोल सकते हैं, तो पहले ये उदाहरण देखें: इनमें यह शैली इस्तेमाल हुई है। इनके दृश्य रूप (रंग, टाइपोग्राफ़ी, रेखाएँ, बनावट, संयोजन) का अनुसरण करें; सामग्री, शब्दों या चित्रों की नकल कभी न करें। वेब उपलब्ध न हो तो इन्हें छोड़ दें।',
    page: 'इस शैली का एक प्रकाशित वेब पेज',
    picture: 'इस शैली का एक चित्र',
    preview: 'इस शैली का एक डिज़ाइन',
    colon: ': ',
  },
  fonts: {
    title: 'फ़ॉन्ट',
    roles: {
      heading: 'शीर्षक',
      body: 'मुख्य पाठ',
      accent: 'उद्धरण और प्रमुख अंश',
      'zh-heading': 'चीनी शीर्षक',
      'zh-body': 'चीनी मुख्य पाठ',
      'ja-heading': 'जापानी शीर्षक',
      'ja-body': 'जापानी मुख्य पाठ',
      'ko-heading': 'कोरियाई शीर्षक',
      'ko-body': 'कोरियाई मुख्य पाठ',
    },
    gladoffice:
      'हर फ़ॉन्ट GladOffice की फ़ॉन्ट साइट से लोड करें: उसकी पंक्ति पेज के <head> में रखें, फिर CSS में उसका font-family सेट करें।',
    google:
      'फ़ॉन्ट Google Fonts से लोड करें: यह पंक्ति पेज के <head> में रखें, फिर CSS में हर फ़ॉन्ट का font-family सेट करें।',
    googleMissing:
      'ये फ़ॉन्ट Google Fonts पर नहीं हैं, इसलिए इन्हें GladOffice की फ़ॉन्ट साइट से लोड करें; हर फ़ॉन्ट के लिए <head> में अलग पंक्ति रखें:',
    download: 'फ़ॉन्ट की फ़ाइलें पेज के साथ ही उपलब्ध कराएँ। नीचे दिए हर फ़ॉन्ट के लिए:',
    steps: [
      '1. इसके सभी ज़िप डाउनलोड करें और पेज के साथ रखे इसके फ़ोल्डर में सभी की फ़ाइलें निकालें; लाइसेंस फ़ाइल वहीं रखें (हर ज़िप में यही लाइसेंस फ़ाइल है)।',
      '2. इसकी पंक्तियाँ पेज के <head> में रखें।',
      '3. CSS में इसका font-family सेट करें।',
    ],
    zip: 'ज़िप',
    folder: 'फ़ोल्डर',
    fallback:
      'अगर कोई फ़ॉन्ट लोड न हो, तो सबसे मिलते-जुलते सामान्य फ़ॉन्ट परिवार (serif, sans-serif, monospace या cursive, जो उचित हो) का इस्तेमाल करें, किसी दूसरे नाम वाले फ़ॉन्ट का कभी नहीं।',
    colon: ': ',
  },
  designmd: {
    title: '{name} — design system',
    intro:
      'This is the design system of this project. Every screen, page and document in it follows this file: use only these tokens and rules, and never invent new colours, fonts, sizes or effects.',
    colours: 'Colour tokens',
    lightScheme: 'Light scheme',
    darkScheme: 'Dark scheme',
    oneScheme: 'This style has one scheme only: keep these colours in dark mode too.',
    tokens: {
      bg: 'page background',
      surface: 'panels, cards and inputs',
      text: 'body text and headings',
      'text-muted': 'secondary text',
      primary: 'main colour: primary buttons, key shapes, links where they pass',
      secondary: 'second colour, in smaller areas',
      accent: 'third colour, the smallest touches',
      border: 'rules and borders',
      'on-primary': 'text and icons on the main colour',
    },
    css: 'Always use them as CSS custom properties, never as raw values in components:',
    pass: 'Text pairs that pass AA (4.5:1); use text only in these pairs:',
    pair: '{fg} on {bg}: {ratio}:1',
    typography: 'Typography',
    families: 'Use these families for every text:',
    scale: 'Type scale: ratio {ratio} on a 16 px body. Use only these sizes:',
    scaleHead: '| Level | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      h4: 'Heading 4',
      body: 'Body',
      small: 'Small',
      caption: 'Caption',
    },
    weights: 'Weights: headings {heading}, body text {body}, emphasis {bold}.',
    accentWeight: 'Quotes and highlights: weight {accent}.',
    leading:
      'Line heights: headings {heading}, body text {body}, Chinese, Japanese and Korean body text {cjk}.',
    space: 'Space, shape and depth',
    spacing:
      'Spacing scale; the base step is {base} px. Every margin, gap and padding is one of these steps:',
    corners: 'Corners: small {sm}, medium {md}, large {lg}, full {full}.',
    pillCorners:
      'Buttons, inputs and chips are fully round; cards and dialogs use the large corner.',
    border: 'Border: {border}.',
    noBorder: 'Border: none; separate areas with the surface colour and space.',
    shadows: 'Shadows: {one} for raised parts, {two} for dialogs and menus.',
    noShadow: 'Shadows: none; depth comes from colour and borders only.',
    rules: 'Rules: {name} ({detail}).',
    surface: 'Surfaces: flat fills.',
    glass:
      'Surfaces: translucent panels over a blurred background (`backdrop-filter: blur(16px)`), with the border as a highlight.',
    texture: 'Texture: {texture}, over the page background only, never under small text.',
    components: 'Components',
    componentsIntro: 'Build every control from the tokens above. Every control has these states:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Active (pressed): {active}.',
      focus: 'Focus-visible: {focus}; never remove it.',
      disabled: 'Disabled: {disabled}; no hover.',
      selected: 'Selected: {selected}.',
    },
    parts: {
      primary: 'Primary button',
      secondary: 'Secondary button',
      ghost: 'Ghost button',
      input: 'Inputs and selects',
      card: 'Cards',
      nav: 'Navigation bar',
      chip: 'Tags and chips',
      link: 'Links',
      table: 'Tables',
      dialog: 'Dialogs',
      icons: 'Icons',
    },
    layout: 'Layout and responsive',
    patterns: 'Use these page patterns, and vary them from page to page:',
    grid: 'Grid: 12 columns with a {gutter} px gutter; content at most {max} px wide, centred.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Below 640 px: one column; every heading steps down one level; side margins {margin} px.',
      medium: '640 to 1023 px: up to 6 columns; the navigation collapses into a menu button.',
      large: '1024 to 1279 px: 12 columns and the full navigation bar.',
      wide: '1280 px and wider: the content stays at {max} px; only the space around it grows.',
    },
    pictures: 'Pictures',
    photos: 'Photo treatment: {photos}.',
    frames: 'Frames: {name} ({detail}).',
    pattern: 'Picture prompt for an image model; replace {subject} with what the picture shows:',
    materials: 'Other materials',
    slides:
      'Slides: 1920 × 1080 px; titles {title} px (Heading 1 × 2); body text at least 24 px; one idea per slide; vary the page patterns above.',
    documents:
      'Documents: body text {body} pt; headings {h4}, {h3}, {h2} and {h1} pt; the same colours and families.',
    posters:
      'Posters: set the display size first ({display} px at 1080 px wide); everything else clearly smaller.',
    never: 'Never',
    tokensOnly: 'Never use a colour, font, size, corner or shadow that is not a token above.',
    failing: 'Never set {fg} text on {bg}: {ratio}:1 fails AA.',
  },
  forUserKind: (name, kind) => `${name} शैली में एक ${KIND_HI[kind]} डिज़ाइन करें।`,
  subject:
    'हर चित्र का प्रॉम्प्ट इस ढाँचे में लिखें: `{subject}` की जगह एक सरल वाक्य रखें, जिसमें दिखने वाले सभी ज़रूरी तत्वों के नाम हों, जैसे: “विषय: मेज़ पर रखी वस्तुओं का चित्र: सिरेमिक की एक गोल चायदानी, दो छोटे प्याले और एक बंद किताब।” चित्रों में पाठ, लोगो या चेहरे न हों।',
}
