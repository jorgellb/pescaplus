/**
 * Arreglos de texto de las fichas que se aplican AL LEER (lib/products-store.ts),
 * no en la base de datos: valen para lo ya guardado y para lo que llegue, igual
 * que `tituloSeo` y `descripcionSeo` (ver lib/seo-producto.ts).
 *
 * Todo lo de aquí se midió en las 626 fichas publicadas el 2026-12-09:
 *
 *  - «9 km»: la marca de vendedor 9KM traducida como si fueran kilómetros
 *    («Anzuelo circular de pesca de 9 km con rodamiento»). 25 títulos, 14
 *    descripciones y varios meta títulos. La marca, además, delata el origen.
 *  - «emergillones» (32 fichas) por «emerillones», y «Rodaamiento».
 *  - Frases de relleno con enlace a la categoría: «Encuentra más opciones en
 *    nuestra sección de [anzuelos](/categories/anzuelos).» — 360 veces. Una
 *    la añadía el código cuando la IA olvidaba el enlace, y la ficha ya enlaza
 *    a su categoría y a su tipo en cuatro sitios. Repetida igual en veinte
 *    fichas, para Google es plantilla, no contenido.
 *  - Frases de relleno sin dato ninguno: «Mejora tus jornadas de pesca con
 *    este alimentador.»
 */

/** La marca 9KM en todas sus formas, con el «de» que la IA le pone delante. */
const MARCA_9KM = /(?:\s+de)?\s*\b9\s?km\b(?:\s+mv\b)?/gi

const ERRATAS: [RegExp, string][] = [
  [/\bemergill[oó]n(es)?\b/gi, 'emerillón$1'],
  [/\brodaamiento/gi, 'rodamiento'],
]

function errata(texto: string): string {
  let t = texto
  for (const [re, bien] of ERRATAS) {
    t = t.replace(re, (m, plural?: string) => {
      const sustituto = bien.replace('$1', plural ?? '').replace(/ón(es)$/, 'ones')
      return m[0] === m[0].toUpperCase() ? sustituto[0].toUpperCase() + sustituto.slice(1) : sustituto
    })
  }
  return t
}

/** Espacios y puntuación que quedan sueltos después de quitar algo. */
function recomponer(texto: string): string {
  return texto
    .replace(/\s+([,.;:!?)])/g, '$1')
    .replace(/([(¿¡])\s+/g, '$1')
    .replace(/,\s*,/g, ',')
    .replace(/\s+[–-]\s*([,.]|$)/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Para títulos, meta títulos y textos alternativos: una línea, sin frases. */
export function corregirTexto(texto: string): string {
  if (!texto) return texto
  const t = recomponer(errata(texto.replace(MARCA_9KM, ' ')))
  return t ? t[0].toUpperCase() + t.slice(1) : t
}

/**
 * Frases que no aportan nada a la ficha. Se mira la frase ENTERA, no un trozo:
 * «Puedes encontrar este kit en nuestra sección de minutería y aprovechar su
 * resistencia a la corrosión» también se va, porque lo que añade lo dice ya el
 * resto de la descripción, y quitar media frase deja otra peor.
 */
const RELLENO: RegExp[] = [
  // El enlace a la categoría como frase propia, en sus variantes.
  /^(puedes encontrar|encuentra|descubre)\b[^.!?]*\b(nuestra|nuestro)\s+(secci[oó]n|categor[ií]a|tienda|cat[aá]logo)\b/i,
  /^(puedes encontrar|encuentra)\b[^.!?]*\]\(\/categories\//i,
  // Coletillas sin un solo dato.
  /^¡?\s*(mejora|optimiza|lleva)\s+tus\s+(jornadas|capturas|salidas|d[ií]as)\b[^.!?]{0,80}[.!?]?$/i,
  /^¡?\s*no\s+(te\s+lo\s+pierdas|esperes\s+m[aá]s)\b/i,
]

function esRelleno(frase: string): boolean {
  const limpia = frase.replace(/\*\*/g, '').trim()
  return RELLENO.some((re) => re.test(limpia))
}

/**
 * Para la descripción (markdown). Quita la marca, corrige erratas y saca las
 * frases de relleno. Si quitarlas dejara la descripción vacía, se deja como
 * estaba: mejor relleno que nada.
 */
export function limpiarDescripcion(texto: string): string {
  if (!texto) return texto
  const corregido = errata(texto.replace(MARCA_9KM, ' '))
  const parrafos = corregido.split(/\n{2,}/).map((parrafo) => {
    const frases = parrafo.split(/(?<=[.!?])\s+(?=[¡¿A-ZÁÉÍÓÚÑ*[])/)
    return frases.filter((f) => !esRelleno(f)).join(' ')
  })
  const resultado = parrafos.map(recomponer).filter(Boolean).join('\n\n')
  if (!resultado) return recomponer(corregido)
  // Mayúscula inicial: quitar «de 9 km» al principio de una frase la puede dejar en minúscula.
  return pecesEnMinuscula(resultado).replace(
    /(^|[.!?]\s+)([a-záéíóúñ])/g,
    (_, antes: string, letra: string) => antes + letra.toUpperCase(),
  )
}

/**
 * «Ideal para la captura de Lucio»: la IA escribe los peces con mayúscula a la
 * inglesa. En castellano son nombres comunes. Solo en medio de la frase (tras
 * minúscula, cifra o coma); al principio de frase la mayúscula es la correcta.
 */
const PECES =
  /(?<=[a-záéíóúñ0-9,;:)] )(Black Bass|Lucioperca|Lucio|Lubina|Dorada|Sargo|Trucha|Perca|Carpa|Barbo|Boga|Herrera|Anjova|Caballa|Palomet[oó]n|Pargo|Dent[oó]n|Corvina|Calamar(?:es)?|Sepia|Jurel|Siluro|At[uú]n|Bonito|Llampuga|Serviola|Mero|Robalo|Lenguado|Rodaballo|Congrio|Mojarra|Chopa|Baila|Lisa|Salm[oó]n|Black-?bass)\b/g

function pecesEnMinuscula(texto: string): string {
  return texto.replace(PECES, (pez) => pez.toLowerCase().replace('black-bass', 'black bass'))
}

/** «1.000» (miles a la española), «0,30» y «0.30»: el mismo número. */
function numero(texto: string): number {
  const t = /^\d{1,3}(?:\.\d{3})+$/.test(texto) ? texto.replace(/\./g, '') : texto.replace(',', '.')
  return Number(t)
}

const UNIDAD = '(mm|cm|m|metros?|g|gr|gramos?|kg|lb|libras?|oz)'
const MEDIDA = new RegExp(`((?:\\d+(?:[.,]\\d+)?\\s*(?:-|–|/|a|y)\\s*)*\\d+(?:[.,]\\d+)?)\\s*${UNIDAD}\\b`, 'gi')

/**
 * Las medidas de `texto` cuyo número no aparece en `fuente`, tal como están
 * escritas («0,35 mm»). Es la red contra lo que la IA se inventa: el
 * 2026-12-09 puso «0,25-0,35 mm» en unos líderes cuyo título no da grosor.
 * Solo se miran números con unidad: «200 anzuelos» o «número 6» no son medidas
 * que se puedan inventar mal.
 */
export function medidasQueNoEstan(texto: string, fuente: string): string[] {
  // El número tal cual: «0,30» vale aunque la fuente lo dé sin unidad («Sedal 0.30 300m»).
  const conocidos = new Set((fuente.match(/\d+(?:[.,]\d+)*/g) ?? []).map(numero))
  // Y convertido, para «210cm» → «2,1 m» (lo hace también lib/ficha-tecnica.ts).
  const convertidos = new Set([...medidas(fuente)].map(([n, unidad]) => enBase(n, unidad)))
  const inventadas: string[] = []
  for (const [n, unidad, escrito] of medidas(texto)) {
    const medida = `${escrito} ${unidad}`
    if (conocidos.has(n) || convertidos.has(enBase(n, unidad)) || inventadas.includes(medida)) continue
    inventadas.push(medida)
  }
  return inventadas
}

/** Cada número con su unidad: «0,25-0,35 mm» da dos. */
function* medidas(texto: string): Generator<[number, string, string]> {
  for (const m of texto.matchAll(MEDIDA)) {
    const unidad = m[2].toLowerCase()
    for (const n of m[1].match(/\d+(?:[.,]\d+)*/g) ?? []) yield [numero(n), unidad, n]
  }
}

/** A milímetros o gramos, para comparar «2,1 m» con «210cm». */
function enBase(n: number, unidad: string): string {
  const u = unidad.replace(/s$/, '')
  const [dimension, factor] =
    u === 'mm'
      ? ['l', 1]
      : u === 'cm'
        ? ['l', 10]
        : u === 'm' || u === 'metro'
          ? ['l', 1000]
          : u === 'g' || u === 'gr' || u === 'gramo'
            ? ['p', 1]
            : u === 'kg'
              ? ['p', 1000]
              : [u, 1]
  return `${dimension}:${Math.round(n * Number(factor) * 1000) / 1000}`
}

const CANTIDAD = /(\d+)\s*(unidades|uds?|piezas|pzs|pcs)\b/gi
const TALLA_ANZUELO = /\b\d{1,2}\/0\b/g
/** Cada material, con la forma en que lo pueden dar los títulos de origen (a veces en inglés). */
const MATERIALES: [string, RegExp][] = [
  ['inoxidable', /inoxidable|stainless/i],
  ['carbono', /(?<!fluoro)carbono|(?<!fluoro)carbon\b/i],
  ['titanio', /titanio|titanium/i],
  ['tungsteno', /tungsteno|tungsten/i],
  ['aluminio', /aluminio|alumin(?:i)?um/i],
  ['grafito', /grafito|graphite/i],
  ['latón', /lat[oó]n|brass/i],
  ['kevlar', /kevlar/i],
  ['cerámica', /cer[aá]mic|ceramic/i],
  ['corcho', /corcho|\bcork/i],
]

/**
 * Todo dato comprobable de `texto` que `fuente` no respalda: medidas, unidades
 * del pack, tallas de anzuelo («6/0») y materiales. Medido el 2026-12-09 en
 * 181 fichas reescritas: 45 afirmaban algo así sin base, sobre todo «acero
 * inoxidable» en anzuelos (que suelen ser de acero al carbono) y packs de
 * «5 unidades» o «10 unidades» que el título no dice.
 */
export function datosInventados(texto: string, fuente: string): string[] {
  const inventados = medidasQueNoEstan(texto, fuente)
  const enteros = new Set(fuente.match(/\d+/g) ?? [])
  const anadir = (dato: string) => {
    if (!inventados.includes(dato)) inventados.push(dato)
  }
  for (const m of texto.matchAll(CANTIDAD)) if (!enteros.has(m[1])) anadir(`${m[1]} ${m[2]}`)
  for (const [talla] of texto.matchAll(TALLA_ANZUELO)) if (!fuente.includes(talla)) anadir(talla)
  for (const [nombre, re] of MATERIALES) if (re.test(texto) && !re.test(fuente)) anadir(nombre)
  return inventados
}
