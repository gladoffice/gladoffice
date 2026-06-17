import { Link, useNavigate } from 'react-router-dom'
import { LOCALES, useLocale, useT, type Locale } from 'artboard'
import { newBlankDoc, saveDoc } from '../lib/docs'

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span
      className="inline-block rounded-lg bg-gradient-to-br from-brand-500 via-brand-600 to-pink-500 shadow-sm"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <svg viewBox="0 0 64 64" className="h-full w-full p-1">
        <circle cx="24" cy="26" r="9" fill="#ffd166" />
        <rect
          x="34"
          y="32"
          width="18"
          height="18"
          rx="4"
          fill="#ff9ec6"
          transform="rotate(8 43 41)"
        />
        <path d="M14 48 L26 36 L34 44 L24 52 Z" fill="#7ae0c3" />
      </svg>
    </span>
  )
}

function LocaleSwitcher() {
  const t = useT()
  const [locale, setLocale] = useLocale()
  return (
    <label className="flex items-center gap-1 text-ink-500" title={t('Language')}>
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M3 12h18M12 3a14.5 14.5 0 0 1 0 18M12 3a14.5 14.5 0 0 0 0 18" />
      </svg>
      <select
        value={locale}
        onChange={(e) => setLocale(e.target.value as Locale)}
        aria-label={t('Language')}
        className="cursor-pointer bg-transparent text-sm font-medium text-ink-600 outline-none transition-colors hover:text-ink-900"
      >
        {LOCALES.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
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
      <div className="mx-auto flex h-14 max-w-6xl items-center gap-6 px-4">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="text-[17px] font-extrabold tracking-tight text-ink-950">
            Artboard
          </span>
        </Link>
        <nav className="flex items-center gap-5 text-sm font-medium text-ink-500">
          <Link to="/templates" className="transition-colors hover:text-ink-900">
            {t('Templates')}
          </Link>
          <a
            href="https://github.com/artboard/artboard"
            target="_blank"
            rel="noreferrer"
            className="transition-colors hover:text-ink-900"
          >
            GitHub
          </a>
        </nav>
        <div className="ml-auto flex items-center gap-4">
          <LocaleSwitcher />
          <button
            onClick={startBlank}
            className="rounded-xl bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700"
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
        {t('No account. No cloud. No AI. Your designs stay on your device.')}
      </p>
    </footer>
  )
}
