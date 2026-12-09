'use client'

import { useEffect, useState } from 'react'
import Icon from '@/components/icons/Icon'

interface Sub {
  id: string
  name: string
}
interface Cat {
  id: string
  name: string
  subcategories: Sub[]
}

const field =
  'w-full px-3 py-2 bg-white border border-ink/25 rounded-lg text-ink placeholder-ink/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 text-sm transition-all'

export default function TaxonomyAdminPage() {
  const [cats, setCats] = useState<Cat[]>([])
  /** Texto SEO por clave "categoria" o "categoria/subcategoria". */
  const [seo, setSeo] = useState<Record<string, string>>({})
  const [metaTitle, setMetaTitle] = useState<Record<string, string>>({})
  const [metaDescription, setMetaDescription] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetch('/api/admin/taxonomy')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) {
          setCats(d.taxonomy)
          // Sin esto el editor abre en blanco y guardar BORRA lo que hubiera.
          setSeo(d.seo ?? {})
          setMetaTitle(d.metaTitle ?? {})
          setMetaDescription(d.metaDescription ?? {})
        } else setError(d.error || 'No se pudo cargar')
      })
      .catch(() => setError('Error de red al cargar'))
      .finally(() => setLoading(false))
  }, [])

  const setCatName = (id: string, name: string) => setCats((cs) => cs.map((c) => (c.id === id ? { ...c, name } : c)))

  const setSub = (cid: string, i: number, name: string) =>
    setCats((cs) =>
      cs.map((c) =>
        c.id === cid ? { ...c, subcategories: c.subcategories.map((s, idx) => (idx === i ? { ...s, name } : s)) } : c,
      ),
    )

  const addSub = (cid: string) =>
    setCats((cs) =>
      cs.map((c) => (c.id === cid ? { ...c, subcategories: [...c.subcategories, { id: '', name: '' }] } : c)),
    )

  const removeSub = (cid: string, i: number) =>
    setCats((cs) =>
      cs.map((c) => (c.id === cid ? { ...c, subcategories: c.subcategories.filter((_, idx) => idx !== i) } : c)),
    )

  const moveSub = (cid: string, i: number, dir: -1 | 1) =>
    setCats((cs) =>
      cs.map((c) => {
        if (c.id !== cid) return c
        const arr = [...c.subcategories]
        const j = i + dir
        if (j < 0 || j >= arr.length) return c
        ;[arr[i], arr[j]] = [arr[j], arr[i]]
        return { ...c, subcategories: arr }
      }),
    )

  const save = async () => {
    setSaving(true)
    setNote('')
    setError('')
    const names: Record<string, string> = {}
    const subs: Record<string, Sub[]> = {}
    for (const c of cats) {
      names[c.id] = c.name.trim()
      subs[c.id] = c.subcategories.map((s) => ({ id: s.id, name: s.name.trim() })).filter((s) => s.name)
    }
    try {
      const res = await fetch('/api/admin/taxonomy', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ names, subs, seo, metaTitle, metaDescription }),
      })
      const data = await res.json()
      if (data.success) {
        setCats(data.taxonomy)
        if (data.seo) setSeo(data.seo)
        if (data.metaTitle) setMetaTitle(data.metaTitle)
        if (data.metaDescription) setMetaDescription(data.metaDescription)
        setNote('✓ Taxonomía guardada. Las páginas se actualizan en breve.')
      } else setError(data.error || 'No se pudo guardar')
    } catch {
      setError('Error de red al guardar')
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <p className="text-sm text-ink/60">Cargando taxonomía…</p>

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-extrabold text-ink">Taxonomía</h1>
          <p className="text-sm text-ink/60 mt-1 max-w-2xl">
            Renombra las categorías y gestiona sus subcategorías (crear, renombrar, reordenar, borrar). Las 11
            categorías principales son fijas (por sus iconos y URLs); aquí solo cambias su{' '}
            <strong>nombre visible</strong>.
          </p>
        </div>
        <button
          onClick={save}
          disabled={saving}
          className="bg-ink hover:bg-accent text-white font-bold text-sm px-5 py-2.5 rounded-lg active:scale-[0.98] transition-all disabled:opacity-40"
        >
          {saving ? 'Guardando…' : 'Guardar cambios'}
        </button>
      </div>

      {note && (
        <p className="text-xs text-green-700 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{note}</p>
      )}
      {error && <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {cats.map((c) => (
          <div key={c.id} className="rounded-xl border border-ink/10 bg-white p-4 space-y-3">
            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-ink/60">
                Categoría · <span className="font-mono">{c.id}</span>
              </label>
              <input
                value={c.name}
                onChange={(e) => setCatName(c.id, e.target.value)}
                className={`${field} font-bold`}
              />
            </div>

            <div className="space-y-1">
              <label className="text-[10px] font-bold uppercase tracking-widest text-ink/60">
                Texto de la categoría (SEO)
              </label>
              <textarea
                value={seo[c.id] ?? ''}
                onChange={(e) => setSeo((s) => ({ ...s, [c.id]: e.target.value }))}
                rows={3}
                maxLength={4000}
                placeholder="Un par de párrafos propios: qué buscar, cómo elegir, para qué pesca sirve…"
                className={`${field} text-xs`}
              />
              <p className="text-[10px] text-ink/60">
                Sale en la página de la categoría, debajo del título. Un salto de línea separa párrafos.
              </p>
              <label className="block pt-1">
                <span className="text-[10px] font-bold uppercase tracking-widest text-ink/60">Meta title</span>
                <input
                  value={metaTitle[c.id] ?? ''}
                  onChange={(e) => setMetaTitle((s) => ({ ...s, [c.id]: e.target.value }))}
                  maxLength={70}
                  placeholder="Vacío = el automático"
                  className={`${field} text-xs`}
                />
                <span className="text-[10px] text-ink/60">{(metaTitle[c.id] ?? '').length}/70</span>
              </label>
              <label className="block">
                <span className="text-[10px] font-bold uppercase tracking-widest text-ink/60">Meta description</span>
                <textarea
                  value={metaDescription[c.id] ?? ''}
                  onChange={(e) => setMetaDescription((s) => ({ ...s, [c.id]: e.target.value }))}
                  rows={2}
                  maxLength={180}
                  placeholder="Vacío = la automática"
                  className={`${field} text-xs`}
                />
                <span className="text-[10px] text-ink/60">{(metaDescription[c.id] ?? '').length}/180</span>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-widest text-ink/60">Subcategorías</span>
                <button onClick={() => addSub(c.id)} className="text-xs font-bold text-accent hover:underline">
                  + Añadir
                </button>
              </div>
              {c.subcategories.length === 0 && <p className="text-xs text-ink/60">Sin subcategorías.</p>}
              {c.subcategories.map((s, i) => (
                <div key={i} className="space-y-1">
                  <div className="flex items-center gap-1.5">
                    <input
                      value={s.name}
                      onChange={(e) => setSub(c.id, i, e.target.value)}
                      placeholder="Nombre de la subcategoría"
                      className={`${field} py-1.5 text-xs`}
                    />
                    <button
                      onClick={() => moveSub(c.id, i, -1)}
                      disabled={i === 0}
                      className="w-6 h-7 flex-shrink-0 rounded bg-white border border-ink/10 text-ink/60 hover:text-ink disabled:opacity-30 text-xs"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => moveSub(c.id, i, 1)}
                      disabled={i === c.subcategories.length - 1}
                      className="w-6 h-7 flex-shrink-0 rounded bg-white border border-ink/10 text-ink/60 hover:text-ink disabled:opacity-30 text-xs"
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => removeSub(c.id, i)}
                      className="w-6 h-7 flex-shrink-0 rounded bg-white border border-red-200 text-red-500 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Icon name="close" className="w-3 h-3" strokeWidth={2.2} />
                    </button>
                  </div>
                  {/* El texto se guarda con la clave "categoria/subcategoria",
                        así que la subcategoría necesita id. Una recién añadida aún
                        no lo tiene: se le asigna al guardar, y entonces aparece su
                        campo. */}
                  {s.id ? (
                    <div className="space-y-1">
                      <textarea
                        value={seo[`${c.id}/${s.id}`] ?? ''}
                        onChange={(e) => setSeo((x) => ({ ...x, [`${c.id}/${s.id}`]: e.target.value }))}
                        rows={2}
                        maxLength={4000}
                        placeholder={`Texto de ${s.name || 'esta subcategoría'} para SEO…`}
                        className={`${field} py-1.5 text-[11px]`}
                      />
                      <input
                        value={metaTitle[`${c.id}/${s.id}`] ?? ''}
                        onChange={(e) => setMetaTitle((x) => ({ ...x, [`${c.id}/${s.id}`]: e.target.value }))}
                        maxLength={70}
                        placeholder="Meta title (vacío = automático)"
                        className={`${field} py-1 text-[11px]`}
                      />
                      <textarea
                        value={metaDescription[`${c.id}/${s.id}`] ?? ''}
                        onChange={(e) => setMetaDescription((x) => ({ ...x, [`${c.id}/${s.id}`]: e.target.value }))}
                        rows={2}
                        maxLength={180}
                        placeholder="Meta description (vacío = automática)"
                        className={`${field} py-1 text-[11px]`}
                      />
                    </div>
                  ) : (
                    <p className="text-[10px] text-ink/60 pl-1">Guarda para poder escribirle texto SEO.</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-ink/60">
        Nota: al borrar una subcategoría, los productos que la tuvieran asignada quedan sin subcategoría (no se borran).
        Renombrar mantiene la asignación de los productos.
      </p>
    </div>
  )
}
