/**
 * Reescribe la descripción de las fichas que ya están publicadas y siguen
 * siendo plantilla.
 *
 * Medido el 2026-12-09: de 593 fichas vivas, 363 seguían con fórmulas de
 * catálogo («Descubre…», «mejora tus jornadas», «ideal para la minutería»)
 * aun después de la limpieza al leer (lib/limpieza-producto.ts), y 52 se
 * quedaban en menos de 220 caracteres. Las redactó la IA con un prompt que
 * ponía esas muletillas como ejemplo; el prompt ya está arreglado
 * (lib/openrouter-ai.ts), y esto rehace las que salieron así.
 *
 * Solo cambia la descripción y la meta descripción: el título y el meta título
 * se quedan, porque Google ya los tiene y no estaban mal.
 *
 *   npx tsx --env-file=.env scripts/reescribir-fichas.ts [--limite N]
 *     Lee la API pública, elige las flojas y las redacta con la cadena de lote
 *     (NVIDIA y Groq; nunca OpenRouter, que es del chat). Guarda en
 *     scripts/datos/reescritura-fichas.json y se puede cortar y relanzar:
 *     sigue donde lo dejó.
 *   node --env-file=.env scripts/aplicar-reescritura.mjs [--aplicar]
 *     Las escribe en la base de datos (ver allí).
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { corregirTexto, limpiarDescripcion } from '../lib/limpieza-producto'
import retiro from '../lib/productos-retirados.json'

const RAIZ = process.cwd()
const WEB = process.env.AMPLIAR_WEB ?? 'https://pescaplus.es'
const SALIDA = join(RAIZ, 'scripts', 'datos', 'reescritura-fichas.json')

/** Lo que delata la plantilla: las mismas fórmulas que rechaza ahora el pulido. */
const FORMULA =
  /^\W*(?:descubre|presentamos|te presentamos|si buscas)\b|mejora tus|siguiente nivel|calidad[- ]precio|ideal para (?:la |los |las )?\**(?:minuter|herramientas|equipo|electr)|todo tipo de pesca/i
const CORTA = 220

interface Texto {
  description: string
  seoDescription: string
}

interface Ficha {
  title: string
  typeFishing: string
  subcategory: string
  /** Cuándo se cambió por última vez: al aplicar, si es más nueva, alguien la tocó y se salta. */
  updatedAt: string | null
  motivo: string
  antes: Texto
  despues?: Texto
  intentos: number
}

interface Archivo {
  creado: string
  fichas: Record<string, Ficha>
}

interface ProductoApi {
  id: string
  title: string
  description: string
  seoDescription: string
  typeFishing: string
  subcategory?: string
  updatedAt?: string | null
}

function leer(): Archivo | null {
  return existsSync(SALIDA) ? (JSON.parse(readFileSync(SALIDA, 'utf8')) as Archivo) : null
}

function guardar(a: Archivo) {
  mkdirSync(join(RAIZ, 'scripts', 'datos'), { recursive: true })
  writeFileSync(SALIDA, `${JSON.stringify(a, null, 1)}\n`)
}

/** Por qué una ficha necesita otra redacción, o '' si no la necesita. */
export function motivoParaReescribir(descripcion: string): string {
  const d = limpiarDescripcion(descripcion)
  const formula = d.match(FORMULA)?.[0]
  if (formula) return `fórmula «${formula.trim()}»`
  if (d.replace(/\*\*/g, '').length < CORTA) return `corta (${d.length} car.)`
  return ''
}

async function main() {
  const { polishProductSeo } = await import('../lib/openrouter-ai')
  const { descripcionSeo } = await import('../lib/seo-producto')

  const i = process.argv.indexOf('--limite')
  const limite = i > -1 ? Number(process.argv[i + 1]) : Infinity

  let archivo = leer()
  if (!archivo) {
    console.log(`Fichas desde ${WEB}/api/products…`)
    const productos = ((await (await fetch(`${WEB}/api/products`)).json()) as { products: ProductoApi[] }).products
    if (!productos?.length) throw new Error('No se pudo leer el catálogo.')
    const retirados: Record<string, string> = retiro.retirados
    archivo = { creado: new Date().toISOString(), fichas: {} }
    for (const p of productos) {
      if (p.id in retirados) continue
      const motivo = motivoParaReescribir(p.description)
      if (!motivo) continue
      archivo.fichas[p.id] = {
        title: corregirTexto(p.title),
        typeFishing: p.typeFishing,
        subcategory: p.subcategory ?? '',
        updatedAt: p.updatedAt ?? null,
        motivo,
        antes: { description: p.description, seoDescription: p.seoDescription },
        intentos: 0,
      }
    }
    guardar(archivo)
    console.log(`  ${productos.length} fichas, ${Object.keys(archivo.fichas).length} para reescribir.`)
  }

  const pendientes = Object.entries(archivo.fichas).filter(([, f]) => !f.despues && f.intentos < 2)
  console.log(`${pendientes.length} pendientes.`)
  let hechas = 0
  for (const [id, f] of pendientes) {
    if (hechas >= limite) break
    /*
     * Con la descripción vieja, ya sin relleno: sale del título original del
     * proveedor, más largo que el de ahora, y tiene datos que el título ya no
     * dice («Neko Wacky Rig»). Solo con el título se perdían (probado el
     * 2026-12-09 con tres fichas).
     */
    const r = await polishProductSeo({
      title: f.title,
      description: limpiarDescripcion(f.antes.description),
      typeFishing: f.typeFishing,
      // Sin tipo: el de la API lo dedujo la web con las reglas de entonces, y
      // un tipo equivocado lleva a una orientación equivocada (unas pesas de
      // 0,5 g «de fondo» acababan «ideales para surfcasting»).
      cadena: 'lote',
    })
    if (r.unavailable) {
      console.log('\nLa IA no tiene cupo ahora mismo. Lo hecho está guardado; vuelve a lanzarlo más tarde.')
      break
    }
    f.intentos++
    if (r.generatedBy === 'ai') {
      const description = limpiarDescripcion(r.description)
      f.despues = { description, seoDescription: descripcionSeo({ seoDescription: r.seoDescription, description }) }
      hechas++
      console.log(`  ✓ ${id}`)
    } else {
      console.log(`  ✗ ${id}: no salió bien (${f.intentos}/2)`)
    }
    guardar(archivo)
    await new Promise((ok) => setTimeout(ok, 1500))
  }
  const todas = Object.values(archivo.fichas)
  console.log(`\n${hechas} en esta vuelta. Listas ${todas.filter((f) => f.despues).length} de ${todas.length}.`)
}

if (process.argv[1]?.endsWith('reescribir-fichas.ts')) {
  main().catch((e) => {
    console.error('❌', e instanceof Error ? e.message : e)
    process.exit(1)
  })
}
