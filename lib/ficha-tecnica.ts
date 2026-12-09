import type { Product } from '@/types'
import { unidadesDelTitulo } from '@/lib/comparativa-producto'

/**
 * La ficha técnica de verdad de un producto y cómo elegirlo.
 *
 * Hasta el 2026-12-09 la «Ficha técnica» enseñaba categoría, precio, nota y
 * ventas: nada que no estuviera ya arriba. Las medidas que el comprador busca
 * (gramos, metros, libras, numeración, ratio…) estaban, pero solo dentro del
 * título. Aquí se leen, se ponen en su sitio con su nombre, y se explica qué
 * significa cada una para pescar: eso no lo tiene la tienda de origen y es lo
 * que una ficha de afiliado necesita para valer algo por sí misma.
 *
 * Todo sale del TÍTULO (y la categoría): la descripción la escribió una IA y
 * nombra medidas de otros productos («compatible con líneas de 0,20 a 0,40»).
 * Si algo no se puede leer con seguridad, no se pone.
 *
 * Las orientaciones de «cómo elegir» son las de manual de pesca en España,
 * redactadas como orientación («como referencia») y nunca como promesa del
 * producto: no se dice que ESTE carrete aguante 10 kg, se dice para qué sirve
 * un freno de 10 kg.
 */

export interface Medida {
  clave: string
  etiqueta: string
  valor: string
}

/** Un trozo de texto, con enlace o sin él. */
export type Trozo = string | { texto: string; href: string }

export interface Consejo {
  titulo: string
  texto: Trozo[]
}

/* ------------------------------------------------------------------------ */
/* Lectura de medidas                                                        */
/* ------------------------------------------------------------------------ */

function sinTildes(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
}

const NUM = String.raw`(\d+(?:[.,]\d+)?)`
const SEP = String.raw`\s*(?:-|–|~|\sa\s)\s*`

const aNumero = (s: string) => parseFloat(s.replace(',', '.'))

/** «3,5» y no «3.5»; sin decimales de más. */
export function numeroEs(n: number): string {
  return (Math.round(n * 100) / 100).toString().replace('.', ',')
}

/**
 * Todos los valores de una unidad: sueltos («8 g»), en lista («3,5 g, 8 g y
 * 17 g») o en rango («7-80 g», «7g-80g», «de 5 a 20 g»). `unidad` es una
 * expresión regular sin grupos de captura.
 */
function valores(texto: string, unidad: string): number[] {
  const t = sinTildes(texto)
  const encontrados: number[] = []
  // Rangos con la unidad solo al final: «3,5-17 g».
  for (const m of t.matchAll(new RegExp(String.raw`(?<![\d.,])${NUM}${SEP}${NUM}\s*(?:${unidad})(?![a-z])`, 'g'))) {
    encontrados.push(aNumero(m[1]), aNumero(m[2]))
  }
  // Sueltos (también los dos extremos de «7g-80g»).
  for (const m of t.matchAll(new RegExp(String.raw`(?<![\d.,])${NUM}\s*(?:${unidad})(?![a-z])`, 'g'))) {
    encontrados.push(aNumero(m[1]))
  }
  return [...new Set(encontrados)].filter((n) => n > 0).sort((a, b) => a - b)
}

function formatear(ns: number[], unidad: string): string {
  if (ns.length === 1) return `${numeroEs(ns[0])} ${unidad}`
  if (ns.length <= 5) return `${ns.map(numeroEs).join(' · ')} ${unidad}`
  return `${numeroEs(ns[0])} – ${numeroEs(ns[ns.length - 1])} ${unidad}`
}

/**
 * El orden importa: «acero carbono» es el de los anzuelos y «carbono» a secas
 * en una caña es fibra. Se mira primero lo más concreto.
 */
const MATERIALES: [RegExp, string][] = [
  [/fibra de carbono|carbon fiber|grafito/, 'Fibra de carbono'],
  [/acero (?:al |de )?(?:alto )?carbono|alto carbono|high carbon/, 'Acero al carbono'],
  [/acero inoxidable|inoxidable|stainless/, 'Acero inoxidable'],
  [/tungsteno|tungsten/, 'Tungsteno'],
  [/titanio/, 'Titanio'],
  [/aluminio/, 'Aluminio'],
  [/fluorocarbono|fluorocarbon/, 'Fluorocarbono'],
  [/\bnylon\b|\bnailon\b|monofilamento/, 'Nailon'],
  [/\bplomo\b/, 'Plomo'],
  [/silicona|\btpe\b|\btpr\b/, 'Vinilo (TPE / silicona)'],
  [/\beva\b/, 'EVA'],
]

/**
 * Las medidas de un producto, en el orden en que se leen en una ficha.
 * La etiqueta depende de la categoría: «kg» es resistencia en una línea,
 * freno en un carrete y capacidad en una báscula.
 */
export function medidasDelProducto(p: Pick<Product, 'title' | 'typeFishing' | 'subcategory'>): Medida[] {
  const cat = String(p.typeFishing)
  const titulo = p.title
  const t = sinTildes(titulo)
  const medidas: Medida[] = []
  const poner = (clave: string, etiqueta: string, valor: string | null) => {
    if (valor && !medidas.some((m) => m.clave === clave)) medidas.push({ clave, etiqueta, valor })
  }

  // Peso: gramos («kg» no entra: la g va pegada al número).
  const gramos = valores(titulo, String.raw`g|gr|grs|gramos`).filter((g) => g <= 2000)
  // En una caña el peso de lance es un margen («10-40 g»), no dos variantes.
  if (gramos.length >= 2 && cat === 'canas')
    poner('peso', 'Peso de lance', `${numeroEs(gramos[0])} – ${numeroEs(gramos[gramos.length - 1])} g`)
  else if (gramos.length) poner('peso', cat === 'canas' ? 'Peso de lance' : 'Peso', formatear(gramos, 'g'))

  // Longitud: metros (no «mm», no «cm», no «km»).
  const metros = valores(titulo, String.raw`m|mts|metros`)
  const cms = valores(titulo, String.raw`cm`)
  if (cat === 'lineas' && metros.length) poner('bobina', 'Longitud de bobina', formatear(metros, 'm'))
  else if (cat === 'canas') {
    const largos = [
      ...metros.filter((m) => m >= 1 && m <= 6),
      ...cms.filter((c) => c >= 100 && c <= 600).map((c) => c / 100),
    ]
    if (largos.length)
      poner(
        'longitud',
        'Longitud',
        formatear(
          [...new Set(largos)].sort((a, b) => a - b),
          'm',
        ),
      )
  } else if (metros.length && cat !== 'senuelos') poner('longitud', 'Longitud', formatear(metros, 'm'))
  if (cms.length && cat !== 'canas')
    poner('tamano', cat === 'senuelos' ? 'Tamaño del señuelo' : 'Tamaño', formatear(cms, 'cm'))

  // Diámetro de línea; fuera de las líneas, el mm es tamaño (anillas, perlas,
  // señuelos: «60 mm 90 mm»).
  const mm = valores(titulo, String.raw`mm`)
  if (cat === 'lineas') {
    const diam = mm.filter((d) => d > 0.04 && d < 2)
    if (diam.length) poner('diametro', 'Diámetro', formatear(diam, 'mm'))
  } else if (cat === 'senuelos' && !cms.length) {
    const largos = mm.filter((d) => d >= 20 && d <= 400).map((d) => d / 10)
    if (largos.length) poner('tamano', 'Tamaño del señuelo', formatear(largos, 'cm'))
  } else if (['minuteria', 'anzuelos', 'plomos', 'herramientas'].includes(cat)) {
    const piezas = mm.filter((d) => d >= 1 && d <= 300)
    if (piezas.length) poner('tamano', 'Tamaño', formatear(piezas, 'mm'))
  }

  // Grosor PE del trenzado: «PE 1.5», «PE0.8-PE4».
  if (cat === 'lineas') {
    const pe = [...t.matchAll(/\bpe\s*#?\s*(\d+(?:[.,]\d+)?)/g)]
      .map((m) => aNumero(m[1]))
      .filter((n) => n > 0 && n <= 12)
    if (pe.length)
      poner(
        'pe',
        'Grosor PE',
        `PE ${formatear(
          [...new Set(pe)].sort((a, b) => a - b),
          '',
        ).trim()}`,
      )
    const hebras = t.match(/\b(\d{1,2})\s*(?:hebras|strands|hilos)\b/) ?? t.match(/\bx\s?(4|8|9|12)\b/)
    if (hebras) poner('hebras', 'Hebras', hebras[1])
  }

  // Resistencia y freno.
  const libras = valores(titulo, String.raw`lb|lbs|libras`)
  const kilos = valores(titulo, String.raw`kg|kgs`)
  if (cat === 'carretes') {
    if (kilos.length) poner('freno', 'Freno máximo', formatear(kilos, 'kg'))
  } else if (cat === 'herramientas') {
    if (kilos.length) poner('capacidad', 'Capacidad', formatear(kilos, 'kg'))
  } else if (libras.length || kilos.length) {
    poner(
      'resistencia',
      'Resistencia',
      [libras.length ? formatear(libras, 'lb') : '', kilos.length ? formatear(kilos, 'kg') : '']
        .filter(Boolean)
        .join(' / '),
    )
  }

  // Carretes: tamaño (serie 1000-10000), ratio y rodamientos.
  if (cat === 'carretes') {
    const series = [
      ...t.matchAll(/(?<![\d.,])(\d{3,5})(?:\s*[-–]\s*(\d{3,5}))?(?!\s*(?:m|g|mm|kg|lb|cm|mah)\b)(?![\d.,])/g),
    ]
      .flatMap((m) => [m[1], m[2]])
      .filter(Boolean)
      .map(Number)
      .filter((n) => n >= 500 && n <= 20000 && n % 500 === 0)
    if (series.length)
      poner(
        'serie',
        'Tamaño (serie)',
        formatear(
          [...new Set(series)].sort((a, b) => a - b),
          '',
        ).trim(),
      )
    const ratio = t.match(/(\d+(?:[.,]\d)?)\s*:\s*1\b/)
    if (ratio) poner('ratio', 'Relación de recogida', `${numeroEs(aNumero(ratio[1]))}:1`)
    const bb = t.match(/(\d{1,2})\s*\+\s*(\d)\s*(?:bb|rodamientos)/) ?? t.match(/(\d{1,2})\s*(?:bb|rodamientos)\b/)
    if (bb) poner('rodamientos', 'Rodamientos', bb[2] ? `${bb[1]} + ${bb[2]}` : bb[1])
  }

  // Cañas: tramos y potencia.
  if (cat === 'canas') {
    const tramos = t.match(/(\d)\s*(?:tramos|secciones|piezas)\b/)
    if (tramos) poner('tramos', 'Tramos', tramos[1])
    if (/telescop/.test(t)) poner('montaje', 'Montaje', 'Telescópica')
    if (/ultraliger|\bul\b/.test(t)) poner('potencia', 'Potencia', 'Ultraligera')
  }

  // Anzuelos: numeración («nº 6», «#2», «2/0», «tamaño 1-10»).
  if (cat === 'anzuelos') {
    const barra = [...t.matchAll(/\b(\d{1,2})\s*\/\s*0\b/g)].map((m) => `${m[1]}/0`)
    const simples = [
      ...t.matchAll(/(?:n[º°o]\.?\s*|#\s*|tamano\s+|talla\s+)(\d{1,2})(?:\s*[-–]\s*#?\s*(\d{1,2}))?(?!\s*\/)/g),
    ].flatMap((m) => [m[1], m[2]].filter(Boolean))
    const nums = [...new Set([...barra, ...simples])]
    if (nums.length) poner('numeracion', 'Numeración', nums.slice(0, 8).join(' · '))
  }

  const unidades = unidadesDelTitulo(titulo)
  if (unidades) poner('unidades', unidades.unidad === 'par' ? 'Pares' : 'Unidades', String(unidades.cantidad))

  const pulgadas = valores(titulo, String.raw`"|''|pulgadas|inch`)
  if (pulgadas.length && cat === 'electronica') poner('pantalla', 'Pantalla', formatear(pulgadas, 'pulgadas'))

  const material = MATERIALES.find(([re]) => re.test(t))
  if (material) poner('material', 'Material', material[1])
  // «Carbono» a secas: fibra en cañas y carretes, acero en anzuelos.
  else if (/\bcarbono\b|\bcarbon\b/.test(t))
    poner('material', 'Material', cat === 'anzuelos' ? 'Acero al carbono' : 'Fibra de carbono')

  // «agua salada y dulce», «agua dulce/salada», «freshwater saltwater»…
  const salada = /\bsalada\b|saltwater/.test(t)
  const dulce = /\bdulce\b|freshwater/.test(t) && /agua|freshwater/.test(t)
  if (salada && dulce) poner('agua', 'Agua', 'Dulce y salada')
  else if (salada) poner('agua', 'Agua', 'Salada')
  else if (dulce) poner('agua', 'Agua', 'Dulce')

  return medidas
}

/* ------------------------------------------------------------------------ */
/* Cómo elegirlo                                                             */
/* ------------------------------------------------------------------------ */

const esp = (id: string, texto: string): Trozo => ({ texto, href: `/especies/${id}` })
const nudo = (id: string, texto: string): Trozo => ({ texto, href: `/nudos/${id}` })

function numerosDe(medidas: Medida[], clave: string): number[] {
  const m = medidas.find((x) => x.clave === clave)
  if (!m) return []
  return [...m.valor.matchAll(/\d+(?:,\d+)?/g)].map((x) => aNumero(x[0]))
}

/** ¿Algún valor cae en [desde, hasta)? */
const en = (ns: number[], desde: number, hasta: number) => ns.some((n) => n >= desde && n < hasta)

function consejosDePeso(gramos: number[], sub: string): Consejo[] {
  if (!gramos.length) return []
  const texto: Trozo[] = []
  if (gramos.length > 1) texto.push('Viene en varios pesos; como referencia: ')
  if (en(gramos, 0, 5)) {
    texto.push(
      'hasta 5 g es ultraligero, con caña de 1-7 g y trenzado fino, para ',
      esp('black-bass', 'black bass'),
      ', ',
      esp('trucha-comun', 'trucha'),
      ' o pesca fina en puertos. ',
    )
  }
  if (en(gramos, 5, 15)) {
    texto.push(
      'De 5 a 15 g es spinning ligero desde orilla: ',
      esp('lubina', 'lubina'),
      ', ',
      esp('lucio', 'lucio'),
      ' o ',
      esp('black-bass', 'black bass'),
      ' con caña de 5-25 g. ',
    )
  }
  if (en(gramos, 15, 40)) {
    texto.push(
      'De 15 a 40 g es spinning de mar para lanzar lejos con viento o corriente: ',
      esp('lubina', 'lubina'),
      ', ',
      esp('anjova', 'anjova'),
      ', ',
      esp('caballa', 'caballa'),
      ' o ',
      esp('palometon', 'palometón'),
      '. ',
    )
  }
  if (en(gramos, 40, 100)) {
    texto.push(
      'De 40 a 100 g es jigging ligero desde barco o kayak, a 20-60 m, para ',
      esp('pargos', 'pargo'),
      ', ',
      esp('denton', 'dentón'),
      ' o ',
      esp('lechas', 'lecha'),
      '. ',
    )
  }
  if (en(gramos, 100, 2001)) {
    texto.push('Por encima de 100 g es jigging vertical en profundidad o con mucha corriente. ')
  }
  if (sub === 'superficie')
    texto.push('En superficie, el peso sobre todo da distancia de lance: el señuelo trabaja arriba igual.')
  return texto.length ? [{ titulo: 'Qué peso elegir', texto }] : []
}

function consejosDeSenuelo(medidas: Medida[], sub: string, t: string): Consejo[] {
  const consejos: Consejo[] = []
  if (sub === 'vinilos') {
    consejos.push({
      titulo: 'Cómo se monta',
      texto: [
        'El vinilo no lleva peso ni anzuelo propio (salvo que venga armado): se monta en una cabeza plomada para peinar el fondo a tirones, o en un anzuelo offset con plomo bala, en ',
        nudo('montaje-texas', 'montaje texas'),
        ', para meterlo entre piedras y hierbas. Los de cola de pala vibran solos con una recogida lenta y constante; los de cola fina necesitan que se les dé vida con la caña.',
      ],
    })
  }
  if (sub === 'duros') {
    consejos.push({
      titulo: 'Cómo se pesca',
      texto: [
        'Los duros nadan solos al recoger. La paleta marca la profundidad: corta o sin paleta, poca agua; larga, más hondo. Un minnow o jerkbait se pesca a tirones con pausas: el pez suele atacar en la pausa. Átalo con ',
        nudo('nudo-rapala', 'nudo Rapala'),
        ' o con una grapa pequeña, para que nade suelto.',
      ],
    })
  }
  if (sub === 'cucharillas' || /cucharill|cuchara|spinner|spoon/.test(t)) {
    consejos.push({
      titulo: 'Cómo se pesca',
      texto: [
        'Atraen por destello y vibración. En río, cucharillas pequeñas (2-5 g) para ',
        esp('trucha-comun', 'trucha'),
        ', ',
        esp('perca-sol', 'perca'),
        ' o ',
        esp('black-bass', 'black bass'),
        ', recogiendo lo justo para que la pala gire. Las ondulantes, más pesadas, lanzan lejos en mar para ',
        esp('caballa', 'caballa'),
        ', ',
        esp('jurel', 'jurel'),
        ' o ',
        esp('anjova', 'anjova'),
        '. Las giratorias retuercen la línea: pon un emerillón delante.',
      ],
    })
  }
  if (sub === 'superficie' || /topwater|popper|stickbait|paseante|walking/.test(t)) {
    consejos.push({
      titulo: 'Cuándo se pesca',
      texto: [
        'En superficie, al amanecer y al atardecer o con el agua en calma, cuando los depredadores cazan arriba. El popper salpica a tirones cortos; el stickbait o paseante se mueve en zigzag con toques de puntera. Para ',
        esp('lubina', 'lubina'),
        ', ',
        esp('anjova', 'anjova'),
        ', ',
        esp('palometon', 'palometón'),
        ' o ',
        esp('black-bass', 'black bass'),
        '. Consulta las ',
        { texto: 'mejores horas para pescar', href: '/mejores-horas' },
        ' de tu zona.',
      ],
    })
  }
  if (/jibione|potera|egi\b|squid|calamar|sepia/.test(t)) {
    consejos.push({
      titulo: 'Para cefalópodos',
      texto: [
        'Las jibioneras y poteras se pescan dejándolas caer y dando tirones suaves: el ',
        esp('calamares', 'calamar'),
        ' y la ',
        esp('sepia', 'sepia'),
        ' las abrazan en la caída. Mejor de noche o con poca luz, con trenzado fino.',
      ],
    })
  }
  const cm = numerosDe(medidas, 'tamano')
  if (cm.length) {
    const texto: Trozo[] = ['Como referencia: ']
    if (en(cm, 0, 7))
      texto.push(
        'hasta 6 cm es pesca fina o de agua dulce, para ',
        esp('trucha-comun', 'trucha'),
        ', ',
        esp('perca-sol', 'perca'),
        ' o peces pequeños de puerto; ',
      )
    if (en(cm, 7, 13))
      texto.push(
        'de 7 a 12 cm es la talla más usada para ',
        esp('lubina', 'lubina'),
        ' y ',
        esp('black-bass', 'black bass'),
        '; ',
      )
    if (en(cm, 13, 41))
      texto.push(
        'de 13 cm en adelante, para depredadores grandes: ',
        esp('lucio', 'lucio'),
        ', ',
        esp('siluro', 'siluro'),
        ', lubinas grandes o ',
        esp('atun', 'atún'),
        '; ',
      )
    texto.push('con el pez desganado o el agua clara, mejor bajar de talla.')
    consejos.push({ titulo: 'Qué tamaño elegir', texto })
  }
  consejos.push(...consejosDePeso(numerosDe(medidas, 'peso'), sub))
  return consejos
}

function consejosDePlomo(gramos: number[], sub: string, t: string): Consejo[] {
  const consejos: Consejo[] = []
  // El consejo de surfcasting, solo con pesos de surfcasting: unos plomos de
  // 0,5 g «de fondo» son para lastrar un vinilo, no para la playa.
  const deSurf =
    /piramid|pyramid|garra|grip|surf/.test(t) || (sub === 'fondo' && (!gramos.length || Math.max(...gramos) >= 40))
  if (sub === 'fondo' && !deSurf) {
    consejos.push({
      titulo: 'Qué peso elegir',
      texto: [
        'Pesos ligeros, de menos de 40 g: para pescar a fondo en río, embalse o puerto, o para lastrar un bajo o un vinilo. Con mar movido en la playa se quedan cortos. Busca el más ligero que te deje notar el fondo.',
      ],
    })
  }
  if (deSurf) {
    const texto: Trozo[] = ['En surfcasting el plomo se elige por el mar, no por la caña: ']
    texto.push(en(gramos, 0, 80) ? 'por debajo de 80 g, para mar en calma, estuarios o desde espigón; ' : '')
    texto.push(en(gramos, 80, 130) || !gramos.length ? 'de 80 a 125 g, lo más usado en playa; ' : '')
    texto.push(en(gramos, 130, 1000) ? 'de 150 g en adelante, con mar de fondo o corriente fuerte; ' : '')
    texto.push(
      'comprueba que no supere el peso de lance de tu caña. Los de garra o pirámide agarran en arena y no los arrastra la resaca. Para ',
      esp('dorada', 'dorada'),
      ', ',
      esp('sargo', 'sargo'),
      ' o ',
      esp('herrera', 'herrera'),
      ' desde playa.',
    )
    consejos.push({ titulo: 'Qué peso elegir', texto: texto.filter(Boolean) })
  }
  if (sub === 'jig' || /cabeza|jighead|jig head/.test(t)) {
    consejos.push({
      titulo: 'Cabeza y vinilo',
      texto: [
        'Como referencia: 3-7 g para vinilos de 5-8 cm en poca agua o río; 10-20 g para vinilos de 10-12 cm, más fondo o corriente; más de 20 g, desde barco. Busca la cabeza más ligera que te deje tocar fondo: el vinilo nada más natural. Para ',
        esp('lubina', 'lubina'),
        ', ',
        esp('lucioperca', 'lucioperca'),
        ' o ',
        esp('black-bass', 'black bass'),
        '. Montaje sin plomo a la vista: ',
        nudo('montaje-texas', 'montaje texas'),
        '.',
      ],
    })
  }
  if (/\bbala\b|bullet|texas/.test(t)) {
    consejos.push({
      titulo: 'Cómo se usa',
      texto: [
        'El plomo bala va delante del vinilo, enhebrado en la línea: con su punta, el montaje pasa entre hierbas y piedras sin engancharse. Es la base del ',
        nudo('montaje-texas', 'montaje texas'),
        ', el de ',
        esp('black-bass', 'black bass'),
        ' en embalse, y también vale para ',
        esp('lubina', 'lubina'),
        ' en fondos de roca.',
      ],
    })
  }
  if (/oliva|corrediz/.test(t)) {
    consejos.push({
      titulo: 'Cómo se usa',
      texto: [
        'La oliva corre por la línea: el pez tira del cebo sin notar el peso. Se monta con una perla y un emerillón que la paran: ',
        nudo('montaje-plomo-corredizo', 'montaje de plomo corredizo'),
        '.',
      ],
    })
  }
  if (/carolina/.test(t)) {
    consejos.push({
      titulo: 'Montaje carolina',
      texto: [
        'En el carolina rig el plomo corre por la línea madre hasta un emerillón, y del emerillón sale un bajo largo con el vinilo: el plomo rastrea el fondo y el vinilo nada suelto detrás, más despacio. Para ',
        esp('black-bass', 'black bass'),
        ' en embalse y ',
        esp('lubina', 'lubina'),
        ' en fondos de arena.',
      ],
    })
  }
  if (/drop ?shot|\bdrop\b|lagrima|teardrop/.test(t)) {
    consejos.push({
      titulo: 'Cómo se usa',
      texto: [
        'En drop shot el plomo va abajo y el anzuelo por encima: el vinilo queda a una altura fija del fondo. Para ',
        esp('black-bass', 'black bass'),
        ' y ',
        esp('lucioperca', 'lucioperca'),
        '.',
      ],
    })
  }
  if (/trolling|curric/.test(t)) {
    consejos.push({
      titulo: 'Al curricán',
      texto: [
        'En curricán el plomo va entre la línea madre y el bajo para que el señuelo nade más hondo sin cambiarlo. Más peso, más hondo; más velocidad del barco, menos. Para ',
        esp('bonito', 'bonito'),
        ', ',
        esp('llampuga', 'llampuga'),
        ' o ',
        esp('lubina', 'lubina'),
        ' al curricán costero.',
      ],
    })
  }
  if (/esmerill|emerill|giratori|swivel|barril/.test(t)) {
    consejos.push({
      titulo: 'Con emerillón',
      texto: ['Con el emerillón incorporado, la línea no se retuerce aunque el cebo o el señuelo giren al recoger.'],
    })
  }
  if (/tungsten/.test(t)) {
    consejos.push({
      titulo: 'Por qué tungsteno',
      texto: [
        'Es más denso que el plomo: mismo peso en menos volumen, así que se enreda menos y transmite mejor el fondo. Cuesta más.',
      ],
    })
  }
  return consejos
}

function consejosDeLinea(medidas: Medida[], sub: string): Consejo[] {
  const consejos: Consejo[] = []
  const diam = numerosDe(medidas, 'diametro')
  const pe = numerosDe(medidas, 'pe')
  const bobina = numerosDe(medidas, 'bobina')
  if (sub === 'trenzado') {
    const texto: Trozo[] = ['Como referencia: ']
    if (!pe.length && !diam.length)
      texto.push(
        'PE 0,4-0,8 (unos 0,10-0,14 mm) para spinning ligero y eging; PE 1-1,5 (0,16-0,20 mm) para spinning de mar; PE 2-3 (0,23-0,28 mm) para jigging y curricán ligero. ',
      )
    else {
      if (en(pe, 0, 1) || en(diam, 0, 0.15))
        texto.push(
          'el trenzado fino (hasta PE 0,8 o 0,14 mm) es para spinning ligero, eging de ',
          esp('calamares', 'calamar'),
          ' y ',
          esp('sepia', 'sepia'),
          ', o río. ',
        )
      if (en(pe, 1, 2) || en(diam, 0.15, 0.22))
        texto.push(
          'PE 1-1,5 (0,16-0,20 mm) es el de spinning de mar, para ',
          esp('lubina', 'lubina'),
          ' y ',
          esp('anjova', 'anjova'),
          '. ',
        )
      if (en(pe, 2, 13) || en(diam, 0.22, 2))
        texto.push('De PE 2 en adelante (0,23 mm o más) es para jigging, curricán y peces grandes. ')
    }
    texto.push(
      'El trenzado no estira y se ve en el agua: se termina con un bajo de fluorocarbono de 0,25-0,40 mm unido con ',
      nudo('nudo-fg', 'nudo FG'),
      ' o ',
      nudo('nudo-albright', 'Albright'),
      '.',
    )
    consejos.push({ titulo: 'Qué grosor elegir', texto })
    const hebras = medidas.find((m) => m.clave === 'hebras')?.valor
    if (hebras) {
      consejos.push({
        titulo: `Por qué ${hebras} hebras`,
        texto: [
          Number(hebras) >= 8
            ? 'Con 8 hebras o más la línea es más redonda y suave: lanza más lejos y hace menos ruido en las anillas.'
            : 'Con 4 hebras la línea es algo más áspera, pero aguanta mejor el roce con piedras y conchas.',
        ],
      })
    }
  }
  if (sub === 'monofilamento') {
    const texto: Trozo[] = ['Como referencia: ']
    texto.push(en(diam, 0, 0.26) || !diam.length ? '0,18-0,25 mm para spinning, flotador y pesca ligera; ' : '')
    texto.push(en(diam, 0.26, 0.4) || !diam.length ? '0,28-0,35 mm como línea principal de surfcasting; ' : '')
    texto.push(
      en(diam, 0.4, 2) || !diam.length
        ? '0,40-0,60 mm para la punta de choque del surfcasting, que aguanta el tirón del lance con plomos de 100 g o más. '
        : '',
    )
    texto.push(
      'El nailon estira: perdona los tirones de un pez grande y de una ',
      esp('dorada', 'dorada'),
      ' que da cabezazos. Para atarlo al anzuelo, ',
      nudo('nudo-palomar', 'nudo palomar'),
      '.',
    )
    consejos.push({ titulo: 'Qué grosor elegir', texto: texto.filter(Boolean) })
  }
  if (sub === 'fluorocarbono') {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'El fluorocarbono casi no se ve bajo el agua y aguanta mejor el roce que el nailon: se usa sobre todo como bajo. Como referencia, 0,20-0,30 mm para spinning y aguas claras; 0,35-0,50 mm para jigging y fondos de roca. Se une al trenzado con ',
        nudo('nudo-fg', 'nudo FG'),
        ' y al señuelo con ',
        nudo('nudo-rapala', 'nudo Rapala'),
        ', que deja el señuelo nadar suelto.',
      ],
    })
  }
  if (bobina.length) {
    const max = Math.max(...bobina)
    consejos.push({
      titulo: 'Cuánta línea',
      texto: [
        max <= 150
          ? 'Hasta 150 m basta para un carrete de spinning ligero.'
          : max <= 300
            ? 'Unos 300 m llenan un carrete de spinning de mar con sobra para un pez que corra.'
            : 'Con 500 m o más hay para llenar varias bobinas o un carrete de surfcasting.',
      ],
    })
  }
  return consejos
}

function consejosDeCana(medidas: Medida[], sub: string): Consejo[] {
  const consejos: Consejo[] = []
  const largo = numerosDe(medidas, 'longitud')
  if (largo.length) {
    const texto: Trozo[] = ['Como referencia: ']
    if (en(largo, 0, 2))
      texto.push('menos de 2 m va bien en kayak, barco o río estrecho, donde no hace falta lanzar lejos; ')
    if (en(largo, 2, 2.75))
      texto.push(
        'de 2,1 a 2,7 m es la caña de spinning todoterreno, para ',
        esp('lubina', 'lubina'),
        ' desde roca o ',
        esp('black-bass', 'black bass'),
        ' en embalse; ',
      )
    if (en(largo, 2.75, 3.5)) texto.push('de 2,7 a 3,3 m da lances largos desde playa o escollera; ')
    if (en(largo, 3.5, 7))
      texto.push(
        'de 3,6 m en adelante es de surfcasting, para lanzar el plomo más allá de la rompiente a por ',
        esp('dorada', 'dorada'),
        ' y ',
        esp('sargo', 'sargo'),
        '; ',
      )
    texto.push('cuanto más larga, más lance y menos precisión.')
    consejos.push({ titulo: 'Qué longitud elegir', texto })
  } else {
    consejos.push({
      titulo: 'Qué longitud elegir',
      texto: [
        'Como referencia: menos de 2 m, kayak, barco o río estrecho; de 2,1 a 2,7 m, el spinning todoterreno para ',
        esp('lubina', 'lubina'),
        ' o ',
        esp('black-bass', 'black bass'),
        '; de 2,7 a 3,3 m, lances largos desde playa o escollera; de 3,6 m en adelante, surfcasting. Cuanto más larga, más lance y menos precisión.',
      ],
    })
  }
  const lance = numerosDe(medidas, 'peso')
  if (lance.length >= 2 && medidas.some((m) => m.clave === 'peso' && m.valor.includes('–'))) {
    consejos.push({
      titulo: 'Peso de lance',
      texto: [
        `Lanza con comodidad señuelos o plomos de ${numeroEs(lance[0])} a ${numeroEs(lance[lance.length - 1])} g. Fuera de ese margen, o no carga (por debajo) o se fuerza (por encima).`,
      ],
    })
  }
  if (sub === 'telescopicas' || medidas.some((m) => m.valor === 'Telescópica')) {
    consejos.push({
      titulo: 'Telescópica',
      texto: [
        'Plegada cabe en el maletero o en una mochila. A cambio, transmite algo menos que una caña de enchufe: es la caña para llevar siempre encima.',
      ],
    })
  }
  if (sub === 'baitcasting') {
    consejos.push({
      titulo: 'Baitcasting',
      texto: [
        'Lleva el carrete encima de la caña: da más precisión al lanzar y más control con peces de tirón, sobre todo ',
        esp('black-bass', 'black bass'),
        ' y ',
        esp('lucio', 'lucio'),
        '. Pide carrete de perfil bajo.',
      ],
    })
  }
  return consejos
}

function consejosDeCarrete(medidas: Medida[], sub: string): Consejo[] {
  const consejos: Consejo[] = []
  const serie = numerosDe(medidas, 'serie')
  if (serie.length) {
    const texto: Trozo[] = ['Como referencia: ']
    if (en(serie, 0, 2500)) texto.push('1000-2000 es ultraligero, eging o río; ')
    if (en(serie, 2500, 4000))
      texto.push('2500-3000 es el spinning de uso general, el de la ', esp('lubina', 'lubina'), '; ')
    if (en(serie, 4000, 6000)) texto.push('4000-5000 es spinning pesado y jigging ligero; ')
    if (en(serie, 6000, 20001)) texto.push('de 6000 en adelante, surfcasting y jigging pesado; ')
    texto.push('el tamaño debe ir con la caña: un carrete grande en una caña ligera desequilibra el equipo.')
    consejos.push({ titulo: 'Qué tamaño elegir', texto })
  } else if (sub !== 'baitcasting') {
    consejos.push({
      titulo: 'Qué tamaño elegir',
      texto: [
        'El título no dice la serie; como referencia: 1000-2000 es ultraligero, eging o río; 2500-3000, el spinning de uso general, el de la ',
        esp('lubina', 'lubina'),
        '; 4000-5000, spinning pesado y jigging ligero; de 6000 en adelante, surfcasting. Que vaya con la caña: un carrete grande en una caña ligera desequilibra el equipo.',
      ],
    })
  }
  const ratio = numerosDe(medidas, 'ratio')
  if (ratio.length) {
    const r = ratio[0]
    consejos.push({
      titulo: 'Relación de recogida',
      texto: [
        r >= 6.5
          ? `${numeroEs(r)}:1 es una relación alta: recoge mucha línea por vuelta, para señuelos rápidos, jigs y superficie.`
          : r <= 5
            ? `${numeroEs(r)}:1 es una relación baja: recoge menos por vuelta pero con más fuerza, para sacar peces pesados y para pesca a fondo.`
            : `${numeroEs(r)}:1 es una relación media, la de uso general: ni muy rápida ni muy lenta, vale para casi todo el spinning.`,
      ],
    })
  }
  const freno = numerosDe(medidas, 'freno')
  if (freno.length) {
    const f = Math.max(...freno)
    consejos.push({
      titulo: 'Freno',
      texto: [
        `Un freno de ${numeroEs(f)} kg ${f <= 6 ? 'es de spinning ligero: de sobra para lubina y black bass si se regula bien' : f <= 12 ? 'cubre el spinning de mar y el jigging ligero' : 'es de jigging y surfcasting'}. En pesca se trabaja con el freno a un tercio de la resistencia de la línea, no al máximo.`,
      ],
    })
  }
  if (sub === 'baitcasting') {
    consejos.push({
      titulo: 'Baitcasting',
      texto: [
        'Precisión y control, pero pide práctica: con el freno magnético bien ajustado se evitan las «pelucas». Los BFS están pensados para señuelos ligeros, de 2 a 7 g.',
      ],
    })
  }
  return consejos
}

function consejosDeAnzuelo(medidas: Medida[], sub: string, t: string): Consejo[] {
  const consejos: Consejo[] = [
    {
      titulo: 'Qué número elegir',
      texto: [
        'En anzuelos, cuanto más alto el número, más pequeño: como referencia, nº 12-16 para pesca fina (',
        esp('boga-rio', 'boga'),
        ', lisas); nº 6-10 para ',
        esp('sargo', 'sargo'),
        ' y ',
        esp('herrera', 'herrera'),
        '; nº 1-4 para ',
        esp('dorada', 'dorada'),
        ' y ',
        esp('lubina', 'lubina'),
        ' con cebo; de 1/0 a 4/0 para cebo vivo y peces grandes. El anzuelo se elige por la boca del pez y el tamaño del cebo.',
      ],
    },
  ]
  if (sub === 'triples' || /triple/.test(t)) {
    consejos.push({
      titulo: 'Triples',
      texto: [
        'Son los de los señuelos duros. Cambiar los de serie por unos de alto carbono mejora la clavada; en mar, que sean resistentes a la corrosión.',
      ],
    })
  }
  if (/circular|circle/.test(t)) {
    consejos.push({
      titulo: 'Circulares',
      texto: [
        'Clavan solos en la comisura al tensar la línea, sin dar tirón: el pez se traga menos el anzuelo, lo que va mejor para soltarlo.',
      ],
    })
  }
  if (/carpa|pelo|hair/.test(t)) {
    consejos.push({
      titulo: 'Para carpa',
      texto: [
        'Se montan al pelo: el cebo va en un hilo aparte y el anzuelo queda libre para clavar. ',
        nudo('montaje-al-pelo', 'Cómo se hace el montaje al pelo'),
        '. Para ',
        esp('carpa', 'carpa'),
        ' y ',
        esp('barbo', 'barbo'),
        '.',
      ],
    })
  }
  if (/offset|gusano|worm/.test(t)) {
    consejos.push({
      titulo: 'Para vinilos',
      texto: [
        'La pata acodada (offset) esconde la punta dentro del vinilo, que pasa entre hierbas y piedras sin engancharse: ',
        nudo('montaje-texas', 'montaje texas'),
        '.',
      ],
    })
  }
  if (/assist/.test(t)) {
    consejos.push({
      titulo: 'Assist',
      texto: [
        'Van colgados de la anilla del jig con un trenzado corto: clavan mejor que un triple y se enganchan menos en el fondo.',
      ],
    })
  }
  if (!medidas.length) return consejos
  return consejos
}

function consejosDeMinuteria(medidas: Medida[], sub: string, t: string): Consejo[] {
  const consejos: Consejo[] = []
  if (sub === 'emerillones' || /emerill|giratori|swivel/.test(t)) {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'El emerillón evita que la línea se retuerza cuando el señuelo gira o el pez da vueltas. Los de rodamiento giran mejor bajo carga: van bien con cucharillas y curricán. ',
        /tres|3 vias|three|3 way/.test(t)
          ? 'Los de tres vías sacan una gamela a un lado de la línea, para montajes de fondo con dos alturas. '
          : '',
        'Elige uno con más resistencia que la línea, para que lo que ceda nunca sea él.',
      ].filter(Boolean),
    })
  }
  if (/grapa|snap|clip|coastlock|broche/.test(t)) {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'La grapa deja cambiar de señuelo sin cortar y volver a atar. Las tipo coastlock no se abren con un tirón fuerte; en señuelos pequeños, cuanto más pequeña, menos estorba al nado.',
      ],
    })
  } else if (/anilla|anillo|split ring|solid ring/.test(t)) {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'Las anillas abiertas unen los triples a un señuelo duro y se cambian con unos alicates de punta fina; las sólidas son el punto fuerte de un montaje de jigging, donde se ata la línea y se cuelgan los assist. Que aguanten más que la línea.',
      ],
    })
  } else if (sub === 'conectores') {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'Un conector une la línea al bajo o al señuelo sin otro nudo, y deja cambiar de montaje en segundos. Elígelo con más resistencia que la línea, para que lo que ceda nunca sea él.',
      ],
    })
  }
  if (sub === 'montaje' || /perla|stopper|tope|bead/.test(t)) {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'Las perlas protegen el nudo del golpe del plomo corredizo, y los topes fijan la altura del flotador o del cebo. ',
        nudo('montaje-plomo-corredizo', 'Montaje de plomo corredizo'),
        '.',
      ],
    })
  }
  if (sub === 'kits') {
    consejos.push({
      titulo: 'Para qué sirve',
      texto: [
        'Un surtido para empezar o para tener de repuesto en la caja: trae varios tamaños, y luego se repone solo lo que más se usa.',
      ],
    })
  }
  return consejos
}

function consejosDeOtros(cat: string, sub: string, t: string): Consejo[] {
  if (cat === 'herramientas') {
    if (sub === 'corte' || /tijera|cortahilo|cutter/.test(t)) {
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'El trenzado no se corta bien con unas tijeras normales: se deshilacha. Estas tienen la hoja preparada para cortarlo limpio, y el nailon y el fluorocarbono también.',
          ],
        },
      ]
    }
    if (/bascula|balanza|cinta|regla|medi/.test(t)) {
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Muchas especies tienen talla mínima en España: medir antes de quedarse una captura evita una multa. En cada ficha de especie hay un enlace a la normativa de su comunidad, por ejemplo en la de la ',
            esp('dorada', 'dorada'),
            '.',
          ],
        },
      ]
    }
    return [
      {
        titulo: 'Para qué sirve',
        texto: [
          'Para desanzuelar sin tocar los dientes ni las espinas, abrir anillas y aplastar muertes. En mar, mejor de aluminio o de acero inoxidable: los de acero normal se oxidan en una temporada.',
        ],
      },
    ]
  }
  if (cat === 'electronica') {
    if (sub === 'sondas')
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'La sonda enseña la profundidad, el tipo de fondo y los peces debajo. Antes de salir, mira también la batimetría y las isóbatas de la zona en la ',
            { texto: 'carta náutica', href: '/carta' },
            '.',
          ],
        },
      ]
    if (sub === 'camaras')
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Para ver el fondo y si hay peces antes de pescar, y para aprender cómo se mueven alrededor del cebo. Más útil en aguas claras y en embalses que en mar movido.',
          ],
        },
      ]
    if (/punta|puntera/.test(t) && /\bluz|luces|\bled\b|cyalume|starlight/.test(t))
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Se pone en la puntera para verla de noche: la picada se ve en el movimiento de la luz. Para surfcasting nocturno y pesca a fondo desde puerto o espigón, a por ',
            esp('dorada', 'dorada'),
            ' o ',
            esp('lubina', 'lubina'),
            '.',
          ],
        },
      ]
    if (/alarma|campana|bite|avisador/.test(t))
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Avisa de la picada cuando no se mira la puntera: en surfcasting de noche y en pesca de ',
            esp('carpa', 'carpa'),
            ' con varias cañas.',
          ],
        },
      ]
    if (/linterna|frontal|headlamp/.test(t))
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Las manos libres para cebar y atar de noche. Si tiene luz roja, úsala al pescar: no deslumbra a los compañeros y espanta menos al pez.',
          ],
        },
      ]
    return consejosDeAccesorio(cat, t)
  }
  if (cat === 'embarcaciones') {
    if (sub === 'floattube')
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'El float tube se mueve con aletas y deja las manos libres: es para embalses, lagos y ríos lentos, a por ',
            esp('black-bass', 'black bass'),
            ' o ',
            esp('lucio', 'lucio'),
            '. No es para mar abierto.',
          ],
        },
      ]
    if (sub === 'kayaks')
      return [
        {
          titulo: 'Antes de salir',
          texto: [
            'En mar, mira la previsión de viento y oleaje de tu zona en ',
            { texto: 'mejores horas para pescar', href: '/mejores-horas' },
            ', lleva chaleco y no te alejes de la costa con viento de tierra.',
          ],
        },
      ]
    return consejosDeAccesorio(cat, t)
  }
  if (cat === 'equipo') {
    if (sub === 'almacenaje')
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Con separadores ajustables se ordenan los señuelos por tamaño y no se enredan los triples. Para mar, mejor estanca: el agua salada oxida anzuelos y grapas en una salida.',
          ],
        },
      ]
    if (sub === 'vestuario')
      return [
        {
          titulo: 'Para qué sirve',
          texto: [
            'Protección del sol y del roce de la línea. Los guantes con los dedos cortados dejan notar la línea y atar nudos sin quitárselos.',
          ],
        },
      ]
    return consejosDeAccesorio(cat, t)
  }
  return []
}

const paraQueSirve = (...texto: Trozo[]): Consejo[] => [{ titulo: 'Para qué sirve', texto }]

/**
 * Los cajones de «accesorios» (barco, kayak, orilla, luces) mezclan de todo:
 * se explica por lo que dice el título, y lo que no se reconoce se queda sin
 * guía antes que con una que no le toca.
 */
function consejosDeAccesorio(cat: string, t: string): Consejo[] {
  const enBarco = cat === 'embarcaciones' || /barco|kayak|\bbotes?\b|embarcacion|inflable|canoa|\briel\b/.test(t)
  if (/\bred\b|sacadera|salabardo/.test(t)) {
    if (/cesta|cubo|vivero|nasa/.test(t))
      return paraQueSirve(
        'Mantiene vivos en el agua los peces o el cebo vivo, como gambas o camarones, mientras se pesca. Déjala a la sombra y en agua que se renueve. Antes de quedarte un pez, mira su talla mínima en su ',
        { texto: 'ficha de especie', href: '/especies' },
        '.',
      )
    return paraQueSirve(
      'La sacadera saca el pez del agua sin levantarlo por la línea, que es cuando se rompe el bajo o se desclava. Con malla de goma o silicona los triples no se enredan y el pez sufre menos si lo vas a soltar. Desde espigón o desde un barco alto, mejor con mango largo o telescópico.',
    )
  }
  if (/\bcanas?\b/.test(t) && /soporte|porta|organizador|sujecion|holder/.test(t)) {
    if (/pared|techo|coche|organizador|amarre|tirante|neopreno/.test(t))
      return paraQueSirve(
        'Para guardar o llevar el equipo ordenado. Con las cañas montadas sujetas así, no se doblan las punteras ni se enredan las líneas.',
      )
    if (enBarco)
      return paraQueSirve(
        'Deja la caña fija mientras se rema, se fondea o se pesca al curricán. Los empotrados van al ras de la borda y no se enganchan con nada; los de riel o abrazadera se quitan y se cambian de sitio sin taladrar. Al curricán, ata también la caña con un cordón: una picada fuerte la puede sacar del soporte.',
      )
    return paraQueSirve(
      'En la orilla deja la caña quieta y con la puntera a la vista mientras se pesca a fondo: en surfcasting, en río o a la ',
      esp('carpa', 'carpa'),
      ' con varias cañas. Que asiente firme: con una picada fuerte, una caña mal sujeta acaba en el agua.',
    )
  }
  if (/deriva|paracaidas|calcetin|drift/.test(t) && !/\bbola\b|boya/.test(t))
    return paraQueSirve(
      'El ancla de deriva no fija el kayak: lo frena cuando el viento o la corriente lo empujan, para pasar más despacio por la misma zona pescando a jigging, con vinilo o con cebo.',
    )
  if (/\bancla\b|fondeo/.test(t))
    return paraQueSirve(
      'Fija el kayak o la barca para pescar parado en un punto. Las plegables de garras agarran bien en piedra y algas, peor en arena o fango. Lleva cabo de sobra: con el cabo justo a la profundidad, el ancla no clava. La profundidad de cada zona, en la ',
      { texto: 'carta náutica', href: '/carta' },
      '.',
    )
  if (/correa|antiperdida|leash/.test(t) && /remo|\bcanas?\b/.test(t))
    return paraQueSirve(
      'Ata el remo o la caña al kayak: si se cae al agua, no se lo llevan la corriente ni el viento. En mar, con viento de tierra, perder el remo es un problema serio.',
    )
  if (/pasacables/.test(t))
    return paraQueSirve(
      'Para pasar los cables de la sonda, el motor o las luces a través del casco sin que entre agua. Antes de taladrar, piensa por dónde irán el cable y el transductor.',
    )
  if (enBarco && /\briel\b|pista|\btrack\b|base de montaje|ojal/.test(t) && !/succion|ventosa/.test(t))
    return [
      {
        titulo: 'Antes de comprar',
        texto: [
          'Comprueba que encaja en el riel de tu kayak: hay varios sistemas de riel y no todos son compatibles entre sí.',
          /sonda|gps|transductor/.test(t)
            ? ' Para montar una sonda, piensa antes por dónde irán el cable y el transductor.'
            : '',
        ].filter(Boolean),
      },
    ]
  if (/\bled\b|bombilla|lampara|linterna|\bfaro\b|\bluz\b|luces/.test(t))
    return paraQueSirve(
      'Para alumbrar el puesto de noche: cebar, atar y desanzuelar con luz. Si tiene luz roja, úsala al pescar: no deslumbra a los compañeros y espanta menos al pez.',
    )
  return []
}

/** Qué explicar de un producto según lo que es y lo que mide. */
export function guiaDeEleccion(
  p: Pick<Product, 'title' | 'typeFishing' | 'subcategory'>,
  medidas = medidasDelProducto(p),
): Consejo[] {
  const cat = String(p.typeFishing)
  const sub = p.subcategory ?? ''
  const t = sinTildes(p.title)
  const gramos = numerosDe(medidas, 'peso')
  switch (cat) {
    case 'senuelos':
      return consejosDeSenuelo(medidas, sub, t)
    case 'plomos':
      return consejosDePlomo(gramos, sub, t)
    case 'lineas':
      return consejosDeLinea(medidas, sub)
    case 'canas':
      return consejosDeCana(medidas, sub)
    case 'carretes':
      return consejosDeCarrete(medidas, sub)
    case 'anzuelos':
      return consejosDeAnzuelo(medidas, sub, t)
    case 'minuteria':
      return consejosDeMinuteria(medidas, sub, t)
    default:
      return consejosDeOtros(cat, sub, t)
  }
}

/** El texto de un consejo sin enlaces, para la IA o el JSON-LD. */
export function textoPlanoDeConsejo(c: Consejo): string {
  return c.texto
    .map((t) => (typeof t === 'string' ? t : t.texto))
    .join('')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

/** Las medidas como `additionalProperty` de schema.org/Product. */
export function propiedadesJsonLd(medidas: Medida[]) {
  return medidas.map((m) => ({ '@type': 'PropertyValue' as const, name: m.etiqueta, value: m.valor }))
}
