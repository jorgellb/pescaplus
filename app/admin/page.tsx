'use client'

import { useState, useEffect, useMemo, useCallback } from 'react'
import type { Product } from '@/types'
import { fishingLabel } from '@/lib/fishing'
import ProductImage from '@/components/ProductImage'
import ProductEditor from '@/components/admin/ProductEditor'
import Icon, { type IconName } from '@/components/icons/Icon'
import { useConfirm, useToast } from '@/components/admin/AdminFeedback'

export default function AdminProductsPage() {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<Product | null>(null)
  const [creating, setCreating] = useState(false)
  const [backend, setBackend] = useState<string>('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<{
    done: number
    total: number
    ok: number
    fail: number
    esperando?: boolean
  } | null>(null)
  const [optFilter, setOptFilter] = useState<'all' | 'yes' | 'no'>('all')
  const [catFilter, setCatFilter] = useState('')
  const [subFilter, setSubFilter] = useState('')
  const [tax, setTax] = useState<{ id: string; name: string; subcategories: { id: string; name: string }[] }[]>([])
  const confirm = useConfirm()
  const toast = useToast()

  const load = useCallback(async () => {
    setLoading(true)
    try {
      fetch('/api/admin/taxonomy')
        .then((r) => r.json())
        .then((d) => {
          if (d.success) setTax(d.taxonomy)
        })
        .catch(() => {})
      const [prodRes, cfgRes] = await Promise.all([fetch('/api/products'), fetch('/api/admin/settings')])
      const prodData = await prodRes.json()
      if (prodData.success) setProducts(prodData.products)
      const cfgData = await cfgRes.json().catch(() => null)
      if (cfgData?.success) setBackend(cfgData.integrations.database.backend)
    } catch (error) {
      console.error('Error loading admin products:', error)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    load()
  }, [load])

  const remove = async (product: Product) => {
    const ok = await confirm({
      title: 'Eliminar producto',
      message: `¿Eliminar "${product.title}"? Esta acción no se puede deshacer.`,
      tone: 'danger',
    })
    if (!ok) return
    const res = await fetch(`/api/products/${product.id}`, { method: 'DELETE' })
    if (res.ok) {
      setProducts((prev) => prev.filter((p) => p.id !== product.id))
      toast('Producto eliminado.')
    } else {
      toast('No se pudo eliminar el producto.', 'error')
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return products.filter((p) => {
      if (q && !p.title.toLowerCase().includes(q)) return false
      if (optFilter === 'yes' && !p.aiOptimized) return false
      if (optFilter === 'no' && p.aiOptimized) return false
      if (catFilter && !p.categories.includes(catFilter)) return false
      if (subFilter && !p.subcategories.includes(subFilter)) return false
      return true
    })
  }, [products, query, optFilter, catFilter, subFilter])

  /** Subcategorías de la categoría elegida. Sin categoría, no hay lista que ofrecer. */
  const subsDisponibles = useMemo(() => tax.find((c) => c.id === catFilter)?.subcategories ?? [], [tax, catFilter])

  const toggleSel = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const allFilteredSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id))
  const toggleAll = () =>
    setSelected((prev) => {
      if (allFilteredSelected) {
        const next = new Set(prev)
        filtered.forEach((p) => next.delete(p.id))
        return next
      }
      return new Set([...prev, ...filtered.map((p) => p.id)])
    })

  /** Polish SEO for every selected product, sequentially, then reload. */
  const bulkPolish = async () => {
    const targets = products.filter((p) => selected.has(p.id))
    if (targets.length === 0) return
    const proceed = await confirm(
      `¿Optimizar SEO de ${targets.length} producto(s)? Se reescribirán título, descripción, metadatos y alt de imágenes con IA. Puede tardar un poco.`,
    )
    if (!proceed) return

    setBulk({ done: 0, total: targets.length, ok: 0, fail: 0 })
    let ok = 0
    let fail = 0
    for (let i = 0; i < targets.length; i++) {
      const p = targets[i]
      try {
        const res = await fetch('/api/admin/rewrite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            kind: 'product-seo',
            title: p.title,
            description: p.description,
            seoTitle: p.seoTitle ?? '',
            seoDescription: p.seoDescription ?? '',
            typeFishing: p.typeFishing,
            imageCount: p.images?.length ?? 0,
          }),
        })
        const data = await res.json()
        /*
         * Un 503 es "la IA está saturada ahora mismo", no "esta ficha no se
         * puede pulir". Contarlo como fallo hacía creer que el pulido estaba
         * roto cuando solo había que ir más despacio.
         */
        if (res.status === 503) {
          setBulk({ done: i, total: targets.length, ok, fail, esperando: true })
          await new Promise((r) => setTimeout(r, 30000))
          i-- // se reintenta esta misma ficha
          continue
        }
        if (data.success && data.draft?.generatedBy === 'ai') {
          const d = data.draft
          const imageAlts = (p.images ?? []).map((_, idx) => d.imageAlts?.[idx] || p.imageAlts?.[idx] || '')
          const patch = await fetch(`/api/products/${p.id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              title: d.title,
              seoTitle: d.seoTitle,
              description: d.description,
              seoDescription: d.seoDescription,
              imageAlts,
              aiOptimized: true,
            }),
          })
          if (patch.ok) ok++
          else fail++
        } else {
          fail++
        }
      } catch {
        fail++
      }
      setBulk({ done: i + 1, total: targets.length, ok, fail })

      /*
       * Pausa entre fichas. El tope de Groq son 12.000 tokens POR MINUTO y cada
       * pulido gasta unos 2.500, así que sin frenar salta el 429 al tercero.
       * Con ~14 s de separación caben 4 por minuto y el proceso entero termina
       * sin tocar el límite: tarda más, pero acaba en vez de fallar.
       */
      if (i < targets.length - 1) await new Promise((r) => setTimeout(r, 14000))
    }
    await load()
    setSelected(new Set())
    toast(`SEO optimizado: ${ok} ok${fail ? `, ${fail} fallo(s)` : ''}.`, fail > 0 && ok === 0 ? 'error' : 'success')
    // Leave the summary visible briefly, then clear.
    setTimeout(() => setBulk(null), 6000)
  }

  const stats = useMemo(() => {
    const total = products.length
    const categories = new Set(products.map((p) => p.typeFishing)).size
    const avgPrice = total ? products.reduce((sum, p) => sum + p.price, 0) / total : 0
    const optimized = products.filter((p) => p.aiOptimized).length
    return { total, categories, avgPrice, optimized }
  }, [products])

  const closeEditor = () => {
    setEditing(null)
    setCreating(false)
  }
  const onSaved = () => {
    closeEditor()
    load()
  }

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-ink tracking-tight">Productos</h1>
          <p className="text-sm text-ink/60 mt-1">Crea, edita y elimina productos manualmente o con ayuda de la IA.</p>
        </div>
        <button
          onClick={() => setCreating(true)}
          className="inline-flex items-center gap-2 bg-ink text-paper hover:bg-accent font-extrabold text-sm px-5 py-2.5 rounded-xl shadow-md  active:scale-[0.98] transition-all"
        >
          <Icon name="plus" className="w-4 h-4" strokeWidth={2.2} /> Nuevo producto
        </button>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Productos" value={String(stats.total)} icon="package" />
        <StatCard label="Modalidades" value={String(stats.categories)} icon="target" />
        <StatCard label="SEO optimizado" value={`${stats.optimized}/${stats.total}`} icon="sparkles" />
        <StatCard label="Precio medio" value={`${stats.avgPrice.toFixed(2)} €`} icon="euro" />
      </div>

      {backend && (
        <p className="text-xs text-ink/60">
          Almacenamiento activo:{' '}
          <span className={backend === 'database' ? 'text-emerald-400 font-semibold' : 'text-amber-400 font-semibold'}>
            {backend === 'database' ? 'Base de datos (persistente)' : 'En memoria (demo, se reinicia con el servidor)'}
          </span>
        </p>
      )}

      {/* Search + optimization filter */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filtrar por título…"
          className="w-full sm:max-w-xs px-4 py-2.5 bg-paper border border-ink/10 rounded-xl text-ink placeholder-ink/60 focus:outline-none focus:border-accent text-sm transition-all"
        />
        {/* Al cambiar de categoría se limpia la subcategoría: si no, queda
              filtrando por una que no existe ahí y el listado sale vacío sin
              que se entienda por qué. */}
        <select
          value={catFilter}
          onChange={(e) => {
            setCatFilter(e.target.value)
            setSubFilter('')
          }}
          className="px-3 py-2.5 bg-paper border border-ink/10 rounded-xl text-ink text-sm focus:outline-none focus:border-accent"
        >
          <option value="">Todas las categorías</option>
          {tax.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select
          value={subFilter}
          onChange={(e) => setSubFilter(e.target.value)}
          disabled={!catFilter || subsDisponibles.length === 0}
          className="px-3 py-2.5 bg-paper border border-ink/10 rounded-xl text-ink text-sm focus:outline-none focus:border-accent disabled:opacity-50"
        >
          <option value="">{catFilter ? 'Todas las subcategorías' : 'Elige categoría'}</option>
          {subsDisponibles.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
        <div className="inline-flex rounded-xl border border-ink/10 overflow-hidden text-xs font-bold">
          {(
            [
              ['all', 'Todos'],
              ['yes', 'Optimizados'],
              ['no', 'Sin optimizar'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              onClick={() => setOptFilter(key)}
              className={`px-3 py-2 transition-colors ${optFilter === key ? 'bg-ink text-paper' : 'bg-paper text-ink/70 hover:bg-ink/5'}`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          onClick={() => setSelected(new Set(products.filter((p) => !p.aiOptimized).map((p) => p.id)))}
          className="text-xs font-semibold text-accent hover:underline whitespace-nowrap"
        >
          Seleccionar sin optimizar ({stats.total - stats.optimized})
        </button>
      </div>

      {/* Bulk action bar */}
      {(selected.size > 0 || bulk) && (
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/5 px-4 py-3">
          <div className="flex items-center gap-3 text-sm">
            <span className="font-bold text-ink">
              {selected.size} seleccionado{selected.size === 1 ? '' : 's'}
            </span>
            {bulk && (
              <span className="font-mono text-xs text-ink/60">
                Pulido {bulk.done}/{bulk.total} · {bulk.ok} ok{bulk.fail ? ` · ${bulk.fail} fallo(s)` : ''}
                {bulk.esperando ? ' · esperando a la IA…' : ''}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {!bulk && (
              <button
                onClick={() => setSelected(new Set())}
                className="text-xs font-semibold text-ink/70 hover:text-ink px-3 py-2 rounded-lg border border-ink/10"
              >
                Quitar selección
              </button>
            )}
            <button
              onClick={bulkPolish}
              disabled={!!bulk || selected.size === 0}
              className="inline-flex items-center gap-2 bg-ink text-paper hover:bg-accent font-extrabold text-sm px-4 py-2 rounded-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {bulk ? (
                `Optimizando… ${bulk.done}/${bulk.total}`
              ) : (
                <>
                  <Icon name="sparkles" className="w-4 h-4" strokeWidth={1.8} />
                  Pulir SEO ({selected.size})
                </>
              )}
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      {loading ? (
        <div className="py-24 text-center text-ink/60 text-sm">Cargando productos…</div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center text-ink/60 text-sm border border-ink/10 rounded-2xl bg-white">
          No hay productos que coincidan.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-ink/10 bg-white">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-widest text-ink/60 border-b border-ink/10">
                <th className="pl-4 pr-1 py-3 w-8">
                  <input
                    type="checkbox"
                    checked={allFilteredSelected}
                    onChange={toggleAll}
                    aria-label="Seleccionar todos"
                    className="w-4 h-4 accent-accent cursor-pointer"
                  />
                </th>
                <th className="px-4 py-3 font-bold">Producto</th>
                <th className="px-4 py-3 font-bold">Modalidad</th>
                <th className="px-4 py-3 font-bold">Precio</th>
                <th className="px-4 py-3 font-bold">Valoración</th>
                <th className="px-4 py-3 font-bold text-right">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((p) => (
                <tr
                  key={p.id}
                  className={`border-b border-ink/10 last:border-0 hover:bg-white/[0.02] ${selected.has(p.id) ? 'bg-accent/5' : ''}`}
                >
                  <td className="pl-4 pr-1 py-3">
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={() => toggleSel(p.id)}
                      aria-label={`Seleccionar ${p.title}`}
                      className="w-4 h-4 accent-accent cursor-pointer"
                    />
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <div className="relative w-11 h-11 rounded-lg overflow-hidden bg-paper border border-ink/10 flex-shrink-0">
                        <ProductImage
                          src={p.imageUrl}
                          alt={p.title}
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate max-w-[280px]">{p.title}</p>
                        <div className="flex items-center gap-2 mt-0.5">
                          {p.aiOptimized ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent bg-accent/10 border border-accent/30 px-1.5 py-0.5 rounded">
                              <Icon name="checkCircle" className="w-2.5 h-2.5" strokeWidth={2.2} />
                              Optimizado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-amber-700 bg-amber-500/10 border border-amber-500/30 px-1.5 py-0.5 rounded">
                              Sin optimizar
                            </span>
                          )}
                          <span className="text-[11px] text-ink/60">{p.inStock ? 'En stock' : 'Sin stock'}</span>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <span className="text-xs font-semibold text-accent bg-accent/10 border border-accent/40 px-2 py-0.5 rounded-full">
                      {fishingLabel(p.typeFishing)}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-bold text-accent">
                    {p.price.toFixed(2)} <span className="text-xs text-ink/60 font-medium">{p.currency}</span>
                  </td>
                  <td className="px-4 py-3 text-ink/80 inline-flex items-center gap-1">
                    <Icon name="star" className="w-3 h-3 text-amber-400" /> {p.rating.toFixed(1)}{' '}
                    <span className="text-xs text-ink/60">({p.reviews})</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        onClick={() => setEditing(p)}
                        className="text-xs font-semibold text-ink/80 hover:text-accent bg-ink/5 hover:bg-ink/10 border border-ink/10 px-3 py-1.5 rounded-lg transition-all"
                      >
                        Editar
                      </button>
                      <button
                        onClick={() => remove(p)}
                        className="text-xs font-semibold text-red-400 hover:text-red-300 bg-red-500/5 hover:bg-red-500/10 border border-red-500/20 px-3 py-1.5 rounded-lg transition-all"
                      >
                        Eliminar
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(editing || creating) && <ProductEditor initial={editing} onClose={closeEditor} onSaved={onSaved} />}
    </div>
  )
}

function StatCard({ label, value, icon }: { label: string; value: string; icon: IconName }) {
  return (
    <div className="rounded-2xl border border-ink/10 bg-white p-4 flex items-center gap-3">
      <span className="p-2.5 bg-paper rounded-xl border border-ink/10 text-accent">
        <Icon name={icon} className="w-5 h-5" strokeWidth={1.7} />
      </span>
      <div>
        <p className="text-xl font-extrabold text-ink leading-none">{value}</p>
        <p className="text-[11px] uppercase tracking-widest text-ink/60 mt-1">{label}</p>
      </div>
    </div>
  )
}
