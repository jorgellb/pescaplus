'use client'

import { useEffect, useRef, useState } from 'react'
import type { Product } from '@/types'
import { FISHING_TYPES, SUBCATEGORIES, type Subcategory } from '@/lib/fishing'
import { renderDescription } from '@/lib/markdown'
import ProductImage from '@/components/ProductImage'
import Icon from '@/components/icons/Icon'

type TaxCategory = { id: string; name: string; subcategories: Subcategory[] }
const DEFAULT_TAX: TaxCategory[] = FISHING_TYPES.map((t) => ({
  id: t.id,
  name: t.name,
  subcategories: SUBCATEGORIES[t.id] ?? [],
}))

interface ProductEditorProps {
  initial: Product | null
  onClose: () => void
  onSaved: () => void
}

type ImageRow = { url: string; alt: string }
type FormState = {
  title: string
  typeFishing: string
  categories: string[]
  subcategories: string[]
  price: string
  currency: string
  rating: string
  reviews: string
  images: ImageRow[]
  videoUrl: string
  affiliateUrl: string
  description: string
  seoTitle: string
  seoDescription: string
  inStock: boolean
  aiOptimized: boolean
}

function toForm(p: Product | null): FormState {
  const images: ImageRow[] = (p?.images ?? []).map((url, i) => ({ url, alt: p?.imageAlts?.[i] ?? '' }))
  const primary = p?.typeFishing ?? FISHING_TYPES[0].id
  return {
    title: p?.title ?? '',
    typeFishing: primary,
    categories: p?.categories?.length ? [...new Set([primary, ...p.categories])] : [primary],
    subcategories: p?.subcategories?.length ? p.subcategories : p?.subcategory ? [p.subcategory] : [],
    price: p ? String(p.price) : '',
    currency: p?.currency ?? 'EUR',
    rating: p ? String(p.rating) : '4.6',
    reviews: p ? String(p.reviews) : '0',
    images: images.length ? images : [{ url: '', alt: '' }],
    videoUrl: p?.videoUrl ?? '',
    affiliateUrl: p?.affiliateUrl ?? 'https://www.aliexpress.com',
    description: p?.description ?? '',
    seoTitle: p?.seoTitle ?? '',
    seoDescription: p?.seoDescription ?? '',
    inStock: p?.inStock ?? true,
    aiOptimized: p?.aiOptimized ?? false,
  }
}

const field =
  'w-full px-3 py-2.5 bg-white border border-ink/25 rounded-lg text-ink placeholder-ink/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 text-sm transition-all'
const labelCls = 'text-[11px] font-bold uppercase tracking-widest text-ink/60'

export default function ProductEditor({ initial, onClose, onSaved }: ProductEditorProps) {
  const [form, setForm] = useState<FormState>(toForm(initial))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [showPreview, setShowPreview] = useState(false)
  const descRef = useRef<HTMLTextAreaElement>(null)

  const [aiPrompt, setAiPrompt] = useState('')
  const [aiLoading, setAiLoading] = useState(false)
  const [aiNote, setAiNote] = useState('')
  const [rewritePrompt, setRewritePrompt] = useState('')
  const [rewriteLoading, setRewriteLoading] = useState(false)
  const [polishLoading, setPolishLoading] = useState(false)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  // --- taxonomy (categories + subcategories, with admin overrides) ---
  const [tax, setTax] = useState<TaxCategory[]>(DEFAULT_TAX)
  useEffect(() => {
    fetch('/api/admin/taxonomy')
      .then((r) => r.json())
      .then((d) => {
        if (d.success && Array.isArray(d.taxonomy) && d.taxonomy.length) setTax(d.taxonomy)
      })
      .catch(() => {})
  }, [])

  const subsOf = (catId: string) => tax.find((c) => c.id === catId)?.subcategories ?? []
  // Subcategory ids valid for the currently selected categories.
  const allowedSubs = (cats: string[]) => new Set(cats.flatMap((c) => subsOf(c).map((s) => s.id)))

  const toggleCategory = (id: string) =>
    setForm((f) => {
      const has = f.categories.includes(id)
      let categories = has ? f.categories.filter((c) => c !== id) : [...f.categories, id]
      if (categories.length === 0) categories = [id] // never leave it empty
      // If the primary was removed, promote the first remaining category.
      const typeFishing = categories.includes(f.typeFishing) ? f.typeFishing : categories[0]
      // Drop subcategories that no longer belong to any selected category.
      const allowed = allowedSubs(categories)
      const subcategories = f.subcategories.filter((s) => allowed.has(s))
      return { ...f, categories, typeFishing, subcategories }
    })

  const setPrimary = (id: string) =>
    setForm((f) => ({
      ...f,
      typeFishing: id,
      categories: f.categories.includes(id) ? f.categories : [...f.categories, id],
    }))

  const toggleSub = (subId: string) =>
    setForm((f) => ({
      ...f,
      subcategories: f.subcategories.includes(subId)
        ? f.subcategories.filter((s) => s !== subId)
        : [...f.subcategories, subId],
    }))

  // --- image manager ---
  const setImage = (i: number, patch: Partial<ImageRow>) =>
    setForm((f) => ({ ...f, images: f.images.map((r, idx) => (idx === i ? { ...r, ...patch } : r)) }))
  const addImage = () => setForm((f) => ({ ...f, images: [...f.images, { url: '', alt: '' }] }))
  const removeImage = (i: number) =>
    setForm((f) => ({ ...f, images: f.images.filter((_, idx) => idx !== i) || [{ url: '', alt: '' }] }))
  const moveImage = (i: number, dir: -1 | 1) =>
    setForm((f) => {
      const arr = [...f.images]
      const j = i + dir
      if (j < 0 || j >= arr.length) return f
      ;[arr[i], arr[j]] = [arr[j], arr[i]]
      return { ...f, images: arr }
    })

  // --- description toolbar ---
  const surround = (before: string, after: string, placeholder: string) => {
    const ta = descRef.current
    if (!ta) return
    const { selectionStart: s, selectionEnd: e, value } = ta
    const sel = value.slice(s, e) || placeholder
    const next = value.slice(0, s) + before + sel + after + value.slice(e)
    set('description', next)
    requestAnimationFrame(() => {
      ta.focus()
      ta.selectionStart = s + before.length
      ta.selectionEnd = s + before.length + sel.length
    })
  }
  const bulletLines = () => {
    const ta = descRef.current
    if (!ta) return
    const { selectionStart: s, selectionEnd: e, value } = ta
    const block = value.slice(s, e) || 'Elemento'
    const bulleted = block
      .split('\n')
      .map((l) => (l.trim() ? `- ${l.replace(/^- /, '')}` : l))
      .join('\n')
    set('description', value.slice(0, s) + bulleted + value.slice(e))
    requestAnimationFrame(() => ta.focus())
  }

  const generateWithAI = async () => {
    if (!aiPrompt.trim()) return
    setAiLoading(true)
    setAiNote('')
    setError('')
    try {
      const res = await fetch('/api/admin/generate-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: aiPrompt, typeFishing: form.typeFishing, currency: form.currency }),
      })
      const data = await res.json()
      if (data.success) {
        const d = data.draft
        setForm((f) => ({
          ...f,
          title: d.title ?? f.title,
          description: d.description ?? f.description,
          price: d.price != null ? String(d.price) : f.price,
          currency: d.currency ?? f.currency,
          typeFishing: d.typeFishing ?? f.typeFishing,
          categories: [...new Set([d.typeFishing ?? f.typeFishing, ...f.categories])],
          rating: d.rating != null ? String(d.rating) : f.rating,
          reviews: d.reviews != null ? String(d.reviews) : f.reviews,
          affiliateUrl: d.affiliateUrl || f.affiliateUrl,
          images: d.imageUrl ? [{ url: d.imageUrl, alt: '' }, ...f.images.filter((r) => r.url)] : f.images,
        }))
        setAiNote(
          d.generatedBy === 'ai'
            ? '✨ Ficha generada con IA. Revisa y ajusta antes de guardar.'
            : '✨ Generada con el asistente offline (configura Groq u OpenRouter para IA real).',
        )
      } else setError(data.error || 'No se pudo generar la ficha')
    } catch {
      setError('Error de red al generar con IA')
    } finally {
      setAiLoading(false)
    }
  }

  const rewriteWithAI = async () => {
    if (!rewritePrompt.trim() || !form.title.trim()) return
    setRewriteLoading(true)
    setAiNote('')
    setError('')
    try {
      const res = await fetch('/api/admin/rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'product',
          instruction: rewritePrompt,
          title: form.title,
          description: form.description,
          seoDescription: form.seoDescription,
          typeFishing: form.typeFishing,
        }),
      })
      const data = await res.json()
      if (data.success) {
        const d = data.draft
        setForm((f) => ({
          ...f,
          title: d.title ?? f.title,
          description: d.description ?? f.description,
          seoDescription: d.seoDescription ?? f.seoDescription,
        }))
        setAiNote(
          d.generatedBy === 'ai'
            ? '✨ Ficha reescrita según tu indicación. Revisa antes de guardar.'
            : 'Configura Groq u OpenRouter para reescribir con IA (no se ha cambiado nada).',
        )
      } else setError(data.error || 'No se pudo reescribir')
    } catch {
      setError('Error de red al reescribir')
    } finally {
      setRewriteLoading(false)
    }
  }

  const polishSeo = async () => {
    if (!form.title.trim()) return
    setPolishLoading(true)
    setAiNote('')
    setError('')
    try {
      const imageCount = form.images.filter((r) => r.url.trim()).length
      const res = await fetch('/api/admin/rewrite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'product-seo',
          title: form.title,
          description: form.description,
          seoTitle: form.seoTitle,
          seoDescription: form.seoDescription,
          typeFishing: form.typeFishing,
          imageCount,
        }),
      })
      const data = await res.json()
      if (data.success) {
        const d = data.draft
        setForm((f) => {
          // Map the returned alts onto the image rows that have a URL, in order.
          let altIdx = 0
          const images = f.images.map((r) => {
            if (!r.url.trim()) return r
            const alt = d.imageAlts?.[altIdx]
            altIdx += 1
            return alt ? { ...r, alt } : r
          })
          return {
            ...f,
            title: d.title ?? f.title,
            seoTitle: d.seoTitle ?? f.seoTitle,
            description: d.description ?? f.description,
            seoDescription: d.seoDescription ?? f.seoDescription,
            images,
            aiOptimized: d.generatedBy === 'ai' ? true : f.aiOptimized,
          }
        })
        setAiNote(
          d.generatedBy === 'ai'
            ? '✨ Ficha pulida para SEO: título limpio, descripción con enlace interno a su categoría, metadatos y alt de imágenes optimizados. Revisa antes de guardar.'
            : 'Configura Groq u OpenRouter para pulir con IA (no se ha cambiado nada).',
        )
      } else setError(data.error || 'No se pudo pulir la ficha')
    } catch {
      setError('Error de red al pulir SEO')
    } finally {
      setPolishLoading(false)
    }
  }

  const save = async () => {
    setError('')
    const price = parseFloat(form.price)
    if (form.title.trim().length < 2) return setError('El título es obligatorio (mínimo 2 caracteres).')
    if (!Number.isFinite(price) || price < 0) return setError('Introduce un precio válido.')

    const rows = form.images.filter((r) => r.url.trim())
    setSaving(true)
    const payload = {
      title: form.title.trim(),
      description: form.description.trim(),
      seoTitle: form.seoTitle.trim(),
      seoDescription: form.seoDescription.trim(),
      imageUrl: rows[0]?.url.trim() || '',
      images: rows.map((r) => r.url.trim()),
      imageAlts: rows.map((r) => r.alt.trim()),
      videoUrl: form.videoUrl.trim(),
      price,
      currency: form.currency.trim() || 'EUR',
      affiliateUrl: form.affiliateUrl.trim(),
      category: 'fishing',
      typeFishing: form.typeFishing,
      categories: [...new Set([form.typeFishing, ...form.categories])],
      subcategories: form.subcategories,
      rating: parseFloat(form.rating) || 0,
      reviews: parseInt(form.reviews, 10) || 0,
      inStock: form.inStock,
      aiOptimized: form.aiOptimized,
    }

    try {
      const res = initial
        ? await fetch(`/api/products/${initial.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
        : await fetch('/api/products', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
          })
      const data = await res.json()
      if (data.success) onSaved()
      else setError(data.error || 'No se pudo guardar')
    } catch {
      setError('Error de red al guardar')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-white backdrop-blur-sm p-4 sm:p-8"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl my-4 rounded-2xl bg-white border border-ink/10 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-6 py-4 border-b border-ink/10 sticky top-0 bg-white rounded-t-2xl z-10">
          <h2 className="text-lg font-extrabold text-ink">{initial ? 'Editar producto' : 'Nuevo producto'}</h2>
          <button onClick={onClose} className="text-ink/60 hover:text-ink/80">
            <Icon name="close" className="w-5 h-5" strokeWidth={2} />
          </button>
        </div>

        <div className="p-6 space-y-7">
          {/* AI assistant */}
          <div className="rounded-xl border border-accent/30 bg-accent/5 p-4 space-y-3">
            <div className="flex items-center gap-2 text-accent">
              <Icon name="robot" className="w-5 h-5" strokeWidth={1.7} />
              <span className="text-xs font-bold uppercase tracking-widest">Generar ficha con IA</span>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={aiPrompt}
                onChange={(e) => setAiPrompt(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && generateWithAI()}
                placeholder="Ej: carrete de spinning estanco para lucio"
                className={field}
              />
              <button
                onClick={generateWithAI}
                disabled={aiLoading || !aiPrompt.trim()}
                className="whitespace-nowrap bg-ink hover:bg-accent text-ink font-bold text-sm px-4 py-2.5 rounded-lg active:scale-[0.98] transition-all disabled:opacity-40"
              >
                {aiLoading ? (
                  'Generando…'
                ) : (
                  <>
                    Generar <Icon name="sparkles" className="w-3.5 h-3.5 inline -mt-0.5" strokeWidth={1.8} />
                  </>
                )}
              </button>
            </div>

            <div className="border-t border-accent/20 pt-3 space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-widest text-accent/80">
                Reescribir lo actual con IA
              </span>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={rewritePrompt}
                  onChange={(e) => setRewritePrompt(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && rewriteWithAI()}
                  placeholder="Ej: más persuasivo, resalta la durabilidad y el uso en mar"
                  className={field}
                />
                <button
                  onClick={rewriteWithAI}
                  disabled={rewriteLoading || !rewritePrompt.trim() || !form.title.trim()}
                  className="whitespace-nowrap bg-paper hover:bg-ink hover:text-paper text-ink border border-ink/12 font-bold text-sm px-4 py-2.5 rounded-lg active:scale-[0.98] transition-all disabled:opacity-40"
                >
                  {rewriteLoading ? 'Reescribiendo…' : 'Reescribir ↻'}
                </button>
              </div>
              <p className="text-[10px] text-ink/60">
                Toma el título, la descripción y la meta actuales y los reescribe según tu indicación.
              </p>
            </div>

            <div className="border-t border-accent/20 pt-3">
              <button
                onClick={polishSeo}
                disabled={polishLoading || !form.title.trim()}
                className="w-full bg-accent text-paper hover:opacity-90 font-bold text-sm px-4 py-2.5 rounded-lg active:scale-[0.99] transition-all disabled:opacity-40"
              >
                {polishLoading ? (
                  'Puliendo SEO…'
                ) : (
                  <>
                    <Icon name="sparkles" className="w-3.5 h-3.5 inline -mt-0.5" strokeWidth={1.8} /> Pulir SEO (limpia
                    el título, describe y optimiza)
                  </>
                )}
              </button>
              <p className="text-[10px] text-ink/60 mt-1.5">
                Un clic: quita nombres de vendedor del título y genera título, descripción y metadatos optimizados para
                SEO.
              </p>
            </div>

            {aiNote && <p className="text-[11px] text-accent">{aiNote}</p>}
          </div>

          {/* Core fields */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="relative aspect-square rounded-xl overflow-hidden bg-paper border border-ink/10">
              <ProductImage
                src={form.images[0]?.url ?? ''}
                alt={form.title || 'Vista previa'}
                className="absolute inset-0 w-full h-full object-cover"
              />
            </div>
            <div className="sm:col-span-2 space-y-3">
              <div className="space-y-1">
                <label className={labelCls}>Título</label>
                <input value={form.title} onChange={(e) => set('title', e.target.value)} className={field} />
              </div>
              <div className="space-y-1">
                <label className={labelCls}>Categoría principal (define la URL y las migas)</label>
                <select value={form.typeFishing} onChange={(e) => setPrimary(e.target.value)} className={field}>
                  {tax.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Categories (multi) + stock */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className={`${labelCls} inline-flex items-center gap-1`}>
                Categorías (marca una o varias · <Icon name="star" className="w-2.5 h-2.5" /> = principal)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {tax.map((t) => {
                  const on = form.categories.includes(t.id)
                  const isPrimary = form.typeFishing === t.id
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => toggleCategory(t.id)}
                      className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors ${
                        on ? 'bg-ink text-white border-ink' : 'bg-white text-ink/60 border-ink/12 hover:border-ink/40'
                      }`}
                      title={on ? 'Quitar de esta categoría' : 'Añadir a esta categoría'}
                    >
                      {isPrimary && <Icon name="star" className="w-2.5 h-2.5 inline -mt-0.5 mr-0.5" />}
                      {t.name}
                    </button>
                  )
                })}
              </div>
              <p className="text-[10px] text-ink/60">
                El producto aparecerá en todas las categorías marcadas. La principal define su URL y migas de pan.
              </p>
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Stock</label>
              <label className="flex items-center gap-2 h-[42px] px-3 bg-white border border-ink/25 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.inStock}
                  onChange={(e) => set('inStock', e.target.checked)}
                  className="accent-accent"
                />
                <span className="text-sm text-ink/60">Disponible</span>
              </label>
            </div>
            <div className="space-y-1">
              <label className={labelCls}>SEO</label>
              <label className="flex items-center gap-2 h-[42px] px-3 bg-white border border-ink/25 rounded-lg cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.aiOptimized}
                  onChange={(e) => set('aiOptimized', e.target.checked)}
                  className="accent-accent"
                />
                <span className="text-sm text-ink/60">Optimizado</span>
              </label>
            </div>
          </div>

          {/* Subcategories (multi, per selected category) */}
          <div className="space-y-2">
            <label className={labelCls}>Subcategorías (marca dónde va, dentro de cada categoría)</label>
            <div className="space-y-2.5 rounded-xl border border-ink/[0.07] bg-paper p-3">
              {form.categories.map((catId) => {
                const cat = tax.find((c) => c.id === catId)
                const subs = cat?.subcategories ?? []
                if (subs.length === 0) return null
                return (
                  <div key={catId} className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[10px] font-bold uppercase tracking-widest text-ink/60 w-full sm:w-28 sm:flex-shrink-0">
                      {cat?.name}
                    </span>
                    {subs.map((s) => {
                      const on = form.subcategories.includes(s.id)
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => toggleSub(s.id)}
                          className={`px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors ${
                            on
                              ? 'bg-accent text-paper border-accent'
                              : 'bg-white text-ink/60 border-ink/12 hover:border-ink/40'
                          }`}
                        >
                          {s.name}
                        </button>
                      )
                    })}
                  </div>
                )
              })}
              {form.categories.every((c) => (tax.find((t) => t.id === c)?.subcategories.length ?? 0) === 0) && (
                <p className="text-[11px] text-ink/60">Las categorías seleccionadas no tienen subcategorías.</p>
              )}
            </div>
            <p className="text-[10px] text-ink/60">
              Puedes marcar varias. El producto aparecerá en la página de cada subcategoría marcada.
            </p>
          </div>

          {/* Numeric */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="space-y-1">
              <label className={labelCls}>Precio</label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={form.price}
                onChange={(e) => set('price', e.target.value)}
                className={field}
              />
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Moneda</label>
              <input value={form.currency} onChange={(e) => set('currency', e.target.value)} className={field} />
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Valoración</label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="5"
                value={form.rating}
                onChange={(e) => set('rating', e.target.value)}
                className={field}
              />
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Vendidos</label>
              <input
                type="number"
                min="0"
                value={form.reviews}
                onChange={(e) => set('reviews', e.target.value)}
                className={field}
              />
            </div>
          </div>

          {/* Image manager */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className={labelCls}>Imágenes (la primera es la principal)</label>
              <button onClick={addImage} className="text-xs font-bold text-accent hover:text-accent">
                + Añadir imagen
              </button>
            </div>
            <div className="space-y-2">
              {form.images.map((row, i) => (
                <div key={i} className="flex items-start gap-2 p-2 rounded-xl border border-ink/10 bg-paper">
                  <div className="relative w-14 h-14 flex-shrink-0 rounded-lg overflow-hidden bg-white border border-ink/10">
                    <ProductImage src={row.url} alt="" className="absolute inset-0 w-full h-full object-cover" />
                    {i === 0 && (
                      <span className="absolute bottom-0 inset-x-0 bg-ink text-ink text-[8px] font-bold text-center py-0.5">
                        PRINCIPAL
                      </span>
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <input
                      value={row.url}
                      onChange={(e) => setImage(i, { url: e.target.value })}
                      placeholder="URL de la imagen (https://…)"
                      className={`${field} py-1.5 text-xs`}
                    />
                    <input
                      value={row.alt}
                      onChange={(e) => setImage(i, { alt: e.target.value })}
                      placeholder="Texto ALT (describe la imagen para SEO/accesibilidad)"
                      className={`${field} py-1.5 text-xs`}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <button
                      onClick={() => moveImage(i, -1)}
                      disabled={i === 0}
                      className="w-6 h-6 rounded bg-white border border-ink/10 text-ink/60 hover:text-ink disabled:opacity-30 text-xs"
                    >
                      ↑
                    </button>
                    <button
                      onClick={() => moveImage(i, 1)}
                      disabled={i === form.images.length - 1}
                      className="w-6 h-6 rounded bg-white border border-ink/10 text-ink/60 hover:text-ink disabled:opacity-30 text-xs"
                    >
                      ↓
                    </button>
                    <button
                      onClick={() => removeImage(i)}
                      className="w-6 h-6 rounded bg-white border border-red-200 text-red-500 hover:bg-red-50 flex items-center justify-center"
                    >
                      <Icon name="close" className="w-3 h-3" strokeWidth={2.2} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Vídeo del producto (URL mp4, opcional)</label>
              <input
                value={form.videoUrl}
                onChange={(e) => set('videoUrl', e.target.value)}
                placeholder="https://…mp4"
                className={field}
              />
            </div>
          </div>

          {/* Description with toolbar */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className={labelCls}>Descripción (admite enlaces y formato)</label>
              <button
                onClick={() => setShowPreview((v) => !v)}
                className="text-xs font-bold text-accent hover:text-accent"
              >
                {showPreview ? 'Editar' : 'Vista previa'}
              </button>
            </div>
            {showPreview ? (
              <div
                className="min-h-[8rem] p-3 rounded-lg border border-ink/10 bg-paper text-sm text-ink/60 [&_a]:text-accent [&_a]:underline [&_strong]:text-ink [&_ul]:list-disc [&_ul]:pl-5"
                dangerouslySetInnerHTML={{
                  __html:
                    renderDescription(form.description) || '<span class="text-ink/60">Nada que previsualizar…</span>',
                }}
              />
            ) : (
              <>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    onClick={() => surround('**', '**', 'negrita')}
                    className="px-2.5 py-1 text-xs font-bold rounded border border-ink/10 bg-white hover:bg-paper text-ink/80"
                  >
                    B
                  </button>
                  <button
                    onClick={() => surround('_', '_', 'cursiva')}
                    className="px-2.5 py-1 text-xs italic rounded border border-ink/10 bg-white hover:bg-paper text-ink/80"
                  >
                    i
                  </button>
                  <button
                    onClick={() => surround('[', '](https://)', 'texto del enlace')}
                    className="px-2.5 py-1 text-xs rounded border border-ink/10 bg-white hover:bg-paper text-ink/80 inline-flex items-center gap-1"
                  >
                    <Icon name="link" className="w-3 h-3" strokeWidth={2} />
                    Enlace
                  </button>
                  <button
                    onClick={bulletLines}
                    className="px-2.5 py-1 text-xs rounded border border-ink/10 bg-white hover:bg-paper text-ink/80"
                  >
                    • Lista
                  </button>
                </div>
                <textarea
                  ref={descRef}
                  value={form.description}
                  onChange={(e) => set('description', e.target.value)}
                  rows={6}
                  placeholder={
                    'Describe el producto…\n\nUsa **negrita**, _cursiva_, listas con "- " y enlaces [texto](https://…).'
                  }
                  className={`${field} resize-y font-mono text-xs leading-relaxed`}
                />
              </>
            )}
            <p className="text-[10px] text-ink/60">
              Formato: <code>**negrita**</code>, <code>_cursiva_</code>, <code>[texto](https://enlace)</code>, listas
              con <code>- </code>
            </p>
          </div>

          {/* SEO */}
          <div className="space-y-3 p-4 rounded-xl border border-ink/10 bg-paper">
            <p className="text-xs font-bold uppercase tracking-widest text-ink/60">SEO</p>
            <div className="space-y-1">
              <label className={labelCls}>Título SEO (meta title, ~60 car.)</label>
              <input
                value={form.seoTitle}
                onChange={(e) => set('seoTitle', e.target.value)}
                maxLength={70}
                placeholder="Si lo dejas vacío se usa el título del producto"
                className={field}
              />
              <p className="text-[10px] text-ink/60 text-right">{form.seoTitle.length}/60</p>
            </div>
            <div className="space-y-1">
              <label className={labelCls}>Meta descripción (~155 car.)</label>
              <textarea
                value={form.seoDescription}
                onChange={(e) => set('seoDescription', e.target.value)}
                rows={2}
                maxLength={165}
                className={`${field} resize-y`}
              />
              <p className="text-[10px] text-ink/60 text-right">{form.seoDescription.length}/160</p>
            </div>
          </div>

          {/* Affiliate */}
          <div className="space-y-1">
            <label className={labelCls}>Enlace de afiliado (AliExpress)</label>
            <input
              value={form.affiliateUrl}
              onChange={(e) => set('affiliateUrl', e.target.value)}
              placeholder="https://www.aliexpress.com/…"
              className={field}
            />
          </div>

          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 border-t border-ink/10 sticky bottom-0 bg-white rounded-b-2xl">
          <button
            onClick={onClose}
            className="text-sm font-semibold text-ink/60 hover:text-ink px-4 py-2.5 rounded-lg transition-colors"
          >
            Cancelar
          </button>
          <button
            onClick={save}
            disabled={saving}
            className="bg-ink hover:bg-accent text-ink font-bold text-sm px-6 py-2.5 rounded-lg shadow-sm active:scale-[0.98] transition-all disabled:opacity-40"
          >
            {saving ? 'Guardando…' : initial ? 'Guardar cambios' : 'Crear producto'}
          </button>
        </div>
      </div>
    </div>
  )
}
