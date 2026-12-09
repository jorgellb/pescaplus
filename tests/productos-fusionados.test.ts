import { describe, it, expect } from 'vitest'
import fusion from '@/lib/productos-fusionados.json'
import retiro from '@/lib/productos-retirados.json'
import { SUBCATEGORIES } from '@/lib/fishing'
import nextConfig from '../next.config'

/*
 * Productos duplicados fusionados (2026-11-11): la copia se borra de la base
 * de datos con scripts/fusionar-duplicados.mjs y su URL lleva a la original.
 */

const pares = Object.entries(fusion.fusionados)

describe('productos fusionados', () => {
  it('cada copia lleva a una original distinta de sí misma, sin cadenas', () => {
    expect(pares.length).toBeGreaterThan(0)
    const copias = new Set(pares.map(([de]) => de))
    for (const [de, a] of pares) {
      expect(de).not.toBe(a)
      // Si la original fuera a su vez una copia, habría dos saltos y la
      // segunda ficha ya no existiría.
      expect(copias.has(a)).toBe(false)
      expect(de).toMatch(/^[a-z0-9-]+$/)
      expect(a).toMatch(/^[a-z0-9-]+$/)
    }
  })

  it('la ficha de la copia redirige para siempre y la salida a la tienda, de forma temporal', async () => {
    const redirecciones = (await nextConfig.redirects?.()) ?? []
    const retirados: Record<string, string> = retiro.retirados
    for (const [de, a] of pares) {
      // Si la original se ha retirado, la copia va directa a donde va ella: sin dos saltos.
      const ficha = retirados[a] ?? `/products/${a}`
      const salida = retirados[a] ?? `/go/${a}`
      expect(redirecciones).toContainEqual({ source: `/products/${de}`, destination: ficha, permanent: true })
      expect(redirecciones).toContainEqual({ source: `/go/${de}`, destination: salida, permanent: false })
    }
  })
})

/*
 * Productos retirados (2026-12-09): el artículo ya no existe en la tienda de
 * origen. scripts/productos-muertos.mjs los apunta en lib/productos-retirados.json.
 */
describe('productos retirados', () => {
  const retirados = Object.entries(retiro.retirados as Record<string, string>)

  it('cada uno lleva a una página de categoría o de tipo que existe', () => {
    expect(retirados.length).toBeGreaterThan(0)
    for (const [id, a] of retirados) {
      expect(id).toMatch(/^[a-z0-9-]+$/)
      const [, cat, sub] = a.match(/^\/categories\/([a-z]+)(?:\/([a-z]+))?$/) ?? []
      expect(cat, a).toBeDefined()
      expect(Object.keys(SUBCATEGORIES)).toContain(cat)
      if (sub) expect(SUBCATEGORIES[cat as keyof typeof SUBCATEGORIES].map((s) => s.id)).toContain(sub)
    }
  })

  it('su ficha redirige para siempre y la salida a la tienda, de forma temporal', async () => {
    const redirecciones = (await nextConfig.redirects?.()) ?? []
    for (const [id, a] of retirados) {
      expect(redirecciones).toContainEqual({ source: `/products/${id}`, destination: a, permanent: true })
      expect(redirecciones).toContainEqual({ source: `/go/${id}`, destination: a, permanent: false })
    }
  })

  it('ninguna redirección lleva a una ficha retirada', async () => {
    const redirecciones = (await nextConfig.redirects?.()) ?? []
    const ids = new Set(retirados.map(([id]) => id))
    for (const r of redirecciones) {
      const destino = r.destination.match(/^\/(?:products|go)\/(.+)$/)?.[1]
      if (destino) expect(ids.has(destino), `${r.source} → ${r.destination}`).toBe(false)
    }
  })
})
