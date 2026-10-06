import { useId } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { LOCALES, useLocale, useT, type Locale } from '@artboard/editor'
import { newBlankDoc, saveDoc } from '../lib/docs'

/** The Artboard mark: an artboard's crop marks with one stroke of color (same as favicon.svg) */
export function Logo({ size = 28 }: { size?: number }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden className="shrink-0">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#2a2366" />
          <stop offset="1" stopColor="#0f0c29" />
        </linearGradient>
        <linearGradient id={`${id}ink`} x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#6d6bff" />
          <stop offset=".5" stopColor="#ff4fa3" />
          <stop offset="1" stopColor="#ffc24b" />
        </linearGradient>
      </defs>
      <rect width="64" height="64" rx="15" fill={`url(#${id}bg)`} />
      <path
        d="M13 23V13h10M41 13h10v10M51 41v10H41M23 51H13V41"
        fill="none"
        stroke="#fff"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M17 44c9 0 10-11 16-14s13-1 15-11"
        fill="none"
        stroke={`url(#${id}ink)`}
        strokeWidth="8"
        strokeLinecap="round"
      />
    </svg>
  )
}

/** Ionicons "language" mark — the translate glyph. */
function LanguageIcon() {
  return (
    <svg width="19" height="19" viewBox="0 0 512 512" fill="currentColor" aria-hidden="true">
      <path d="M478.33,433.6l-90-218a22,22,0,0,0-40.67,0l-90,218a22,22,0,1,0,40.67,16.79L316.66,406H419.33l18.33,44.39A22,22,0,0,0,458,464a22,22,0,0,0,20.32-30.4ZM334.83,362,368,281.65,401.17,362Z" />
      <path d="M267.84,342.92a22,22,0,0,0-4.89-30.7c-.2-.15-15-11.13-36.49-34.73,39.65-53.68,62.11-114.75,71.27-143.49H330a22,22,0,0,0,0-44H214V70a22,22,0,0,0-44,0V90H54a22,22,0,0,0,0,44H251.25c-9.52,26.95-27.05,69.5-53.79,108.36-31.41-41.68-43.08-68.65-43.17-68.87a22,22,0,0,0-40.58,17c.58,1.38,14.55,34.23,52.86,83.93.92,1.19,1.83,2.35,2.74,3.51-39.24,44.35-77.74,71.86-93.85,80.74a22,22,0,1,0,21.07,38.63c2.16-1.18,48.6-26.89,101.63-85.59,22.52,24.08,38,35.44,38.93,36.1a22,22,0,0,0,30.75-4.9Z" />
    </svg>
  )
}

/**
 * Language picker shown as a single icon; the locale list reveals on hover
 * (and on keyboard focus, so it stays usable without a mouse). The label lives
 * in the `title`/`aria-label` so the icon alone is self-explanatory on hover.
 */
function LocaleSwitcher() {
  const t = useT()
  const [locale, setLocale] = useLocale()
  return (
    <div className="group relative">
      <button
        type="button"
        title={t('Language')}
        aria-label={t('Language')}
        aria-haspopup="menu"
        className="flex h-9 w-9 items-center justify-center rounded-lg text-ink-500 transition-colors hover:bg-ink-50 hover:text-ink-900 group-focus-within:bg-ink-50 group-focus-within:text-ink-900"
      >
        <LanguageIcon />
      </button>
      {/* pt-2 keeps the hover bridge continuous so the menu doesn't flicker
          when the pointer crosses the gap from the trigger */}
      <div
        role="menu"
        className="invisible absolute right-0 top-full z-50 pt-2 opacity-0 transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100"
      >
        <div className="min-w-[9rem] overflow-hidden rounded-xl border border-ink-100 bg-white py-1 shadow-lg">
          {LOCALES.map((l) => {
            const active = l.id === locale
            return (
              <button
                key={l.id}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => setLocale(l.id as Locale)}
                className={`flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm transition-colors hover:bg-ink-50 ${
                  active ? 'font-semibold text-brand-600' : 'text-ink-700'
                }`}
              >
                {l.label}
                {active && (
                  <svg
                    viewBox="0 0 24 24"
                    className="h-3.5 w-3.5 shrink-0"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    aria-hidden
                  >
                    <path d="m5 13 4 4L19 7" />
                  </svg>
                )}
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}

export function SiteNav() {
  const t = useT()
  const navigate = useNavigate()

  const startBlank = async () => {
    const doc = newBlankDoc(1080, 1080)
    await saveDoc(doc)
    navigate(`/editor/${doc.id}`)
  }

  return (
    <header className="sticky top-0 z-40 border-b border-ink-100 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-3 px-4 sm:gap-6">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="hidden text-[17px] font-extrabold tracking-tight text-ink-950 sm:inline">
            Artboard
          </span>
        </Link>
        <nav className="flex items-center gap-3 text-sm font-medium text-ink-500 sm:gap-5">
          <Link to="/templates" className="transition-colors hover:text-ink-900">
            {t('Templates')}
          </Link>
          <Link to="/designs" className="whitespace-nowrap transition-colors hover:text-ink-900">
            {t('My designs')}
          </Link>
          <a
            href="https://github.com/artboard/artboard"
            target="_blank"
            rel="noreferrer"
            title="GitHub"
            className="hidden h-9 w-9 items-center justify-center rounded-lg sm:flex text-ink-500 transition-colors hover:bg-ink-50 hover:text-ink-900"
          >
            <span className="sr-only">GitHub</span>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <path d="M12 .5C5.37.5 0 5.78 0 12.29c0 5.21 3.44 9.63 8.21 11.19.6.11.82-.25.82-.56 0-.28-.01-1.02-.02-2-3.34.71-4.04-1.58-4.04-1.58-.55-1.37-1.34-1.74-1.34-1.74-1.09-.73.08-.72.08-.72 1.2.08 1.84 1.21 1.84 1.21 1.07 1.8 2.81 1.28 3.5.98.11-.76.42-1.28.76-1.57-2.67-.3-5.47-1.31-5.47-5.84 0-1.29.47-2.34 1.24-3.17-.12-.3-.54-1.52.12-3.18 0 0 1.01-.32 3.3 1.21a11.6 11.6 0 0 1 3-.4c1.02 0 2.05.13 3 .4 2.29-1.53 3.3-1.21 3.3-1.21.66 1.66.24 2.88.12 3.18.77.83 1.24 1.88 1.24 3.17 0 4.54-2.81 5.54-5.49 5.83.43.36.81 1.08.81 2.18 0 1.58-.01 2.85-.01 3.24 0 .31.21.68.83.56C20.56 21.91 24 17.5 24 12.29 24 5.78 18.63.5 12 .5Z" />
            </svg>
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-2 sm:gap-4">
          <LocaleSwitcher />
          <button
            onClick={startBlank}
            className="whitespace-nowrap rounded-xl bg-brand-600 px-3 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 sm:px-4 sm:text-sm"
          >
            {t('Start designing')}
          </button>
        </div>
      </div>
    </header>
  )
}

export function SiteFooter() {
  const t = useT()
  return (
    <footer className="mt-20 border-t border-ink-100 py-10 text-center text-sm text-ink-400">
      <p>
        Artboard — {t('free & open-source design editor')} ·{' '}
        <a
          className="font-medium text-ink-600 hover:text-brand-600"
          href="https://github.com/artboard/artboard"
          target="_blank"
          rel="noreferrer"
        >
          GitHub
        </a>{' '}
        ·{' '}
        <a
          className="font-medium text-ink-600 hover:text-brand-600"
          href="https://www.npmjs.com/package/artboard"
          target="_blank"
          rel="noreferrer"
        >
          npm
        </a>{' '}
        · {t('Apache-2.0 License')}
      </p>
      <p className="mt-1.5 text-xs">
        {t('No account. No cloud. Your designs stay on your device.')}
      </p>
    </footer>
  )
}
