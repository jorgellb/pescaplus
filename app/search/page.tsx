import type { Metadata } from 'next'
import Layout from '@/components/Layout'
import { registrarServidor } from '@/lib/analytics-server'
import ProductCard from '@/components/ProductCard'
import AsesorButton from '@/components/AsesorButton'
import { listProducts } from '@/lib/products-store'
import { retrieveProducts } from '@/lib/retrieval'
import Icon from '@/components/icons/Icon'

export const metadata: Metadata = {
  title: 'Buscar',
  // Search result pages should not be indexed.
  robots: { index: false, follow: true },
}

export const dynamic = 'force-dynamic'

export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q } = await searchParams
  const query = (q ?? '').trim()

  // Semantic-ish retrieval first (ranks by keyword overlap + popularity, tolerant
  // of natural-language queries); fall back to the strict AND-term search only
  // when relevance scoring finds nothing.
  let results = query ? await retrieveProducts(query, undefined, 40) : []
  if (query && results.length === 0) results = await listProducts({ search: query })

  /*
   * Se anota QUÉ se busca y CUÁNTOS resultados salieron.
   *
   * El valor 0 es el dato que vale dinero: son las búsquedas que la gente hace y
   * la tienda no sabe responder. Cada una es o un producto que falta en el
   * catálogo o una palabra por la que nadie ha etiquetado nada. Sin esto solo se
   * ve el tráfico que SÍ encuentra, que es el que menos hay que arreglar.
   */
  if (query) {
    await registrarServidor({
      type: 'busqueda',
      path: '/search',
      name: query.slice(0, 60).toLowerCase(),
      value: results.length,
    })
  }

  return (
    <Layout>
      <section className="bg-paper border-b border-ink/[0.07]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
          <p className="font-mono text-[11px] uppercase tracking-widest text-ink/60 mb-3">Búsqueda inteligente</p>
          <h1 className="font-display uppercase text-4xl md:text-5xl leading-none text-ink">
            {query ? `“${query}”` : 'Buscar productos'}
          </h1>
          <form action="/search" method="get" className="mt-6 flex gap-2 max-w-xl">
            <input
              type="text"
              name="q"
              defaultValue={query}
              autoFocus
              placeholder="Ej. algo barato para pescar de noche en el mar…"
              className="flex-1 px-4 py-3 bg-paper border border-ink/10 rounded-xl text-ink placeholder-ink/60 focus:outline-none focus:border-accent text-sm"
            />
            <button className="bg-ink text-paper px-6 py-3 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover:bg-accent hover:border-accent transition-colors">
              Buscar
            </button>
          </form>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 py-10 sm:px-6 lg:px-8">
        {query && (
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-6">
            <p className="font-mono text-xs uppercase tracking-widest text-ink/60">
              <span className="font-bold text-ink">{results.length}</span>{' '}
              {results.length === 1 ? 'resultado' : 'resultados'} · por relevancia
            </p>
            <AsesorButton
              ask={`Estoy buscando "${query}". ¿Qué me recomiendas y por qué?`}
              className="inline-flex items-center gap-2 self-start bg-accent text-paper px-4 py-2.5 text-xs font-semibold border border-ink/10 rounded-full shadow-hard hover-shift"
            >
              <Icon name="rod" className="w-4 h-4" strokeWidth={1.8} />
              Pregúntale a nuestro asesor
            </AsesorButton>
          </div>
        )}

        {!query ? (
          <p className="text-ink/60 text-sm">
            Escribe qué buscas —con tus palabras— y encontramos lo más relevante del catálogo.
          </p>
        ) : results.length === 0 ? (
          <div className="text-center py-16 border border-ink/10 rounded-xl shadow-hard bg-paper max-w-lg mx-auto px-8 space-y-4">
            <Icon name="search" className="w-12 h-12 mx-auto text-ink/40" strokeWidth={1.5} />
            <h3 className="font-display uppercase text-2xl text-ink">Sin resultados directos</h3>
            <p className="text-sm text-ink/60">
              No hemos encontrado una coincidencia exacta. Deja que nuestro asesor te oriente según lo que necesitas.
            </p>
            <AsesorButton
              ask={`Estoy buscando "${query}". ¿Qué me recomiendas y por qué?`}
              className="inline-flex items-center gap-2 bg-ink text-paper px-5 py-2.5 text-sm font-semibold border border-ink/10 rounded-full hover:bg-accent transition-colors"
            >
              <Icon name="rod" className="w-4 h-4" strokeWidth={1.8} />
              Preguntar al asesor
            </AsesorButton>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 md:gap-6">
            {results.map((product) => (
              <ProductCard key={product.id} {...product} />
            ))}
          </div>
        )}
      </section>
    </Layout>
  )
}
