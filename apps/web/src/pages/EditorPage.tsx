import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Artboard, useT, type ArtboardDocument, type EditorConfig } from '@artboard/editor'
import {
  TEMPLATE_INDEX,
  categoryLabel,
  loadSearchResources,
  loadTemplate,
} from '@artboard/templates'
import { getDoc, saveDoc } from '../lib/docs'

export default function EditorPage() {
  const t = useT()
  const { docId } = useParams<{ docId: string }>()
  const navigate = useNavigate()
  const [doc, setDoc] = useState<ArtboardDocument | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    let cancelled = false
    setDoc(null)
    setMissing(false)
    if (!docId) return
    getDoc(docId).then((d) => {
      if (cancelled) return
      if (d) setDoc(d)
      else setMissing(true)
    })
    return () => {
      cancelled = true
    }
  }, [docId])

  const config = useMemo<EditorConfig>(
    () => ({
      templates: TEMPLATE_INDEX,
      loadTemplate,
      loadSearchResources,
      categoryLabel,
      onSave: saveDoc,
      onBack: () => navigate('/'),
      onCreateDocument: async (created, { open }) => {
        await saveDoc(created)
        if (open) navigate(`/editor/${created.id}`)
      },
    }),
    [navigate],
  )

  if (missing) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-3 text-ink-600">
        <p className="text-lg font-semibold">{t('Design not found')}</p>
        <button
          onClick={() => navigate('/')}
          className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700"
        >
          {t('Back to home')}
        </button>
      </div>
    )
  }

  if (!doc) {
    return (
      <div className="flex h-screen items-center justify-center text-ink-400">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand-600" />
      </div>
    )
  }

  return (
    <div className="h-screen">
      <Artboard document={doc} config={config} />
    </div>
  )
}
