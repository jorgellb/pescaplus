/**
 * Escribe en la base de datos las descripciones que preparó
 * scripts/reescribir-fichas.ts.
 *
 *   npx tsx scripts/backup.ts                                       copia antes de tocar nada
 *   node --env-file=.env scripts/aplicar-reescritura.mjs            enseña qué cambiaría
 *   node --env-file=.env scripts/aplicar-reescritura.mjs --aplicar  lo cambia
 *
 * Solo toca description, seoDescription y updatedAt (la fecha nueva le dice a
 * Google, por el sitemap, que la ficha cambió). Se salta la ficha si ya no
 * existe o si alguien la editó después de preparar la propuesta: lo hecho a
 * mano en el panel manda.
 *
 * --aplicar exige una copia en copias/ de menos de 2 horas.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import pg from 'pg'
import { pgConfig } from './pg-config.mjs'

const APLICAR = process.argv.includes('--aplicar')
const ARCHIVO = join('scripts', 'datos', 'reescritura-fichas.json')

if (!existsSync(ARCHIVO)) {
  console.error(`❌ No está ${ARCHIVO}. Prepáralo con scripts/reescribir-fichas.ts.`)
  process.exit(1)
}
const { fichas } = JSON.parse(readFileSync(ARCHIVO, 'utf8'))
const listas = Object.entries(fichas).filter(([, f]) => f.despues?.description)

function copiaReciente() {
  const dir = 'copias'
  if (!existsSync(dir)) return null
  const limite = Date.now() - 2 * 60 * 60 * 1000
  return (
    readdirSync(dir)
      .map((d) => join(dir, d))
      .filter((d) => existsSync(join(d, 'manifiesto.json')) && statSync(join(d, 'manifiesto.json')).mtimeMs > limite)
      .sort()
      .pop() ?? null
  )
}

if (APLICAR) {
  const copia = copiaReciente()
  if (!copia) {
    console.error('❌ No hay una copia de menos de 2 horas en copias/. Haz antes: npx tsx scripts/backup.ts')
    process.exit(1)
  }
  console.log(`Copia encontrada: ${copia}`)
}

const pool = new pg.Pool(pgConfig(process.env.DATABASE_URL))
let db
try {
  db = await pool.connect()
} catch (error) {
  console.error('❌ No se puede conectar a la base de datos:', error instanceof Error ? error.message : error)
  await pool.end()
  process.exit(1)
}

try {
  await db.query(APLICAR ? 'BEGIN' : 'BEGIN READ ONLY')
  const { rows } = await db.query(`SELECT id, "updatedAt" FROM "Product" WHERE id = ANY($1)`, [
    listas.map(([id]) => id),
  ])
  const actual = new Map(rows.map((r) => [r.id, r.updatedAt ? new Date(r.updatedAt).getTime() : 0]))

  let cambiadas = 0
  let saltadas = 0
  for (const [id, f] of listas) {
    if (!actual.has(id)) {
      console.log(`  - ya no existe: ${id}`)
      saltadas++
      continue
    }
    const preparada = f.updatedAt ? new Date(f.updatedAt).getTime() : 0
    // Un segundo de margen: la API redondea distinto que la base de datos.
    if (actual.get(id) > preparada + 1000) {
      console.log(`  - editada después de preparar la propuesta: ${id}`)
      saltadas++
      continue
    }
    if (APLICAR) {
      await db.query(
        `UPDATE "Product" SET description = $2, "seoDescription" = $3, "updatedAt" = now() WHERE id = $1`,
        [id, f.despues.description, f.despues.seoDescription],
      )
    } else if (cambiadas < 3) {
      console.log(
        `\n· ${f.title}\n  antes:   ${f.antes.description.slice(0, 160)}…\n  después: ${f.despues.description.slice(0, 160)}…`,
      )
    }
    cambiadas++
  }

  if (APLICAR) {
    await db.query('COMMIT')
    console.log(`\n✅ ${cambiadas} fichas reescritas, ${saltadas} saltadas. La web las enseña en menos de una hora.`)
  } else {
    await db.query('ROLLBACK')
    console.log(`\nSe reescribirían ${cambiadas} fichas (${saltadas} saltadas). Para hacerlo: --aplicar`)
  }
} catch (error) {
  await db.query('ROLLBACK').catch(() => {})
  console.error('❌', error instanceof Error ? error.message : error)
  process.exitCode = 1
} finally {
  db.release()
  await pool.end()
}
