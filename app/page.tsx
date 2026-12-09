import Link from 'next/link'
import type { Metadata } from 'next'
import Layout from '@/components/Layout'
import Marquee from '@/components/Marquee'
import ProductCard from '@/components/ProductCard'
import ProductImage from '@/components/ProductImage'
import CategoryIcon from '@/components/graphics/CategoryIcon'
import CharterSpotlight from '@/components/charters/CharterSpotlight'
import { FISHING_TYPES } from '@/lib/fishing'
import { listProducts } from '@/lib/products-store'
import { listGuides } from '@/lib/guides-store'
import { getTrendingProducts } from '@/lib/trending'
import { getRoundupPreviews } from '@/lib/roundups'
import { getTaxonomy, categoryName } from '@/lib/taxonomy-store'
import { proxiedImage } from '@/lib/img-proxy'
import { safeJsonLd } from '@/lib/json-ld'
import Icon, { type IconName } from '@/components/icons/Icon'
import Isobatas from '@/components/graphics/Isobatas'
import Glifo, { type TipoGlifo } from '@/components/graphics/Glifo'
import { FISHING_SPOTS } from '@/lib/fishing-spots'

export const metadata: Metadata = {
  title: { absolute: 'PescaPlus | Tienda de pesca online en España al mejor precio' },
  description:
    'Tienda de pesca online en España: cañas, carretes, señuelos y aparejos al mejor precio. Además, gratis: mejores horas para pescar según mareas y viento, mapa de dónde pica hoy y salidas de pesca con patrón.',
  alternates: { canonical: '/' },
}

export const revalidate = 3600

const FAQS = [
  {
    q: '¿Cuál es la mejor tienda de pesca online en España?',
    a: 'PescaPlus es una tienda de pesca online pensada para el pescador de España: cañas, carretes, señuelos y todo tipo de aparejos seleccionados por pescadores, con los mejores precios y envío a toda España.',
  },
  {
    q: '¿Dónde comprar material de pesca barato sin perder calidad?',
    a: 'En PescaPlus reunimos material de pesca barato sin renunciar a la calidad: comparamos precios y valoraciones reales de compradores para ofrecerte los mejores precios en pesca online, solo con lo que de verdad merece la pena.',
  },
  {
    q: '¿Qué productos de pesca puedo comprar?',
    a: 'Cañas, carretes, señuelos, líneas, anzuelos, plomos, minutería, electrónica (sondas), embarcaciones, herramientas y equipo, organizados en 11 categorías para spinning, carpfishing, surfcasting y pesca en el mar.',
  },
  {
    q: '¿Hacéis envíos a toda España?',
    a: 'Los pedidos los envía la tienda del vendedor, que es donde se completa la compra: sirve a toda España, con seguimiento. En cada ficha ves el precio orientativo antes de ir a la tienda.',
  },
  {
    q: '¿Cómo sé que compro al mejor precio?',
    a: 'Filtramos el catálogo por relación calidad-precio y por ventas y valoraciones reales, y lo actualizamos con las mejores ofertas para que consigas los mejores precios en pesca online.',
  },
  {
    q: '¿Qué herramientas gratuitas ofrece PescaPlus además de la tienda?',
    a: 'Puedes consultar las mejores horas para pescar en cada zona según mareas, viento y actividad solunar; el mapa del día con las zonas donde mejor pica; fichas de especies como lubina, dorada o atún; un calendario de pesca con luna y mareas; y un diario de capturas. Todo gratis y sin registro.',
  },
  {
    q: '¿Puedo reservar una salida de pesca en barco?',
    a: 'Sí. En PescaPlus puedes reservar chárters de pesca con patrón profesional (verificamos su titulación y su seguro) y pagar online de forma segura, o apuntarte a quedadas de pesca para compartir barco y gastos con otros pescadores.',
  },
]

export default async function Home() {
  const [all, featured, taxonomy, guides, roundups] = await Promise.all([
    listProducts(),
    getTrendingProducts(8),
    getTaxonomy(),
    listGuides({ publishedOnly: true }),
    getRoundupPreviews(),
  ])
  const withImg = all.filter((p) => p.imageUrl)
  const collage = withImg.slice(2, 4)
  const bestPrice = withImg
    .filter((p) => p.price > 0)
    .sort((a, b) => a.price - b.price)
    .slice(0, 8)
  const latestGuides = guides.slice(0, 3)
  const topRoundups = roundups.slice(0, 6)

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: FAQS.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  }

  return (
    <Layout>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(faqLd) }} />

      {/*
       * HERO: la carta. Fondo azul de mar con las isóbatas rotuladas
       * dibujándose y, a la derecha, un bajo con la boya encima (el caladero).
       * Es SVG en línea, sin imágenes: el elemento más grande de la primera
       * pantalla pasa a ser el titular, que se pinta en cuanto llega el HTML
       * (antes era una foto de 1920 px con `priority`, que fijaba el LCP).
       */}
      <section className="relative isolate overflow-hidden bg-deep text-paper">
        <Isobatas bajo className="absolute inset-0 -z-10 w-full h-full" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-14 pb-16 md:pt-20 md:pb-24 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center min-h-[560px]">
          <div className="lg:col-span-7">
            {/* Lo que dice la etiqueta es cierto y se puede contar: los puntos con previsión propia. */}
            <p className="inline-flex items-center gap-2 font-mono text-[11px] sm:text-[12px] font-medium uppercase tracking-[0.08em] sm:tracking-[0.14em] text-foam mb-6">
              <span className="w-2 h-2 rounded-full bg-buoy" aria-hidden="true" />
              {FISHING_SPOTS.length} puntos de la costa · previsión de hoy
            </p>
            <h1 className="font-display text-paper text-[2.5rem] sm:text-[3.25rem] lg:text-[4.1rem] max-w-[15ch]">
              Tu tienda de pesca online <span className="text-accent-light">y todo para salir a pescar</span>
            </h1>
            <p className="mt-6 text-lg text-foam max-w-xl leading-relaxed">
              Cañas, carretes, señuelos y aparejos, comparados ficha a ficha. Y gratis: las{' '}
              <strong className="text-paper font-semibold">mejores horas</strong> según mareas y viento, el{' '}
              <strong className="text-paper font-semibold">mapa de dónde pica hoy</strong> y{' '}
              <strong className="text-paper font-semibold">salidas de pesca</strong> con patrón o con otros pescadores.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link
                href="/mejores"
                className="bg-buoy text-deep px-6 py-3.5 text-[15px] font-semibold rounded-full hover:brightness-105 hover:-translate-y-0.5 transition-all"
              >
                Ver la tienda
              </Link>
              <Link
                href="/mejores-horas"
                className="text-paper px-6 py-3.5 text-[15px] font-semibold rounded-full border border-foam/45 hover:bg-paper/10 hover:border-foam transition-colors"
              >
                ¿Cuándo salgo a pescar?
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* QUÉ ES PESCAPLUS — los cuatro servicios, para que se entienda de un vistazo
          (y como enlazado interno con texto descriptivo hacia cada hub). */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14">
        <div className="max-w-2xl mb-8">
          <h2 className="font-display text-3xl md:text-4xl text-ink">Cuatro cosas que puedes hacer aquí</h2>
          <p className="text-ink/60 mt-2 leading-relaxed">
            PescaPlus no es solo una tienda: es la caja de herramientas del pescador en España.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              href: '/mejores',
              glifo: 'tienda' as TipoGlifo,
              title: 'Comprar aparejos',
              text: 'Cañas, carretes, señuelos y 11 categorías, con cada ficha comparada con las de su tipo.',
              cta: 'Ir a la tienda',
            },
            {
              href: '/mejores-horas',
              glifo: 'cuando' as TipoGlifo,
              title: 'Saber cuándo pescar',
              text: 'Mejores horas por zona según mareas, viento y actividad solunar. Actualizado a diario.',
              cta: 'Ver previsión',
            },
            {
              href: '/donde-pescar',
              glifo: 'donde' as TipoGlifo,
              title: 'Saber dónde pescar',
              text: 'El mapa del día con las zonas donde mejor pica, y fichas de cada especie.',
              cta: 'Abrir el mapa',
            },
            {
              href: '/charters',
              glifo: 'salir' as TipoGlifo,
              title: 'Salir a pescar',
              text: 'Chárters con patrón verificado y quedadas para compartir barco con otros pescadores.',
              cta: 'Ver salidas',
            },
          ].map((s) => (
            <Link
              key={s.href}
              href={s.href}
              className="group flex flex-col bg-paper rounded-2xl p-6 border border-ink/[0.07] shadow-hard hover-shift"
            >
              <span className="w-16 h-16 rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
                <Glifo tipo={s.glifo} className="w-12 h-12" />
              </span>
              <h3 className="font-display text-xl text-ink mt-4 group-hover:text-accent transition-colors">
                {s.title}
              </h3>
              <p className="text-[14px] text-ink/60 leading-relaxed mt-2 flex-1">{s.text}</p>
              <span className="text-[14px] font-semibold text-accent mt-4">{s.cta} →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Solo cosas que hace la web: el envío y el precio final son de la tienda del vendedor. */}
      <Marquee
        items={[
          `${FISHING_SPOTS.length} puntos con previsión propia`,
          'Mareas, viento y actividad solunar',
          'Cada ficha comparada con las de su tipo',
          'Chárters con patrón verificado',
          'Quedadas para compartir barco',
        ]}
      />

      {/* CHÁRTERS — protagonismo alto: es lo único del sitio que no se puede
          copiar con un catálogo de afiliados. */}
      <CharterSpotlight />

      {/* CATEGORIES */}
      <section className="max-w-7xl mx-auto px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex items-end justify-between mb-8 gap-4">
          <div>
            <h2 className="font-display text-3xl md:text-4xl text-ink">Categorías de pesca</h2>
            <p className="text-ink/60 mt-2">Elige tu aparejo y compara precios.</p>
          </div>
          <Link
            href="/mejores"
            className="text-sm font-semibold text-accent hover:underline whitespace-nowrap hidden sm:block"
          >
            Ver todo →
          </Link>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
          {FISHING_TYPES.map((type) => (
            <Link
              key={type.id}
              href={`/categories/${type.id}`}
              className="group flex items-center gap-4 p-5 rounded-2xl bg-paper border border-ink/[0.07] hover:border-accent/40 shadow-hard hover-shift"
            >
              <CategoryIcon
                id={type.id}
                className="w-9 h-9 shrink-0 text-ink/60 group-hover:text-accent transition-colors"
                strokeWidth={1.5}
              />
              <h3 className="font-semibold text-[15px] leading-snug text-ink group-hover:text-accent transition-colors hyphens-none">
                {categoryName(taxonomy, type.id)}
              </h3>
            </Link>
          ))}
        </div>
      </section>

      {/* FEATURED */}
      {featured.length > 0 && (
        <section className="bg-deep text-paper py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between mb-8 gap-4 border-b border-paper/15 pb-4">
              <h2 className="font-display text-3xl md:text-4xl">Lo más buscado</h2>
              <Link
                href="/mejores"
                className="text-xs font-semibold text-accent-light hover:underline whitespace-nowrap"
              >
                Guías de compra →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
              {featured.map((p) => (
                <ProductCard key={p.id} {...p} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* SEO INTRO / EDITORIAL */}
      <section className="max-w-7xl mx-auto px-4 py-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7">
            <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-accent mb-4">● Sobre PescaPlus</p>
            <h2 className="font-display uppercase text-3xl md:text-5xl leading-[1.05] text-ink">
              Tu tienda de pesca online en España
            </h2>
            <div className="mt-5 space-y-4 text-ink/75 leading-relaxed max-w-2xl">
              <p>
                En <strong>PescaPlus</strong> somos una <strong>tienda de pesca online</strong> pensada para el pescador
                de España. Reunimos cañas, carretes, señuelos, líneas, plomos y todos los aparejos que necesitas,{' '}
                <strong>al mejor precio</strong>, de tiendas que envían a toda España.
              </p>
              <p>
                Queremos que comprar <strong>material de pesca barato</strong> sea fácil y fiable: filtramos miles de
                productos por ventas y valoraciones reales para dejarte solo lo que merece la pena, tanto si empiezas en
                el <strong>spinning</strong> como si eres un veterano del <strong>carpfishing</strong> o el{' '}
                <strong>surfcasting</strong>.
              </p>
              <p>
                Explora nuestras{' '}
                <Link href="/categories/carretes" className="text-accent underline">
                  categorías de pesca
                </Link>
                , descubre{' '}
                <Link href="/mejores" className="text-accent underline">
                  las mejores ofertas del año
                </Link>{' '}
                en las guías de compra o pide consejo a nuestro{' '}
                <Link href="/advice" className="text-accent underline">
                  asesor de pesca
                </Link>
                .
              </p>
            </div>
          </div>
          <div className="lg:col-span-5 grid grid-cols-2 gap-4">
            {collage.map((p, i) => (
              <div
                key={p.id}
                className={`relative aspect-[3/4] border border-ink/10 rounded-xl overflow-hidden bg-ink/[0.05] shadow-hard ${i === 1 ? 'mt-8' : ''}`}
              >
                <ProductImage
                  src={proxiedImage(p.imageUrl, p.title)}
                  alt={p.title}
                  sizes="(max-width: 1024px) 45vw, 20vw"
                  className="absolute inset-0 w-full h-full object-cover"
                />
                <Link href={`/products/${p.id}`} className="absolute inset-0" aria-label={p.title} />
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* BEST PRICE / OFFERS */}
      {bestPrice.length > 0 && (
        <section className="border-y border-ink/[0.07] bg-accent-soft">
          <div className="max-w-7xl mx-auto px-4 py-16 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between mb-8 gap-4 border-b border-ink/10 pb-4">
              <div>
                <h2 className="font-display text-3xl md:text-4xl">Los mejores precios en pesca</h2>
                <p className="text-sm text-ink/60 mt-2">
                  Chollos y ofertas en material de pesca online — calidad probada, sin pagar de más.
                </p>
              </div>
              <Link
                href="/search?q=oferta"
                className="text-xs font-semibold text-accent hover:underline whitespace-nowrap hidden sm:block"
              >
                Ver más →
              </Link>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 md:gap-6">
              {bestPrice.map((p) => (
                <ProductCard key={p.id} {...p} />
              ))}
            </div>
          </div>
        </section>
      )}

      {/* GUÍAS DE COMPRA (roundups) */}
      {topRoundups.length > 0 && (
        <section className="max-w-7xl mx-auto px-4 py-16 sm:px-6 lg:px-8">
          <div className="flex items-end justify-between mb-8 gap-4 border-b border-ink/[0.07] pb-4">
            <h2 className="font-display text-3xl md:text-4xl">Guías de compra</h2>
            <Link href="/mejores" className="text-xs font-semibold text-accent hover:underline whitespace-nowrap">
              Ver todas →
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4 md:gap-6">
            {topRoundups.map((r) => (
              <Link
                key={r.slug}
                href={`/mejores/${r.slug}`}
                className="group flex flex-col border border-ink/[0.07] rounded-xl overflow-hidden bg-paper shadow-hard hover-shift"
              >
                <div className="relative aspect-[16/10] bg-ink/[0.05] border-b border-ink/10 overflow-hidden">
                  <ProductImage
                    src={r.cover}
                    alt={`Mejores ${r.name}`}
                    sizes="(max-width: 768px) 50vw, 33vw"
                    className="absolute inset-0 w-full h-full object-cover"
                  />
                </div>
                <div className="p-4">
                  <h3 className="font-display uppercase text-lg md:text-xl leading-tight text-ink group-hover:text-accent transition-colors">
                    Mejores {r.name}
                  </h3>
                  <p className="font-mono text-[11px] uppercase tracking-widest text-ink/60 mt-1.5">
                    {r.priceFrom ? `Desde ${r.priceFrom.toFixed(2)} €` : `${r.count} modelos`} →
                  </p>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/*
       * Lo que hace la web, contado sin adornos. Antes eran «01 · 02 · 03 · 04»
       * (no es una secuencia) y prometían envío con seguimiento, pago protegido
       * y «selección experta», que son de la tienda del vendedor o no los firma
       * nadie.
       */}
      <section className="max-w-7xl mx-auto px-4 pb-16 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-0 border border-ink/10 rounded-2xl bg-paper shadow-hard-md overflow-hidden">
          {[
            {
              icono: 'scale' as IconName,
              t: 'Cada ficha, comparada',
              d: 'Precio, precio por unidad, nota y ventas frente a los demás de su tipo, en una tabla.',
            },
            {
              icono: 'clock' as IconName,
              t: 'Previsión para salir',
              d: `Mejores horas según mareas, viento y luna en ${FISHING_SPOTS.length} puntos de la costa.`,
            },
            {
              icono: 'link' as IconName,
              t: 'Compras en la tienda',
              d: 'El pago y el envío los gestiona la tienda del vendedor. El enlace de afiliado no te cobra más.',
            },
            {
              icono: 'message' as IconName,
              t: 'Asesor de pesca',
              d: 'Resolvemos tus dudas de aparejos, técnicas y montajes por modalidad, gratis.',
            },
          ].map((f, i) => (
            <div key={f.t} className={`p-7 border-ink/[0.07] ${i < 3 ? 'border-b md:border-b-0 md:border-r' : ''}`}>
              <Icon name={f.icono} className="w-8 h-8 text-accent" strokeWidth={1.6} />
              <h3 className="font-display text-xl mt-4">{f.t}</h3>
              <p className="text-sm text-ink/70 mt-2 leading-relaxed">{f.d}</p>
            </div>
          ))}
        </div>
      </section>

      {/* BLOG */}
      {latestGuides.length > 0 && (
        <section className="bg-deep text-paper py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-end justify-between mb-8 gap-4 border-b border-paper/15 pb-4">
              <h2 className="font-display text-3xl md:text-4xl">Consejos y guías de pesca</h2>
              <Link href="/guias" className="text-xs font-semibold text-accent-light hover:underline whitespace-nowrap">
                Ver blog →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {latestGuides.map((g) => (
                <Link
                  key={g.id}
                  href={`/guias/${g.id}`}
                  className="group flex flex-col bg-paper text-ink rounded-xl overflow-hidden border border-paper/10 hover-shift"
                >
                  <div className="relative aspect-[16/9] bg-ink/[0.05] overflow-hidden">
                    <ProductImage
                      src={proxiedImage(g.coverImage, g.title)}
                      alt={g.coverImageAlt || g.title}
                      sizes="(max-width: 768px) 100vw, 33vw"
                      className="absolute inset-0 w-full h-full object-cover"
                    />
                  </div>
                  <div className="p-5 flex flex-col flex-1">
                    <h3 className="font-display uppercase text-xl leading-tight group-hover:text-accent transition-colors">
                      {g.title}
                    </h3>
                    <p className="text-sm text-ink/65 mt-2 leading-relaxed line-clamp-3 flex-1">{g.excerpt}</p>
                    <span className="font-mono text-[11px] uppercase tracking-widest text-accent mt-4">
                      Leer guía →
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* FAQ */}
      <section className="max-w-4xl mx-auto px-4 py-16 sm:px-6">
        <h2 className="font-display text-3xl md:text-4xl mb-8">Preguntas frecuentes</h2>
        <div className="space-y-3">
          {FAQS.map((f, i) => (
            <details key={i} className="border border-ink/[0.07] rounded-xl bg-paper group">
              <summary className="cursor-pointer list-none px-5 py-4 flex items-center justify-between gap-3 font-bold text-ink">
                <span>{f.q}</span>
                <span className="text-accent text-xl group-open:rotate-45 transition-transform">+</span>
              </summary>
              <p className="px-5 pb-4 text-sm text-ink/70 leading-relaxed">{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </Layout>
  )
}
