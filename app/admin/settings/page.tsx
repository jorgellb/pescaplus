'use client'

import { useState, useEffect, useCallback } from 'react'
import { FISHING_TYPES } from '@/lib/fishing'
import Icon from '@/components/icons/Icon'
import { useConfirm } from '@/components/admin/AdminFeedback'

interface Integrations {
  database: { configured: boolean; backend: 'database' | 'memory' }
  aliexpress: { configured: boolean }
  ai: { configured: boolean; groq: boolean; nvidia: boolean; openrouter: boolean }
  adminPassword: { usingDefault: boolean }
}

interface Settings {
  storeName: string
  defaultCurrency: string
  defaultType: string
  aiAssistantEnabled: boolean
  productsPerPage: number
}

const field =
  'w-full px-3 py-2.5 bg-paper border border-ink/10 rounded-lg text-ink placeholder-ink/60 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 text-sm transition-all'
const labelCls = 'text-[11px] font-bold uppercase tracking-widest text-ink/60'

export default function AdminSettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [integrations, setIntegrations] = useState<Integrations | null>(null)
  const [saving, setSaving] = useState(false)
  const [note, setNote] = useState('')
  const [origin, setOrigin] = useState('')
  const confirm = useConfirm()

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    setOrigin(window.location.origin)
  }, [])

  const copyUrl = (url: string) => {
    navigator.clipboard?.writeText(url).then(() => setNote('✅ URL copiada al portapapeles.'))
  }

  const load = useCallback(async () => {
    const res = await fetch('/api/admin/settings')
    const data = await res.json()
    if (data.success) {
      setSettings(data.settings)
      setIntegrations(data.integrations)
    }
  }, [])

  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect
    load()
  }, [load])

  const saveSettings = async () => {
    if (!settings) return
    setSaving(true)
    setNote('')
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      })
      const data = await res.json()
      if (data.success) {
        setSettings(data.settings)
        setNote('✅ Ajustes guardados.')
      } else {
        setNote('❌ No se pudieron guardar los ajustes.')
      }
    } finally {
      setSaving(false)
    }
  }

  const refreshPrices = async () => {
    setNote('♻️ Consultando AliExpress…')
    const res = await fetch('/api/admin/refresh', { method: 'POST' })
    const data = await res.json()
    if (data.success && data.configured) {
      setNote(
        `✅ Precios/enlaces revisados: ${data.updated} actualizados, ${data.unavailable} marcados sin stock (de ${data.checked}).` +
          (data.shortened ? ` ${data.shortened} enlaces pasados a enlace corto; los pegados a mano no se tocan.` : ''),
      )
    } else if (data.success && !data.configured) {
      setNote('⚠️ AliExpress no está configurado (define ALIEXPRESS_APP_KEY/SECRET).')
    } else {
      setNote('❌ Error al refrescar precios.')
    }
  }

  const resetCatalog = async () => {
    const ok = await confirm({
      title: 'Restablecer catálogo',
      message: '¿Restablecer el catálogo a los productos originales? Se perderán los cambios.',
      tone: 'danger',
    })
    if (!ok) return
    const res = await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset' }),
    })
    const data = await res.json()
    setNote(data.success ? `♻️ Catálogo restablecido (${data.count} productos).` : '❌ Error al restablecer.')
  }

  const exportCatalog = async () => {
    const res = await fetch('/api/admin/catalog', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'export' }),
    })
    const data = await res.json()
    if (!data.success) return
    const blob = new Blob([JSON.stringify(data.products, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'pescaplus-catalogo.json'
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!settings || !integrations) {
    return <div className="py-24 text-center text-ink/60 text-sm">Cargando configuración…</div>
  }

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) =>
    setSettings((s) => (s ? { ...s, [key]: value } : s))

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h1 className="text-2xl font-extrabold text-ink tracking-tight">Configuración</h1>
        <p className="text-sm text-ink/60 mt-1">Integraciones, valores por defecto y mantenimiento del catálogo.</p>
      </div>

      {/* Integrations */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-widest text-ink/60">Estado de integraciones</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <IntegrationRow
            title="Base de datos"
            ok={integrations.database.configured}
            detail={
              integrations.database.backend === 'database'
                ? 'Prisma / Neon conectada'
                : 'En memoria (define DATABASE_URL para persistir)'
            }
          />
          <IntegrationRow
            title="AliExpress"
            ok={integrations.aliexpress.configured}
            detail={integrations.aliexpress.configured ? 'API firmada activa' : 'Catálogo local (opcional)'}
          />
          <IntegrationRow
            title="Asistente IA"
            ok={integrations.ai.configured}
            detail={
              integrations.ai.configured
                ? `Activa · ${[
                    integrations.ai.groq && 'Groq',
                    integrations.ai.nvidia && 'NVIDIA',
                    integrations.ai.openrouter && 'OpenRouter',
                  ]
                    .filter(Boolean)
                    .join(' + ')}`
                : 'Fallback experto offline'
            }
          />
          {/*
            Cada proveedor tiene su propio cupo diario y el pulido de todo el
            catálogo agota cualquiera por separado, así que conviene ver de un
            vistazo si falta alguno en producción.
          */}
          {integrations.ai.configured &&
            !(integrations.ai.groq && integrations.ai.nvidia && integrations.ai.openrouter) && (
              <p className="text-[12.5px] text-ink/70 px-1 -mt-1">
                Falta{' '}
                {[
                  !integrations.ai.groq && 'GROQ_API_KEY',
                  !integrations.ai.nvidia && 'NVIDIA_API_KEY',
                  !integrations.ai.openrouter && 'OPENROUTER_API_KEY',
                ]
                  .filter(Boolean)
                  .join(', ')}
                . Con los tres, el pulido SEO puede recorrer el catálogo completo sin agotar el cupo de ninguno.
              </p>
            )}
          <IntegrationRow
            title="Contraseña de admin"
            ok={!integrations.adminPassword.usingDefault}
            detail={
              integrations.adminPassword.usingDefault ? (
                <>
                  Usando la contraseña por defecto{' '}
                  <Icon name="warning" className="w-3 h-3 inline -mt-0.5" strokeWidth={2.2} />
                </>
              ) : (
                'ADMIN_PASSWORD configurada'
              )
            }
          />
        </div>
      </section>

      {/* Editable settings */}
      <section className="space-y-4 p-5 rounded-2xl border border-ink/10 bg-white">
        <h2 className="text-xs font-bold uppercase tracking-widest text-ink/60">Valores por defecto</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <label className={labelCls}>Nombre de la tienda</label>
            <input value={settings.storeName} onChange={(e) => set('storeName', e.target.value)} className={field} />
          </div>
          <div className="space-y-1">
            <label className={labelCls}>Moneda por defecto</label>
            <input
              value={settings.defaultCurrency}
              onChange={(e) => set('defaultCurrency', e.target.value)}
              className={field}
            />
          </div>
          <div className="space-y-1">
            <label className={labelCls}>Modalidad por defecto</label>
            <select value={settings.defaultType} onChange={(e) => set('defaultType', e.target.value)} className={field}>
              {FISHING_TYPES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.icon} {t.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label className={labelCls}>Productos por página</label>
            <input
              type="number"
              min={4}
              max={48}
              value={settings.productsPerPage}
              onChange={(e) => set('productsPerPage', parseInt(e.target.value, 10) || 12)}
              className={field}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={settings.aiAssistantEnabled}
            onChange={(e) => set('aiAssistantEnabled', e.target.checked)}
            className="accent-accent"
          />
          <span className="text-sm text-ink/80">Habilitar asistente IA en la tienda</span>
        </label>

        <div className="flex items-center gap-3 pt-2">
          <button
            onClick={saveSettings}
            disabled={saving}
            className="bg-ink text-paper hover:bg-accent font-extrabold text-sm px-5 py-2.5 rounded-xl shadow-md  active:scale-[0.98] transition-all disabled:opacity-40"
          >
            {saving ? 'Guardando…' : 'Guardar ajustes'}
          </button>
          {note && <span className="text-xs text-ink/60">{note}</span>}
        </div>
      </section>

      {/* Catalog maintenance */}
      <section className="space-y-4 p-5 rounded-2xl border border-ink/10 bg-white">
        <h2 className="text-xs font-bold uppercase tracking-widest text-ink/60">Mantenimiento del catálogo</h2>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={refreshPrices}
            className="text-sm font-semibold text-emerald-300 bg-ink/5 hover:bg-ink/10 border border-emerald-500/20 px-4 py-2.5 rounded-xl transition-all"
          >
            <Icon name="refresh" className="w-4 h-4 inline -mt-0.5 mr-1" strokeWidth={2} />
            Refrescar precios y enlaces (AliExpress)
          </button>
          <button
            onClick={exportCatalog}
            className="text-sm font-semibold text-ink bg-ink/5 hover:bg-ink/10 border border-ink/10 px-4 py-2.5 rounded-xl transition-all"
          >
            <Icon name="download" className="w-4 h-4 inline -mt-0.5 mr-1" strokeWidth={2} />
            Exportar catálogo (JSON)
          </button>
          <button
            onClick={resetCatalog}
            className="text-sm font-semibold text-amber-300 bg-amber-500/5 hover:bg-amber-500/10 border border-amber-500/20 px-4 py-2.5 rounded-xl transition-all"
          >
            <Icon name="refresh" className="w-4 h-4 inline -mt-0.5 mr-1" strokeWidth={2} />
            Restablecer al catálogo original
          </button>
        </div>
      </section>

      {/* Product feeds */}
      <section className="space-y-4 p-5 rounded-2xl border border-ink/10 bg-white">
        <h2 className="text-xs font-bold uppercase tracking-widest text-ink/60">Feeds de producto (shopping)</h2>
        <p className="text-sm text-ink/60">
          Importa estos feeds en las plataformas para vender tu catálogo. Se generan al vuelo desde tu catálogo actual
          (pega la URL en la plataforma y se actualizará sola).
        </p>
        <FeedRow label="Google Merchant Center (XML)" path="/api/feeds/google" origin={origin} onCopy={copyUrl} />
        <FeedRow
          label="Meta · Instagram y Facebook (CSV)"
          path="/api/feeds/meta"
          origin={origin}
          onCopy={copyUrl}
          download
        />
      </section>
    </div>
  )
}

function FeedRow({
  label,
  path,
  origin,
  onCopy,
  download,
}: {
  label: string
  path: string
  origin: string
  onCopy: (url: string) => void
  download?: boolean
}) {
  const url = `${origin}${path}`
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between p-3 border border-ink/10 rounded-xl bg-paper">
      <div className="min-w-0">
        <p className="text-sm font-bold text-ink">{label}</p>
        <p className="font-mono text-[11px] text-ink/60 truncate">{url || path}</p>
      </div>
      <div className="flex gap-2 flex-shrink-0">
        <a
          href={path}
          target="_blank"
          rel="noopener noreferrer"
          {...(download ? { download: '' } : {})}
          className="text-xs font-bold text-paper bg-ink hover:bg-accent px-3 py-2 rounded-lg transition-colors"
        >
          {download ? (
            <>
              <Icon name="download" className="w-3.5 h-3.5 inline -mt-0.5 mr-1" strokeWidth={2} />
              Descargar
            </>
          ) : (
            '↗ Abrir'
          )}
        </a>
        <button
          onClick={() => onCopy(url)}
          className="text-xs font-bold text-ink bg-ink/5 border border-ink/10 hover:bg-ink/10 px-3 py-2 rounded-lg transition-colors"
        >
          Copiar URL
        </button>
      </div>
    </div>
  )
}

function IntegrationRow({ title, ok, detail }: { title: string; ok: boolean; detail: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 p-3.5 rounded-xl border border-ink/10 bg-paper">
      <span className={`mt-0.5 w-2.5 h-2.5 rounded-full flex-shrink-0 ${ok ? 'bg-emerald-500' : 'bg-ink/30'}`} />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-ink">{title}</p>
        <p className="text-xs text-ink/60">{detail}</p>
      </div>
    </div>
  )
}
