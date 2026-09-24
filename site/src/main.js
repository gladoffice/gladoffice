// Progressive enhancement only: every section works without this script.
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const data = JSON.parse($('#site-data')?.textContent || '{}');

// --- Language: remember the visitor's choice; on the English root, follow the browser
// language once. Crawlers and visitors without JS always get the page they asked for.
const LANG_KEY = 'otp.site.lang';
const store = {
  get() { try { return localStorage.getItem(LANG_KEY); } catch { return null; } },
  set(v) { try { localStorage.setItem(LANG_KEY, v); } catch { /* storage is optional */ } },
};
$$('a[data-lang]').forEach((a) => a.addEventListener('click', () => store.set(a.dataset.lang)));
if (data.lang === 'en' && location.pathname === '/' && !store.get()) {
  const pick = (navigator.languages || [navigator.language]).map((l) => l.toLowerCase()).map((l) =>
    /^zh-(tw|hk|mo|hant)/.test(l) ? 'zh-TW' : l.startsWith('zh') ? 'zh-CN' : l.startsWith('fr') ? 'fr' : l.startsWith('en') ? 'en' : null,
  ).find(Boolean);
  store.set(pick || 'en');
  const target = data.langs?.find((l) => l.code === pick);
  if (pick && pick !== 'en' && target) location.replace(target.href + location.hash);
}

// --- Platform detection: point the hero button at this computer's download.
function detectOs() {
  const ua = navigator.userAgent;
  const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  if (/android|iphone|ipad|ipod/i.test(ua) || (platform === 'macintel' && navigator.maxTouchPoints > 1)) return 'mobile';
  if (platform.includes('win') || /windows/i.test(ua)) return 'windows';
  if (platform.includes('mac') || /mac os x/i.test(ua)) return 'mac';
  if (platform.includes('linux') || /linux|x11|cros/i.test(ua)) return 'linux';
  return 'unknown';
}
const os = detectOs();
const hero = $('#hero-download');
if (hero && ['windows', 'mac', 'linux'].includes(os)) {
  hero.href = hero.dataset[`url${os[0].toUpperCase()}${os.slice(1)}`] || '#download';
  $('span', hero).textContent = hero.dataset[`label${os[0].toUpperCase()}${os.slice(1)}`];
  const icon = $(`#os-icons`)?.content.querySelectorAll('svg')[['windows', 'mac', 'linux'].indexOf(os)];
  if (icon) hero.querySelector('svg')?.replaceWith(icon.cloneNode(true));
}
$(`.platform[data-os="${os === 'mobile' || os === 'unknown' ? 'web' : os}"]`)?.setAttribute('data-current', '');

// Mac keyboards: show the Command key.
if (os === 'mac') $$('kbd').forEach((k) => { if (k.textContent === 'Ctrl') k.textContent = '⌘'; });

// --- Sticky navigation gets a surface once the page scrolls.
const nav = $('.nav');
const sentinel = document.createElement('div');
sentinel.setAttribute('aria-hidden', 'true');
document.body.prepend(sentinel);
new IntersectionObserver(([e]) => nav?.toggleAttribute('data-stuck', !e.isIntersecting)).observe(sentinel);

// --- Close the language menu on outside click or Escape.
const langMenu = $('.lang');
document.addEventListener('click', (e) => { if (langMenu?.open && !langMenu.contains(e.target)) langMenu.open = false; });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && langMenu?.open) { langMenu.open = false; $('summary', langMenu).focus(); } });

// --- Reveal sections as they scroll into view.
if (!reduceMotion && 'IntersectionObserver' in window) {
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
  $$('[data-reveal]').forEach((el) => io.observe(el));
} else {
  $$('[data-reveal]').forEach((el) => el.classList.add('is-in'));
}

// --- Before/after: dragging (or arrow keys) moves the divide. The first time the
// frame comes into view it sweeps once to reveal the edited number.
const frame = $('#compare');
if (frame) {
  const range = $('input', frame);
  const setPos = (v) => frame.style.setProperty('--pos', `${v}%`);
  range.addEventListener('input', () => { frame.removeAttribute('data-animate'); setPos(range.value); });
  const REVEAL = 27;
  if (reduceMotion) {
    range.value = REVEAL; setPos(REVEAL);
  } else {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      frame.setAttribute('data-animate', '');
      requestAnimationFrame(() => { range.value = REVEAL; setPos(REVEAL); });
      setTimeout(() => frame.removeAttribute('data-animate'), 1800);
    }, { threshold: 0.6 });
    io.observe(frame);
  }
}

// --- Guide: accessible tabs (click, arrow keys, Home/End).
const tabs = $$('.task');
function select(tab, focus = false) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute('aria-selected', String(on));
    t.tabIndex = on ? 0 : -1;
    document.getElementById(t.getAttribute('aria-controls')).hidden = !on;
  }
  if (focus) tab.focus();
}
tabs.forEach((tab, i) => {
  tab.addEventListener('click', () => select(tab));
  tab.addEventListener('keydown', (e) => {
    const next = { ArrowDown: i + 1, ArrowRight: i + 1, ArrowUp: i - 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(tabs[(next + tabs.length) % tabs.length], true);
  });
});
