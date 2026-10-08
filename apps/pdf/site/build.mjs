#!/usr/bin/env node
/**
 * Builds the gladoffice-pdf.com homepage into site/dist/.
 *
 *   node site/build.mjs                 site only (links to /app/ for the web app)
 *   node site/build.mjs --app dist      also copy a web-app build (made with --base=/app/) to /app/
 *   node site/build.mjs --serve         build, then serve site/dist on http://localhost:4321
 *
 * Environment:
 *   GITHUB_TOKEN   optional; raises the GitHub API rate limit when reading the latest release
 *   SITE_OFFLINE=1 skip the GitHub API (downloads then point at the Releases page)
 *   SITE_ORIGIN    absolute origin for canonical/OG URLs (default https://gladoffice-pdf.com)
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { convertTreeToZhTw, generateZhTw } from '../scripts/generate-zh-tw.mjs';
import { kbd, renderPage } from './src/template.mjs';

const SITE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = join(SITE, '..');
const SRC = join(SITE, 'src');
const DIST = join(SITE, 'dist');
const args = process.argv.slice(2);
const ORIGIN = (process.env.SITE_ORIGIN || 'https://gladoffice-pdf.com').replace(/\/$/, '');

const repoUrl = /repository\s*=\s*"([^"]+)"/.exec(readFileSync(join(ROOT, 'src-tauri/Cargo.toml'), 'utf8'))[1];
const REPO = new URL(repoUrl).pathname.replace(/^\/|\.git$/g, '');
const blob = (file) => `${repoUrl}/blob/main/${file}`;
const LINKS = {
  repo: repoUrl,
  releases: `${repoUrl}/releases`,
  issues: `${repoUrl}/issues`,
  changelog: blob('CHANGELOG.md'),
  license: blob('LICENSE'),
  notices: blob('THIRD_PARTY_NOTICES.md'),
  app: '/app/',
};

/** Site languages: code, native name, path, the app locale that supplies UI labels. */
const LANGS = [
  { code: 'en', name: 'English', href: '/', locale: 'en' },
  { code: 'fr', name: 'Français', href: '/fr/', locale: 'fr' },
  { code: 'zh-CN', name: '简体中文', href: '/zh-CN/', locale: 'zh-CN' },
  { code: 'zh-TW', name: '繁體中文', href: '/zh-TW/', locale: 'zh-TW' },
];

// ---------------------------------------------------------------------------
// Strings

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));
function merge(base, over) {
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return over ?? base;
  const out = { ...base };
  for (const [k, v] of Object.entries(over ?? {})) out[k] = merge(base[k], v);
  return out;
}
function pick(tree, key) {
  const value = key.split('.').reduce((node, part) => node?.[part], tree);
  if (value === undefined) throw new Error(`missing string: ${key}`);
  return value;
}
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** French typography: narrow no-break space before ? ! ; and a no-break space before :. */
const frenchSpacing = (s) => s.replace(/ ([?!;])/g, ' $1').replace(/ :/g, ' :').replace(/« /g, '« ').replace(/ »/g, ' »');

function strings(lang) {
  const en = readJson(join(SRC, 'i18n/en.json'));
  if (lang === 'en') return en;
  if (lang === 'zh-TW') {
    const tw = merge(en, convertTreeToZhTw(readJson(join(SRC, 'i18n/zh-CN.json'))));
    // The approved slogan is kept as written (the app's zh-TW strings), not OpenCC's rewording.
    const tagline = readJson(join(ROOT, 'src/locales/zh-TW.json')).app.tagline;
    tw.hero.title = tagline;
    tw.footer.tagline = tagline;
    return tw;
  }
  return merge(en, readJson(join(SRC, `i18n/${lang}.json`)));
}

// ---------------------------------------------------------------------------
// Latest release (build time; the deploy workflow re-runs when a release is published)

const FILES = {
  windowsExe: /_x64-setup\.exe$/i,
  windowsMsi: /_x64_[\w-]+\.msi$/i,
  macArm: /_aarch64\.dmg$/i,
  macIntel: /_x64\.dmg$/i,
  appImage: /_amd64\.AppImage$/i,
  deb: /_amd64\.deb$/i,
  rpm: /\.x86_64\.rpm$/i,
};

async function loadRelease() {
  if (process.env.SITE_OFFLINE) return null;
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: {
        Accept: 'application/vnd.github+json',
        'User-Agent': 'gladoffice-pdf-site-build',
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      console.warn(`no published release (${res.status}); downloads link to the Releases page`);
      return null;
    }
    const json = await res.json();
    const assets = {};
    for (const [key, re] of Object.entries(FILES)) {
      const a = json.assets.find((x) => re.test(x.name));
      if (a) assets[key] = { url: a.browser_download_url, name: a.name, bytes: a.size };
    }
    return { version: json.tag_name.replace(/^v/, ''), date: json.published_at, url: json.html_url, assets };
  } catch (e) {
    console.warn(`cannot read the latest release (${e.message}); downloads link to the Releases page`);
    return null;
  }
}

function localizeRelease(release, lang) {
  if (!release) return null;
  const size = (bytes) => new Intl.NumberFormat(lang, { style: 'unit', unit: 'megabyte', maximumFractionDigits: 0 }).format(bytes / 1e6);
  return {
    ...release,
    dateLabel: new Intl.DateTimeFormat(lang, { dateStyle: 'long' }).format(new Date(release.date)),
    assets: Object.fromEntries(Object.entries(release.assets).map(([k, a]) => [k, { ...a, size: size(a.bytes) }])),
  };
}

// ---------------------------------------------------------------------------
// Assets

const assetMap = new Map();
function emit(name, content) {
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 10);
  const ext = extname(name);
  const hashed = `${name.slice(0, -ext.length)}.${hash}${ext}`;
  const out = join(DIST, 'assets', hashed);
  mkdirSync(join(out, '..'), { recursive: true });
  writeFileSync(out, content);
  assetMap.set(name, `/assets/${hashed}`);
}
function asset(name) {
  const url = assetMap.get(name);
  if (!url) throw new Error(`unknown asset: ${name}`);
  return url;
}

const icons = new Map();
function icon(name, cls = 'icon') {
  if (!icons.has(name)) {
    const file = join(ROOT, 'node_modules/@phosphor-icons/core/assets/regular', `${name}.svg`);
    icons.set(name, readFileSync(file, 'utf8').replace(/<svg /, '<svg aria-hidden="true" focusable="false" '));
  }
  return icons.get(name).replace('<svg ', `<svg class="${cls}" `);
}

function logo() {
  const svg = readFileSync(join(ROOT, 'public/favicon.svg'), 'utf8');
  return svg.replace(/<svg[^>]*?(viewBox="[^"]+")[^>]*>/, '<svg aria-hidden="true" focusable="false" $1>').replace(/\s*\n\s*/g, '');
}

// ---------------------------------------------------------------------------
// Build

async function build() {
  generateZhTw(); // the app's zh-TW labels, used by the zh-TW page
  rmSync(DIST, { recursive: true, force: true });
  mkdirSync(DIST, { recursive: true });

  // Fonts keep stable names (the CSS references them); everything else is content-hashed.
  const fonts = join(DIST, 'assets/fonts');
  mkdirSync(fonts, { recursive: true });
  cpSync(join(ROOT, 'node_modules/geist/dist/fonts/geist-sans/Geist-Variable.woff2'), join(fonts, 'Geist-Variable.woff2'));
  cpSync(join(ROOT, 'node_modules/geist/dist/fonts/geist-mono/GeistMono-Variable.woff2'), join(fonts, 'GeistMono-Variable.woff2'));
  emit('styles.css', readFileSync(join(SRC, 'styles.css')));
  emit('main.js', readFileSync(join(SRC, 'main.js')));
  emit('favicon.svg', readFileSync(join(ROOT, 'public/favicon.svg')));
  emit('icon-256.png', readFileSync(join(ROOT, 'public/icons/icon-256.png')));
  for (const file of readdirSync(join(SRC, 'assets/shots'))) emit(`shots/${file}`, readFileSync(join(SRC, 'assets/shots', file)));
  for (const file of readdirSync(join(SRC, 'assets/og'))) emit(file, readFileSync(join(SRC, 'assets/og', file)));

  const release = await loadRelease();
  const logoSvg = logo();
  for (const lang of LANGS) {
    const tree = strings(lang.code);
    const appLabels = readJson(join(ROOT, 'src/locales', `${lang.locale}.json`));
    const polish = lang.code === 'fr' ? frenchSpacing : (s) => s;
    const fill = (text, vars = {}) => text.replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
    const app = (key) => escapeHtml(polish(pick(appLabels, key)));
    const ctx = {
      lang: lang.code,
      path: lang.href,
      site: ORIGIN,
      langs: LANGS,
      links: LINKS,
      release: localizeRelease(release, lang.code),
      logo: logoSvg,
      icon,
      asset,
      escape: (s) => escapeHtml(polish(s)),
      raw: (key) => polish(pick(tree, key)),
      t: (key, vars) => fill(escapeHtml(polish(pick(tree, key))), vars),
      app,
      list: (key) => {
        const value = pick(tree, key);
        if (!Array.isArray(value)) throw new Error(`not a list: ${key}`);
        return value.map((item) => (typeof item === 'string' ? polish(item) : Object.fromEntries(Object.entries(item).map(([k, v]) => [k, polish(v)]))));
      },
      /** Markup: **bold**, {{kbd:Ctrl+S}}, {{app:ribbon.tabs.home}}, {{var}} (raw HTML vars). */
      rich: (key, vars = {}) =>
        escapeHtml(polish(pick(tree, key)))
          .replace(/\{\{kbd:([^}]+)\}\}/g, (_, combo) => kbd(combo))
          .replace(/\{\{app:([\w.]+)\}\}/g, (_, k) => app(k))
          .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
          .replace(/\{\{(\w+)\}\}/g, (m, k) => (k in vars ? vars[k] : m)),
    };
    const html = renderPage(ctx);
    const unresolved = html.match(/\{\{[^}]*\}\}/g);
    if (unresolved) throw new Error(`${lang.code}: unresolved placeholders ${[...new Set(unresolved)].join(', ')}`);
    if (/[—–]/.test(html.replace(/<script[\s\S]*?<\/script>/g, ''))) throw new Error(`${lang.code}: em/en dash in page text`);
    const dir = join(DIST, lang.href);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'index.html'), html);
  }

  writeFileSync(join(DIST, '404.html'), notFound());
  writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  writeFileSync(join(DIST, 'sitemap.xml'), sitemap());
  writeFileSync(join(DIST, '_headers'), HEADERS);
  writeFileSync(join(DIST, '_redirects'), '/app  /app/  301\n');

  const appIndex = args.indexOf('--app');
  if (appIndex >= 0) {
    const appDist = join(ROOT, args[appIndex + 1] ?? 'dist');
    if (!existsSync(join(appDist, 'index.html'))) throw new Error(`no web-app build in ${appDist}`);
    cpSync(appDist, join(DIST, 'app'), { recursive: true });
  }
  console.log(`built ${LANGS.length} pages into ${DIST}${release ? ` (release ${release.version})` : ' (no release)'}${appIndex >= 0 ? ', with the web app in /app/' : ''}`);
}

function sitemap() {
  const alts = LANGS.map((l) => `    <xhtml:link rel="alternate" hreflang="${l.code}" href="${ORIGIN}${l.href}"/>`).join('\n');
  const urls = LANGS.map((l) => `  <url>\n    <loc>${ORIGIN}${l.href}</loc>\n${alts}\n  </url>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls}\n</urlset>\n`;
}

function notFound() {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Page not found: GladOffice PDF</title><link rel="icon" href="${asset('favicon.svg')}" type="image/svg+xml"><link rel="stylesheet" href="${asset('styles.css')}"></head><body><main class="section"><div class="wrap"><a class="brand" href="/">${logo()}<span>GladOffice PDF</span></a><h1 class="notfound">This page does not exist.</h1><p class="sub">The link may be out of date. <a class="link" href="/">Go to the homepage</a>.</p></div></main></body></html>\n`;
}

// Cloudflare Pages headers. The homepage pages carry their own CSP meta tag; the web app
// under /app/ keeps its own needs (WebAssembly, workers), so no site-wide CSP here.
const HEADERS = `/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()
  X-Frame-Options: SAMEORIGIN

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/app/assets/*
  Cache-Control: public, max-age=31536000, immutable

/app/sw.js
  Cache-Control: no-cache
`;

// ---------------------------------------------------------------------------

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.json': 'application/json', '.xml': 'application/xml', '.txt': 'text/plain' };
  createServer((req, res) => {
    let path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = join(DIST, path);
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!file.startsWith(DIST) || !existsSync(file)) { res.writeHead(404, { 'Content-Type': types['.html'] }); res.end(readFileSync(join(DIST, '404.html'))); return; }
    res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' });
    res.end(readFileSync(file));
  }).listen(4321, () => console.log('serving site/dist on http://localhost:4321'));
}

await build();
if (args.includes('--serve')) serve();
