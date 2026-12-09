import { unstable_cache, revalidateTag } from 'next/cache'
import type { Product } from '@/types'
import { CATALOG, slugify, filterProducts, type ProductFilter } from '@/lib/catalog'
import { decodeEntities } from '@/lib/text'
import { conSubcategoria } from '@/lib/subcategoria-auto'
import { corregirTexto, limpiarDescripcion } from '@/lib/limpieza-producto'
import retiro from '@/lib/productos-retirados.json'

/**
 * Cache tag for the whole product catalog. Reads are served from one cached
 * snapshot (see `allProducts`), so the public site stops hitting Neon on every
 * request — the fix for the data-transfer quota exhaustion. Any successful
 * write invalidates this tag so the next read refreshes.
 */
const PRODUCTS_TAG = 'products'
const PRODUCTS_CACHE_TTL_S = 3600

/**
 * Mutable product repository used by both the public site and the admin backend.
 *
 * Backends:
 *  - **Database** (Prisma/Neon) when `DATABASE_URL` is configured — real, shared
 *    persistence for production. Seeded from the catalog on first use.
 *  - **In-memory** otherwise — the app is fully usable (browse + admin CRUD) with
 *    zero configuration. Changes live for the lifetime of the server process, so
 *    it's ideal for local development and demos.
 *
 * OJO con el respaldo en memoria: contiene el catálogo SEMILLA, que es un
 * conjunto de datos DISTINTO Y MÁS PEQUEÑO que la base de datos real. Sirve para
 * arrancar en local sin configurar nada, pero en producción usarlo significa
 * enseñar un catálogo incorrecto como si fuera el bueno. Por eso solo se usa
 * cuando NO hay `DATABASE_URL` (y avisando por consola en producción): si la hay
 * y la lectura falla, el error se propaga en vez de sustituir los datos.
 */

export type ProductInput = {
  title: string
  description: string
  imageUrl?: string
  images?: string[]
  imageAlts?: string[]
  videoUrl?: string
  price: number
  currency?: string
  affiliateUrl: string
  category?: string
  typeFishing: string
  categories?: string[]
  subcategory?: string
  subcategories?: string[]
  rating?: number
  reviews?: number
  inStock?: boolean
  seoTitle?: string
  seoDescription?: string
  aiOptimized?: boolean
  sku?: string
}

export function isDatabaseConfigured(): boolean {
  const url = process.env.DATABASE_URL
  return Boolean(
    url &&
      /^postgres(ql)?:\/\//.test(url) &&
      !url.includes('user:password@host') &&
      !url.includes('dbname'),
  )
}

// ---------------------------------------------------------------------------
// In-memory backend (default)
// ---------------------------------------------------------------------------

const globalForStore = globalThis as unknown as {
  __pescaplusProducts?: Map<string, Product>
}

function memoryStore(): Map<string, Product> {
  if (!globalForStore.__pescaplusProducts) {
    globalForStore.__pescaplusProducts = new Map(CATALOG.map((p) => [p.id, { ...p }]))
  }
  return globalForStore.__pescaplusProducts
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function uniqueId(base: string, exists: (id: string) => boolean): string {
  let id = base
  let n = 2
  while (exists(id)) {
    id = `${base}-${n++}`
  }
  return id
}

function applyInput(input: ProductInput, id: string): Product {
  // Build (image, alt) pairs, keep the primary first, drop empties and duplicates
  // while keeping alt text aligned with its image.
  const rawImages = [...(input.images ?? [])]
  const primary = input.imageUrl?.trim()
  if (primary && !rawImages.map((s) => s.trim()).includes(primary)) rawImages.unshift(primary)

  const seen = new Set<string>()
  const gallery: string[] = []
  const alts: string[] = []
  rawImages.forEach((img, i) => {
    const url = (img ?? '').trim()
    if (!url || seen.has(url)) return
    seen.add(url)
    gallery.push(url)
    alts.push((input.imageAlts?.[i] ?? '').trim())
  })

  const description = input.description.trim()
  const title = input.title.trim()
  return {
    id,
    sku: input.sku?.trim() || id,
    title,
    description,
    imageUrl: gallery[0] ?? '',
    images: gallery,
    imageAlts: alts,
    videoUrl: input.videoUrl?.trim() || '',
    price: Number(input.price) || 0,
    currency: input.currency?.trim() || 'EUR',
    affiliateUrl: input.affiliateUrl.trim(),
    category: input.category?.trim() || 'fishing',
    typeFishing: input.typeFishing,
    // Ensure the primary category is always part of the categories set (deduped).
    categories: [...new Set([input.typeFishing, ...(input.categories ?? [])].filter(Boolean))],
    subcategory: (input.subcategories?.filter(Boolean)[0] ?? input.subcategory ?? '').trim(),
    subcategories: [...new Set((input.subcategories?.length ? input.subcategories : (input.subcategory ? [input.subcategory] : [])).filter(Boolean))],
    rating: input.rating ?? 0,
    reviews: input.reviews ?? 0,
    inStock: input.inStock ?? true,
    seoTitle: input.seoTitle?.trim() || '',
    seoDescription: input.seoDescription?.trim() || description.slice(0, 160),
    aiOptimized: input.aiOptimized ?? false,
  }
}

/**
 * Estamos generando páginas estáticas, no atendiendo a un visitante.
 *
 * La diferencia lo cambia todo: en caliente, caer al catálogo de memoria dura lo
 * que dure la incidencia y la siguiente petición ya va bien. Durante el BUILD el
 * resultado se congela en HTML y se sirve así hasta el próximo despliegue.
 */
function enBuild(): boolean {
  return process.env.NEXT_PHASE === 'phase-production-build'
}

/** Fallos de conexión que se arreglan solos si esperas un momento. */
function esTransitorio(error: unknown): boolean {
  const t = error instanceof Error ? `${error.message} ${(error as { code?: string }).code ?? ''}` : String(error)
  return /TooManyConnections|too many clients|ECONNRESET|ETIMEDOUT|Connection terminated|Timed out fetching/i.test(t)
}

const espera = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * READ helper. When no database is configured we use the in-memory store (local
 * dev / demos). When a database IS configured but the read fails, we degrade to
 * memory so the public site keeps serving the base catalog instead of 500-ing.
 *
 * Con dos salvedades que costaron un catálogo publicado a medias:
 *
 *  1. `TooManyConnections` se REINTENTA. El plan de Aiven da 20 conexiones y el
 *     build levanta un proceso por núcleo; en los picos alguno se queda fuera un
 *     instante y con esperar 300 ms ya entra. Rendirse al primer intento era
 *     tirar la lectura buena por un problema que dura milisegundos.
 *
 *  2. En BUILD, si la base de datos está configurada y aun así falla, esto LANZA
 *     en vez de degradar. Servir 84 productos de los 382 que hay es peor que un
 *     despliegue roto: el despliegue roto se ve, y el catálogo a medias no —se
 *     queda ahí, indexándose, hasta que alguien cuenta los productos a mano.
 */
async function withDb<T>(op: (prisma: any) => Promise<T>, fallback: () => T | Promise<T>): Promise<T> {
  if (!isDatabaseConfigured()) return fallback()

  const intentos = 3
  let ultimo: unknown
  for (let i = 0; i < intentos; i++) {
    try {
      const { prisma } = await import('@/lib/prisma')
      await ensureSeeded(prisma)
      return await op(prisma)
    } catch (error) {
      ultimo = error
      if (i < intentos - 1 && esTransitorio(error)) {
        await espera(300 * (i + 1))
        continue
      }
      break
    }
  }

  if (enBuild()) {
    throw new Error(
      'Lectura del catálogo fallida durante el build y con DATABASE_URL configurada. ' +
        'No se degrada al catálogo semilla porque quedaría congelado en el HTML: ' +
        'el sitio se publicaría con una fracción de los productos y sin avisar. ' +
        `Causa: ${ultimo instanceof Error ? ultimo.message : String(ultimo)}`,
    )
  }
  console.warn('Database read failed, using in-memory store instead:', ultimo)
  return fallback()
}

/**
 * WRITE helper. Critically different from `withDb`: when a database is
 * configured but the write fails (e.g. Neon quota exhausted, connection down),
 * we DO NOT silently fall back to the volatile in-memory store — that store is
 * wiped on the next cold start, so a "successful" save would be lost. Instead
 * we throw, so the admin sees a real error and nothing is lost silently.
 * The in-memory path is used only when no database is configured at all.
 */
async function withDbWrite<T>(op: (prisma: any) => Promise<T>, memory: () => T | Promise<T>): Promise<T> {
  if (!isDatabaseConfigured()) return memory()
  const { prisma } = await import('@/lib/prisma')
  await ensureSeeded(prisma)
  let result: T
  try {
    result = await op(prisma)
  } catch (error) {
    console.error('Database write failed — NOT falling back to memory to avoid silent data loss:', error)
    throw new Error('La base de datos no está disponible ahora mismo; el cambio no se ha guardado. Inténtalo de nuevo en unos minutos.')
  }
  // Expire the cached catalog immediately (not stale-while-revalidate) so the
  // admin sees their change on the very next read — read-your-own-writes.
  try {
    revalidateTag(PRODUCTS_TAG, { expire: 0 })
  } catch {
    /* called outside a request scope (e.g. a maintenance script) — the TTL
       will refresh the cache anyway. */
  }
  return result
}

let seeded = false
async function ensureSeeded(prisma: any): Promise<void> {
  if (seeded) return
  const count = await prisma.product.count()
  if (count === 0) {
    for (const p of CATALOG) {
      await prisma.product.create({ data: { ...p } })
    }
  }
  seeded = true
}

function toProduct(row: any): Product {
  // Sin tipo guardado se deduce del título (ver lib/subcategoria-auto.ts).
  // Los textos pasan por lib/limpieza-producto.ts: la marca 9KM traducida como
  // «9 km», erratas y frases de relleno se arreglan al leer, para todo lo
  // guardado y lo que llegue.
  return conSubcategoria({
    id: row.id,
    sku: row.sku,
    title: corregirTexto(decodeEntities(row.title)),
    description: limpiarDescripcion(decodeEntities(row.description)),
    imageUrl: row.imageUrl,
    images: row.images?.length ? row.images : [row.imageUrl].filter(Boolean),
    imageAlts: (row.imageAlts ?? []).map((a: string) => corregirTexto(decodeEntities(a))),
    videoUrl: row.videoUrl ?? '',
    price: row.price,
    currency: row.currency,
    affiliateUrl: row.affiliateUrl,
    category: row.category,
    typeFishing: row.typeFishing,
    categories: row.categories?.length ? row.categories : [row.typeFishing],
    subcategory: row.subcategory ?? (row.subcategories?.[0] ?? ''),
    subcategories: row.subcategories?.length ? row.subcategories : (row.subcategory ? [row.subcategory] : []),
    rating: row.rating,
    reviews: row.reviews,
    inStock: row.inStock,
    seoTitle: corregirTexto(decodeEntities(row.seoTitle ?? '')),
    seoDescription: limpiarDescripcion(decodeEntities(row.seoDescription || row.description?.slice(0, 160) || '')),
    aiOptimized: row.aiOptimized ?? false,
    // A string, not a Date: the list goes through unstable_cache, which stores JSON.
    ...(row.updatedAt ? { updatedAt: new Date(row.updatedAt).toISOString() } : {}),
  })
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * The whole catalog, fetched from the DB ONCE and cached under PRODUCTS_TAG.
 * Next's Data Cache is shared across serverless instances and survives cold
 * starts, so a healthy site issues ~one product query per hour instead of one
 * per request. A failed DB read throws (so it is never cached) and the error
 * propagates — ver el porqué en `allProducts`. Filtering happens in memory on
 * this snapshot — zero extra egress regardless of the filter.
 */
const fetchAllFromDb = unstable_cache(
  async (): Promise<Product[]> => {
    const { prisma } = await import('@/lib/prisma')
    await ensureSeeded(prisma)

    /**
     * Un reintento corto antes de rendirse. El fallo típico aquí no es "la base
     * de datos está caída" sino un `TooManyConnections` puntual de Aiven
     * (durante el build el prerender concurrente abre más conexiones que el
     * límite del plan). Es transitorio y se resuelve en milisegundos, así que
     * reintentar evita casi todos los catálogos truncados.
     */
    let ultimo: unknown
    for (let intento = 0; intento < 3; intento++) {
      try {
        return (await prisma.product.findMany({ orderBy: { title: 'asc' } })).map(toProduct)
      } catch (error) {
        ultimo = error
        if (intento < 2) await new Promise((r) => setTimeout(r, 150 * (intento + 1)))
      }
    }
    throw ultimo
  },
  ['pescaplus-all-products'],
  { tags: [PRODUCTS_TAG], revalidate: PRODUCTS_CACHE_TTL_S },
)

/** Para no repetir el aviso en cada petición, pero sí una vez por instancia. */
let avisadoSinBd = false

/**
 * Fichas retiradas: el artículo ya no existe en la tienda de origen
 * (scripts/productos-muertos.mjs). Se quitan AQUÍ y no solo de la base de
 * datos para que baste con publicar lib/productos-retirados.json: listas,
 * sitemap, rankings y enlaces internos dejan de enseñarlas a la vez que
 * next.config.ts redirige su URL, aunque el borrado de la base de datos se
 * haga después o no se haga.
 */
const RETIRADOS = new Set(Object.keys(retiro.retirados))

async function allProducts(): Promise<Product[]> {
  return (await todosLosProductos()).filter((p) => !RETIRADOS.has(p.id))
}

async function todosLosProductos(): Promise<Product[]> {
  if (!isDatabaseConfigured()) {
    /**
     * En producción esto NO es un modo de funcionamiento válido, es una
     * configuración rota: sin `DATABASE_URL` la tienda sirve el catálogo
     * SEMILLA (84 productos fijos de `lib/catalog-data.ts`) en vez del real, y
     * lo hace en silencio y de forma convincente — pasó de verdad, con la web
     * publicada mostrando 84 productos mientras la base de datos tenía 183.
     * En local sí es útil (permite arrancar sin configurar nada), así que se
     * avisa en vez de fallar, pero se avisa FUERTE.
     */
    if (process.env.NODE_ENV === 'production' && !avisadoSinBd) {
      avisadoSinBd = true
      console.error(
        '[CATÁLOGO] DATABASE_URL no está configurada en producción: se está sirviendo el catálogo semilla ' +
        `(${memoryStore().size} productos fijos), NO la base de datos. Los productos añadidos desde el admin ` +
        'no se verán y no persistirán. Define DATABASE_URL en las variables de entorno del proyecto.',
      )
    }
    return Array.from(memoryStore().values())
  }

  /**
   * OJO: aquí NO se cae al store en memoria. Parece defensivo, pero el store en
   * memoria contiene el CATÁLOGO SEMILLA (84 productos), no lo que hay en la
   * base de datos (183 y subiendo). Devolverlo tras un fallo de lectura no era
   * "degradar con elegancia": era servir un catálogo distinto y más pequeño
   * como si fuera el bueno, haciendo desaparecer 99 productos sin más rastro
   * que un console.warn — y, como las páginas son ISR, ese render truncado se
   * quedaba cacheado hasta una hora. Era la causa de "a veces no veo todos los
   * productos".
   *
   * Propagar el error es mejor: Next mantiene servida la última página buena en
   * vez de cachear una mala. Es la misma regla que ya seguían las ESCRITURAS,
   * que nunca caen a memoria cuando hay base de datos configurada.
   */
  return fetchAllFromDb()
}

export async function listProducts(filter: ProductFilter = {}): Promise<Product[]> {
  return filterProducts(await allProducts(), filter)
}

export async function getProduct(id: string): Promise<Product | undefined> {
  // Derived from the cached snapshot — product pages no longer hit the DB one
  // row at a time (another big egress saving).
  return (await allProducts()).find((p) => p.id === id)
}

export async function createProduct(input: ProductInput): Promise<Product> {
  return withDbWrite(
    async (prisma) => {
      const id = uniqueId(slugify(input.title), () => false)
      // Rely on the DB unique constraint; retry with a suffixed id on collision.
      let product = applyInput(input, id)
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const row = await prisma.product.create({ data: { ...product } })
          return toProduct(row)
        } catch {
          product = applyInput(input, `${id}-${Date.now().toString(36)}`)
        }
      }
      throw new Error('Could not create product')
    },
    () => {
      const store = memoryStore()
      const id = uniqueId(slugify(input.title), (candidate) => store.has(candidate))
      const product = applyInput(input, id)
      store.set(id, product)
      return product
    },
  )
}

export async function updateProduct(
  id: string,
  patch: Partial<ProductInput>,
): Promise<Product | undefined> {
  return withDbWrite(
    async (prisma) => {
      const existing = await prisma.product.findUnique({ where: { id } })
      if (!existing) return undefined
      const merged = applyInput({ ...toProduct(existing), ...patch } as ProductInput, id)
      const row = await prisma.product.update({ where: { id }, data: { ...merged } })
      return toProduct(row)
    },
    () => {
      const store = memoryStore()
      const existing = store.get(id)
      if (!existing) return undefined
      const merged = applyInput({ ...existing, ...patch } as ProductInput, id)
      store.set(id, merged)
      return merged
    },
  )
}

export async function deleteProduct(id: string): Promise<boolean> {
  return withDbWrite(
    async (prisma) => {
      try {
        await prisma.product.delete({ where: { id } })
        return true
      } catch {
        return false
      }
    },
    () => memoryStore().delete(id),
  )
}

/** Reset the store back to the shipped catalog (admin "danger zone"). */
export async function resetToCatalog(): Promise<number> {
  return withDbWrite(
    async (prisma) => {
      await prisma.product.deleteMany({})
      for (const p of CATALOG) await prisma.product.create({ data: { ...p } })
      return CATALOG.length
    },
    () => {
      globalForStore.__pescaplusProducts = new Map(CATALOG.map((p) => [p.id, { ...p }]))
      return CATALOG.length
    },
  )
}

export async function countProducts(): Promise<number> {
  return (await listProducts()).length
}

export function activeBackend(): 'database' | 'memory' {
  return isDatabaseConfigured() ? 'database' : 'memory'
}
