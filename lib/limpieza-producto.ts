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
    const frases = parrafo.split(/(?<=[.!?])\s+(?=[¡¿A-ZÁÉÍÓÚÑ*\[])/)
    return frases.filter((f) => !esRelleno(f)).join(' ')
  })
  const resultado = parrafos.map(recomponer).filter(Boolean).join('\n\n')
  if (!resultado) return recomponer(corregido)
  // Mayúscula inicial: quitar «de 9 km» al principio de una frase la puede dejar en minúscula.
  return resultado.replace(/(^|[.!?]\s+)([a-záéíóúñ])/g, (_, antes: string, letra: string) => antes + letra.toUpperCase())
}
