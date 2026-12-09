/**
 * Productos que ya no existen en la tienda de origen: los encuentra y los retira.
 *
 *   node --env-file=.env scripts/productos-muertos.mjs             1. busca (no toca la BD)
 *   npx tsx scripts/backup.ts                                      2. copia
 *   node --env-file=.env scripts/productos-muertos.mjs --aplicar   3. los borra de la BD
 *
 * Paso 1: lee el catálogo de la API pública de la web (la misma que usa
 * scripts/ampliar-catalogo.ts) y pregunta a la tienda por cada artículo. Deja el
 * informe en scripts/datos/productos-muertos.json y AÑADE los muertos a
 * lib/productos-retirados.json, que es lo que hace que desaparezcan de la web:
 * la ficha redirige a su sección (next.config.ts) y las listas, el sitemap y
 * los rankings dejan de enseñarlos (lib/products-store.ts). Con publicar ese
 * fichero basta; borrarlos de la base de datos es limpieza.
 *
 * Un producto solo se da por muerto si la tienda contesta bien y NO lo
 * devuelve, primero en un lote de 20 y después preguntando por él solo. Un
 * error de la API, una respuesta vacía o un lote raro nunca retira nada.
 *
 * Paso 3: borra de "Product" los que estén en lib/productos-retirados.json, en
 * una transacción y con una copia de menos de 2 horas en copias/.
 */
import crypto from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const APLICAR = process.argv.includes('--aplicar')
const WEB = process.env.AMPLIAR_WEB ?? 'https://pescaplus.es'
const INFORME = join('scripts', 'datos', 'productos-muertos.json')
const RETIRADOS = join('lib', 'productos-retirados.json')

if (!existsSync(join('lib', 'products-store.ts'))) {
  console.error('Lánzalo desde la carpeta del proyecto (la que tiene package.json).')
  process.exit(1)
}

const leerRetirados = () =>
  existsSync(RETIRADOS)
    ? JSON.parse(readFileSync(RETIRADOS, 'utf8'))
    : { _que_es: 'Fichas retiradas: id -> página a la que lleva. Ver scripts/productos-muertos.mjs.', retirados: {} }

/* ------------------------------------------------------------------------ */

function firmar(params, secreto) {
  const base = Object.keys(params)
    .sort()
    .map((k) => `${k}${params[k]}`)
    .join('')
  return crypto.createHmac('sha256', secreto).update(base, 'utf8').digest('hex').toUpperCase()
}

/** Los ids que la tienda confirma que existen. Lanza si la respuesta no es fiable. */
async function vivos(skus, intento = 0) {
  const KEY = process.env.ALIEXPRESS_APP_KEY
  const SECRET = process.env.ALIEXPRESS_APP_SECRET
  if (!KEY || !SECRET) throw new Error('Faltan ALIEXPRESS_APP_KEY / ALIEXPRESS_APP_SECRET en .env')
  const params = {
    method: 'aliexpress.affiliate.productdetail.get',
    app_key: KEY,
    sign_method: 'sha256',
    timestamp: Date.now().toString(),
    format: 'json',
    v: '2.0',
    product_ids: skus.join(','),
    target_currency: 'EUR',
    target_language: 'ES',
    ship_to_country: 'ES',
    tracking_id: process.env.ALIEXPRESS_TRACKING_ID ?? 'pescaplus',
  }
  params.sign = firmar(params, SECRET)
  const gateway = process.env.ALIEXPRESS_GATEWAY ?? 'https://api-sg.aliexpress.com/sync'
  const res = await fetch(`${gateway}?${new URLSearchParams(params)}`, { method: 'POST' })
  if (!res.ok) throw new Error(`la tienda respondió ${res.status}`)
  const json = await res.json()
  // «Api access frequency exceeds the limit. this ban will last 1 seconds»:
  // no es una respuesta, es un «espera». Se espera y se repite.
  if (json.error_response?.code === 'ApiCallLimit' && intento < 4) {
    await espera(1500 * (intento + 1))
    return vivos(skus, intento + 1)
  }
  const r = json.aliexpress_affiliate_productdetail_get_response?.resp_result
  if (!r) throw new Error(`respuesta sin resp_result: ${JSON.stringify(json).slice(0, 200)}`)
  // 200 = bien, también cuando el artículo no existe (llega sin productos:
  // probado el 2026-12-09 con un id inventado). Cualquier otro código es un
  // fallo de la llamada, no un «no existe».
  if (Number(r.resp_code) !== 200) {
    throw new Error(`resp_code ${r.resp_code}: ${r.resp_msg}`)
  }
  const productos = r.result?.products?.product ?? []
  return new Map(productos.map((p) => [String(p.product_id), p]))
}

const espera = (ms) => new Promise((ok) => setTimeout(ok, ms))

async function buscar() {
  console.log(`Catálogo desde ${WEB}/api/products…`)
  const { products } = await (await fetch(`${WEB}/api/products`)).json()
  if (!products?.length) throw new Error('No se pudo leer el catálogo.')
  const conSku = products.filter((p) => /^\d+$/.test(String(p.sku)))
  console.log(`  ${products.length} productos, ${conSku.length} con artículo de la tienda.`)

  const sospechosos = []
  let fallidos = 0
  for (let i = 0; i < conSku.length; i += 20) {
    const lote = conSku.slice(i, i + 20)
    try {
      const v = await vivos(lote.map((p) => String(p.sku)))
      // Un lote entero sin respuesta es una rareza de la API, no 20 muertos.
      if (v.size === 0) {
        console.log(`  ! lote ${i / 20 + 1}: respuesta vacía, se pregunta uno a uno`)
        sospechosos.push(...lote)
      } else {
        for (const p of lote) {
          const f = v.get(String(p.sku))
          if (!f || !f.promotion_link || !(parseFloat(f.target_sale_price) > 0)) sospechosos.push(p)
        }
      }
    } catch (e) {
      fallidos++
      console.log(`  ! lote ${i / 20 + 1} falló (${e.message}); no se marca nada de él`)
    }
    await espera(400)
  }

  // Segunda opinión: uno a uno. Solo cuenta como muerto lo que sigue sin salir.
  const muertos = []
  for (const p of sospechosos) {
    try {
      const v = await vivos([String(p.sku)])
      const f = v.get(String(p.sku))
      if (!f) muertos.push({ ...p, motivo: 'la tienda ya no lo tiene' })
      else if (!f.promotion_link) muertos.push({ ...p, motivo: 'sin enlace de afiliado' })
      else if (!(parseFloat(f.target_sale_price) > 0)) muertos.push({ ...p, motivo: 'sin precio' })
    } catch (e) {
      console.log(`  ! ${p.sku} no se pudo confirmar (${e.message}); se deja`)
    }
    await espera(400)
  }

  mkdirSync(join('scripts', 'datos'), { recursive: true })
  const informe = {
    creado: new Date().toISOString(),
    revisados: conSku.length,
    lotesFallidos: fallidos,
    muertos: muertos.map((p) => ({
      id: p.id,
      sku: String(p.sku),
      title: p.title,
      categoria: p.typeFishing,
      subcategoria: p.subcategory ?? '',
      motivo: p.motivo,
    })),
  }
  writeFileSync(INFORME, `${JSON.stringify(informe, null, 1)}\n`)

  // A dónde lleva la ficha retirada: su tipo, o su categoría si no tiene.
  const r = leerRetirados()
  for (const m of informe.muertos) {
    r.retirados[m.id] = m.subcategoria ? `/categories/${m.categoria}/${m.subcategoria}` : `/categories/${m.categoria}`
  }
  writeFileSync(RETIRADOS, `${JSON.stringify(r, null, 1)}\n`)

  console.log(`\n${informe.muertos.length} muertos de ${conSku.length} (${fallidos} lotes sin respuesta fiable).`)
  for (const m of informe.muertos) console.log(`  - ${m.categoria}/${m.subcategoria || '-'} · ${m.title} · ${m.motivo}`)
  console.log(`\nInforme: ${INFORME}. Redirecciones: ${RETIRADOS} (${Object.keys(r.retirados).length} en total).`)
}

/* ------------------------------------------------------------------------ */

function copiaReciente() {
  if (!existsSync('copias')) return null
  const limite = Date.now() - 2 * 60 * 60 * 1000
  return (
    readdirSync('copias')
      .map((d) => join('copias', d))
      .filter((d) => existsSync(join(d, 'manifiesto.json')) && statSync(join(d, 'manifiesto.json')).mtimeMs > limite)
      .sort()
      .pop() ?? null
  )
}

async function aplicar() {
  const ids = Object.keys(leerRetirados().retirados)
  if (!ids.length) {
    console.log('No hay productos retirados en lib/productos-retirados.json.')
    return
  }
  const copia = copiaReciente()
  if (!copia) {
    console.error('❌ No hay una copia de menos de 2 horas en copias/. Haz antes: npx tsx scripts/backup.ts')
    process.exit(1)
  }
  console.log(`Copia encontrada: ${copia}`)
  const pg = (await import('pg')).default
  const { pgConfig } = await import('./pg-config.mjs')
  const pool = new pg.Pool(pgConfig(process.env.DATABASE_URL))
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const { rowCount } = await db.query('DELETE FROM "Product" WHERE id = ANY($1)', [ids])
    await db.query('COMMIT')
    console.log(
      `✅ ${rowCount} productos borrados de la base de datos (${ids.length} en la lista; el resto ya no estaba).`,
    )
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {})
    console.error('❌ Error, no se ha borrado nada:', e instanceof Error ? e.message : e)
    process.exitCode = 1
  } finally {
    db.release()
    await pool.end()
  }
}

;(APLICAR ? aplicar() : buscar()).catch((e) => {
  console.error('❌', e instanceof Error ? e.message : e)
  process.exit(1)
})
