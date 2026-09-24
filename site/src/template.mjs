/**
 * Renders one language version of the homepage. Pure function of its inputs:
 *   ctx.lang      'en' | 'fr' | 'zh-CN' | 'zh-TW'
 *   ctx.t(key, vars?)  translated plain text (already HTML-escaped)
 *   ctx.rich(key, vars?)  translated text with **bold**, {{kbd:…}} and {{app:…}} expanded
 *   ctx.list(key)  array value (FAQ items, guide steps)
 *   ctx.icon(name, cls?)  inline Phosphor SVG
 *   ctx.logo      inline app logo SVG
 *   ctx.langs     [{ code, name, href }]
 *   ctx.release   see build.mjs `loadRelease`
 *   ctx.links     { repo, releases, issues, changelog, license, notices, app }
 *   ctx.asset(path)  URL of a (hashed) asset
 *   ctx.site      absolute site origin, ctx.path this page's path
 */

const GUIDE = [
  ['edit', 'cursor-text'],
  ['forms', 'textbox'],
  ['review', 'chat-text'],
  ['layout', 'files'],
  ['convert', 'arrows-left-right'],
  ['protect', 'seal-check'],
];

const SHORTCUTS = [
  ['open', 'Ctrl+O'],
  ['save', 'Ctrl+S'],
  ['find', 'Ctrl+F'],
  ['undo', 'Ctrl+Z'],
  ['nextTab', 'Ctrl+Tab'],
  ['closeTab', 'Ctrl+W'],
  ['zoom', 'Ctrl++ Ctrl+-'],
  ['print', 'Ctrl+P'],
];

export const kbd = (combo) =>
  combo
    .split(' ')
    .map((chord) => chord.split(/\+(?=.)/).map((k) => `<kbd>${k}</kbd>`).join('+'))
    .join(' / ');

function shot(ctx, name, alt, { eager = false, sizes = '(max-width: 1000px) 100vw, 60vw', cls = 'shot' } = {}) {
  const big = ctx.asset(`shots/${name}.webp`);
  const small = ctx.asset(`shots/${name}-960.webp`);
  return `<figure class="${cls}"${eager ? ' data-enter' : ''}><img src="${big}" srcset="${small} 960w, ${big} 1600w" sizes="${sizes}" width="1600" height="1000" alt="${alt}"${eager ? ' fetchpriority="high"' : ' loading="lazy" decoding="async"'}></figure>`;
}

function heroTitle(title) {
  // Two lines: split after the first sentence (". ", "。", "，").
  const m = /^(.+?[.。，,])\s*(.+)$/.exec(title);
  return m ? `<span>${m[1]}</span> <span>${m[2]}</span>` : `<span>${title}</span>`;
}

function downloadButtons(ctx) {
  const r = ctx.release;
  const file = (asset, label, cls = 'btn btn-ghost btn-small') =>
    asset ? `<a class="${cls}" href="${asset.url}" download>${label}<span class="size">${asset.size}</span></a>` : '';
  const primary = (asset, label) => file(asset, label, 'btn btn-primary');
  // Before the first release there is nothing to download yet: say so once per card
  // (the Releases link appears once, below the cards). A published release that lacks a
  // file for a platform links to its release page instead.
  const fallback = r ? `<a class="btn btn-ghost" href="${r.url}">${ctx.t('download.all')}</a>` : `<p class="note">${ctx.t('download.soon')}</p>`;
  const or = (html) => html || fallback;
  return {
    windows: or(primary(r?.assets.windowsExe, `${ctx.icon('download-simple')}${ctx.t('download.installer')} (.exe)`) + file(r?.assets.windowsMsi, '.msi')),
    mac: or(primary(r?.assets.macArm, `${ctx.icon('download-simple')}${ctx.t('download.appleSilicon')} (.dmg)`) + file(r?.assets.macIntel, `${ctx.t('download.intel')} (.dmg)`)),
    linux: or(primary(r?.assets.appImage, `${ctx.icon('download-simple')}AppImage`) + [file(r?.assets.deb, '.deb'), file(r?.assets.rpm, '.rpm')].join('')),
  };
}

export function renderPage(ctx) {
  const { t, rich, icon, lang } = ctx;
  const r = ctx.release;
  const dl = downloadButtons(ctx);
  const primaryUrls = {
    windows: r?.assets.windowsExe?.url ?? '#download',
    mac: r?.assets.macArm?.url ?? '#download',
    linux: r?.assets.appImage?.url ?? '#download',
  };
  const alternates = ctx.langs
    .map((l) => `<link rel="alternate" hreflang="${l.code}" href="${ctx.site}${l.href}">`)
    .concat(`<link rel="alternate" hreflang="x-default" href="${ctx.site}/">`)
    .join('\n  ');
  const faq = ctx.list('faq.items');
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'SoftwareApplication',
        name: 'GladOffice PDF',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Windows, macOS, Linux, Web',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
        license: 'https://opensource.org/licenses/MIT',
        url: `${ctx.site}${ctx.path}`,
        downloadUrl: `${ctx.site}${ctx.path}#download`,
        ...(r ? { softwareVersion: r.version } : {}),
        description: ctx.raw('meta.description'),
        inLanguage: lang,
      },
      {
        '@type': 'FAQPage',
        mainEntity: faq.map((item) => ({ '@type': 'Question', name: item.q, acceptedAnswer: { '@type': 'Answer', text: item.a } })),
      },
    ],
  };

  return `<!doctype html>
<html lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${t('meta.title')}</title>
  <meta name="description" content="${t('meta.description')}">
  <meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; font-src 'self'; connect-src 'self'; base-uri 'self'; form-action 'none'">
  <link rel="canonical" href="${ctx.site}${ctx.path}">
  ${alternates}
  <meta name="theme-color" content="#f6f7fa" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0c0e13" media="(prefers-color-scheme: dark)">
  <link rel="icon" href="${ctx.asset('favicon.svg')}" type="image/svg+xml">
  <link rel="apple-touch-icon" href="${ctx.asset('icon-256.png')}">
  <link rel="preload" href="/assets/fonts/Geist-Variable.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="${ctx.asset('styles.css')}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="GladOffice PDF">
  <meta property="og:title" content="${t('meta.title')}">
  <meta property="og:description" content="${t('meta.description')}">
  <meta property="og:url" content="${ctx.site}${ctx.path}">
  <meta property="og:image" content="${ctx.site}${ctx.asset(`og-${lang}.png`)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta property="og:image:alt" content="${t('meta.ogAlt')}">
  <meta property="og:locale" content="${lang.replace('-', '_')}">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>
  <script type="module" src="${ctx.asset('main.js')}"></script>
</head>
<body>
<a class="skip" href="#main">${t('nav.skip')}</a>

<header class="nav" id="top">
  <div class="wrap">
    <a class="brand" href="${ctx.path}">${ctx.logo}<span>GladOffice PDF</span></a>
    <nav class="nav-links" aria-label="GladOffice PDF">
      <a href="#features">${t('nav.features')}</a>
      <a href="#download">${t('nav.download')}</a>
      <a href="#guide">${t('nav.guide')}</a>
      <a href="#faq">${t('nav.faq')}</a>
    </nav>
    <div class="nav-tools">
      <details class="lang">
        <summary aria-label="${t('nav.language')}">${icon('translate')}<span>${ctx.langs.find((l) => l.code === lang).name}</span></summary>
        <ul>
          ${ctx.langs.map((l) => `<li><a href="${l.href}" hreflang="${l.code}" lang="${l.code}" data-lang="${l.code}"${l.code === lang ? ' aria-current="page"' : ''}>${l.name}</a></li>`).join('\n          ')}
        </ul>
      </details>
      <a class="icon-btn" href="${ctx.links.repo}" aria-label="${t('nav.github')}" title="${t('nav.github')}">${icon('github-logo')}</a>
    </div>
  </div>
</header>

<main id="main">
  <section class="hero">
    <div class="wrap">
      <div>
        <h1 data-enter data-i="0">${heroTitle(t('hero.title'))}</h1>
        <p class="lead" data-enter data-i="1">${t('hero.lead')}</p>
        <div class="ctas" data-enter data-i="2">
          <a class="btn btn-primary" id="hero-download" href="#download"
             data-url-windows="${primaryUrls.windows}" data-url-mac="${primaryUrls.mac}" data-url-linux="${primaryUrls.linux}"
             data-label-windows="${t('hero.downloadFor', { os: t('os.windows') })}" data-label-mac="${t('hero.downloadFor', { os: t('os.mac') })}" data-label-linux="${t('hero.downloadFor', { os: t('os.linux') })}"
             data-icon-windows="windows-logo" data-icon-mac="apple-logo" data-icon-linux="linux-logo">${icon('download-simple')}<span>${t('hero.download')}</span></a>
          <a class="btn btn-ghost" href="${ctx.links.app}">${icon('globe-simple')}<span>${t('hero.openWeb')}</span></a>
        </div>
        <template id="os-icons">${icon('windows-logo')}${icon('apple-logo')}${icon('linux-logo')}</template>
      </div>
      ${shot(ctx, `edit-${lang}`, t('hero.shotAlt'), { eager: true, sizes: '(max-width: 1000px) 100vw, 820px' })}
    </div>
  </section>

  <section class="section" id="edit" aria-labelledby="edit-title">
    <div class="wrap">
      <h2 id="edit-title" data-reveal>${t('edit.title')}</h2>
      <p class="sub" data-reveal data-i="1">${t('edit.body')}</p>
      <div class="compare" data-reveal data-i="2">
        <div class="compare-labels" aria-hidden="true"><span>${t('edit.before')}</span><span>${t('edit.after')}</span></div>
        <div class="compare-frame" id="compare">
          <img src="${ctx.asset('shots/terms-before.webp')}" width="1416" height="282" alt="${t('edit.before')}: Payment is due within 30 days" loading="lazy" decoding="async">
          <img class="after" src="${ctx.asset('shots/terms-after.webp')}" width="1416" height="282" alt="${t('edit.after')}: Payment is due within 14 days" loading="lazy" decoding="async">
          <input type="range" min="0" max="100" value="100" step="0.5" aria-label="${t('edit.handle')}">
          <span class="handle" aria-hidden="true">${icon('arrows-left-right')}</span>
        </div>
        <p class="caption">${t('edit.caption')}</p>
      </div>
    </div>
  </section>

  <section class="section" id="features" aria-labelledby="features-title" data-flush>
    <div class="wrap">
      <h2 id="features-title" data-reveal>${t('features.title')}</h2>
      <p class="sub" data-reveal data-i="1">${t('features.lead')}</p>
      <div class="bento">
        <article class="cell cell-forms" data-reveal>
          <h3>${t('features.forms.title')}</h3>
          <p>${t('features.forms.body')}</p>
          <figure class="shot"><img src="${ctx.asset('shots/forms-page.webp')}" width="1200" height="1146" alt="${t('features.forms.alt')}" loading="lazy" decoding="async"></figure>
        </article>
        <article class="cell cell-review" data-reveal data-i="1">
          <h3>${t('features.review.title')}</h3>
          <p>${t('features.review.body')}</p>
          <figure class="shot"><img src="${ctx.asset('shots/review-page.webp')}" width="1200" height="438" alt="${t('features.review.alt')}" loading="lazy" decoding="async"></figure>
        </article>
        <article class="cell cell-protect" data-reveal data-i="2">
          <h3>${t('features.protect.title')}</h3>
          <p>${t('features.protect.body')}</p>
          <div class="chips"><span class="chip">${icon('lock-key')}${ctx.app('ribbon.protect.password')}</span><span class="chip">${icon('signature')}${ctx.app('ribbon.groups.signatures')}</span><span class="chip">${icon('eraser')}${ctx.app('ribbon.groups.redaction')}</span></div>
        </article>
        <article class="cell cell-convert" data-reveal>
          <h3>${t('features.convert.title')}</h3>
          <p>${t('features.convert.body')}</p>
          <div class="chips"><span class="chip">${icon('file-doc')}Word</span><span class="chip">${icon('file-xls')}Excel</span><span class="chip">${icon('file-ppt')}PowerPoint</span><span class="chip">${icon('image')}PNG, JPEG</span><span class="chip">${icon('scan')}OCR</span><span class="chip">${icon('archive')}PDF/A</span></div>
        </article>
        <article class="cell cell-pages" data-reveal data-i="1">
          <h3>${t('features.pages.title')}</h3>
          <p>${t('features.pages.body')}</p>
          <div class="chips"><span class="chip">${icon('files')}${ctx.app('ribbon.groups.pages')}</span><span class="chip">${icon('hash')}${ctx.app('bates.title')}</span><span class="chip">${icon('drop')}${ctx.app('ribbon.layout.watermark')}</span><span class="chip">${icon('browsers')}${ctx.app('tabs.label')}</span></div>
        </article>
      </div>
    </div>
  </section>

  <section class="band" aria-labelledby="privacy-title">
    <div class="wrap">
      <div data-reveal>
        <h2 id="privacy-title">${t('privacy.title')}</h2>
        <p>${t('privacy.body')}</p>
      </div>
      <ul class="facts" data-reveal data-i="1">
        <li>${icon('user-circle-minus')}${t('privacy.noAccount')}</li>
        <li>${icon('cloud-slash')}${t('privacy.noUpload')}</li>
        <li>${icon('eye-slash')}${t('privacy.noTracking')}</li>
        <li>${icon('code')}${t('privacy.openSource')}</li>
      </ul>
    </div>
  </section>

  <section class="section" id="download" aria-labelledby="download-title">
    <div class="wrap">
      <h2 id="download-title" data-reveal>${t('download.title')}</h2>
      <p class="sub" data-reveal data-i="1">${r ? t('download.version', { version: r.version, date: r.dateLabel }) : t('download.pending')}</p>
      <div class="platforms">
        ${[
          ['windows', 'windows-logo', t('os.windows'), t('download.windowsReq'), dl.windows],
          ['mac', 'apple-logo', t('os.mac'), t('download.macReq'), dl.mac],
          ['linux', 'linux-logo', t('os.linux'), t('download.linuxReq'), dl.linux],
        ]
          .map(
            ([id, ic, name, req, files], i) => `<article class="platform" data-os="${id}" data-reveal data-i="${i}">
          <span class="tag">${t('download.recommended')}</span>
          ${icon(ic, 'os-icon')}
          <h3>${name}</h3>
          <p class="req">${req}</p>
          <div class="files">${files}</div>
        </article>`,
          )
          .join('\n        ')}
        <article class="platform" data-os="web" data-reveal data-i="3">
          <span class="tag">${t('download.recommended')}</span>
          ${icon('browsers', 'os-icon')}
          <h3>${t('download.web')}</h3>
          <p class="req">${t('download.webReq')}</p>
          <div class="files">
            <a class="btn btn-primary" href="${ctx.links.app}">${icon('globe-simple')}${t('download.openWeb')}</a>
            <p class="note">${t('download.webNote')}</p>
          </div>
        </article>
      </div>
      <div class="dl-foot">
        <p>${rich('download.extras', {
          libreoffice: '<a class="link" href="https://www.libreoffice.org/download/">LibreOffice</a>',
          ghostscript: '<a class="link" href="https://ghostscript.com/releases/">Ghostscript</a>',
          verapdf: '<a class="link" href="https://verapdf.org/software/">veraPDF</a>',
          naps2: '<a class="link" href="https://www.naps2.com/download">NAPS2</a>',
        })}</p>
        <a class="link" href="${ctx.links.releases}">${t('download.all')}</a>
      </div>
    </div>
  </section>

  <section class="section" id="guide" aria-labelledby="guide-title" data-flush>
    <div class="wrap">
      <h2 id="guide-title" data-reveal>${t('guide.title')}</h2>
      <p class="sub" data-reveal data-i="1">${t('guide.lead')}</p>
      <div class="guide" data-reveal data-i="2">
        <div class="tasks" role="tablist" aria-orientation="vertical" aria-labelledby="guide-title">
          ${GUIDE.map(([id, ic], i) => `<button class="task" role="tab" id="task-${id}" aria-controls="panel-${id}" aria-selected="${i === 0}" tabindex="${i === 0 ? 0 : -1}">${icon(ic)}${t(`guide.${id}.tab`)}</button>`).join('\n          ')}
        </div>
        <div>
          ${GUIDE.map(([id], i) => `<div class="panel" role="tabpanel" id="panel-${id}" aria-labelledby="task-${id}"${i === 0 ? '' : ' hidden'}>
            ${shot(ctx, `${id}-${lang}`, t('guide.shotAlt', { tab: t(`guide.${id}.tab`) }), { sizes: '(max-width: 1000px) 100vw, 700px' })}
            <ol class="steps">${ctx.list(`guide.${id}.steps`).map((_, n) => `<li>${rich(`guide.${id}.steps.${n}`)}</li>`).join('')}</ol>
          </div>`).join('\n          ')}
        </div>
      </div>
      <dl class="shortcuts" data-reveal>
        <h3>${t('guide.shortcuts')}</h3>
        ${SHORTCUTS.map(([key, combo]) => `<div><dt>${kbd(combo)}</dt><dd>${t(`guide.keys.${key}`)}</dd></div>`).join('\n        ')}
      </dl>
    </div>
  </section>

  <section class="section" id="faq" aria-labelledby="faq-title" data-flush>
    <div class="wrap">
      <h2 id="faq-title" data-reveal>${t('faq.title')}</h2>
      <div class="faq">
        ${faq.map((item, i) => `<details data-reveal data-i="${i % 3}"><summary>${ctx.escape(item.q)}${icon('plus')}</summary><p>${ctx.escape(item.a)}</p></details>`).join('\n        ')}
      </div>
    </div>
  </section>
</main>

<footer class="footer">
  <div class="wrap">
    <div>
      <a class="brand" href="${ctx.path}">${ctx.logo}<span>GladOffice PDF</span></a>
      <p>${t('footer.tagline')}</p>
    </div>
    <div>
      <h3>${t('footer.product')}</h3>
      <ul>
        <li><a href="#download">${t('nav.download')}</a></li>
        <li><a href="${ctx.links.app}">${t('footer.webApp')}</a></li>
        <li><a href="${ctx.links.releases}">${t('footer.releases')}</a></li>
        <li><a href="${ctx.links.changelog}">${t('footer.changelog')}</a></li>
      </ul>
    </div>
    <div>
      <h3>${t('footer.project')}</h3>
      <ul>
        <li><a href="${ctx.links.repo}">${t('footer.source')}</a></li>
        <li><a href="${ctx.links.issues}">${t('footer.issues')}</a></li>
        <li><a href="${ctx.links.license}">${t('footer.license')}</a></li>
        <li><a href="${ctx.links.notices}">${t('footer.notices')}</a></li>
      </ul>
    </div>
    <div>
      <h3>${t('nav.language')}</h3>
      <ul>
        ${ctx.langs.map((l) => `<li><a href="${l.href}" hreflang="${l.code}" lang="${l.code}" data-lang="${l.code}">${l.name}</a></li>`).join('\n        ')}
      </ul>
    </div>
    <p class="legal">© ${new Date().getUTCFullYear()} ${t('footer.rights')}</p>
  </div>
</footer>
<script type="application/json" id="site-data">${JSON.stringify({ lang, langs: ctx.langs.map((l) => ({ code: l.code, href: l.href })) }).replace(/</g, '\\u003c')}</script>
</body>
</html>
`;
}
