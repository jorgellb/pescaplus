import { describe, expect, it } from 'vitest'
import { corregirTexto, datosInventados, limpiarDescripcion, medidasQueNoEstan } from '@/lib/limpieza-producto'

// Ejemplos reales de las fichas publicadas el 2026-12-09.
describe('corregirTexto', () => {
  it('quita la marca 9KM traducida como kilómetros', () => {
    expect(corregirTexto('Anzuelo circular de pesca de 9 km con rodamiento')).toBe(
      'Anzuelo circular de pesca con rodamiento',
    )
    expect(corregirTexto('Anzuelos de carpa de 9 km')).toBe('Anzuelos de carpa')
    expect(corregirTexto('Anzuelos de pesca de vástago largo 9km')).toBe('Anzuelos de pesca de vástago largo')
    expect(corregirTexto('Clips de pesca de acero inoxidable 9KM, 50 piezas, cambio rápido')).toBe(
      'Clips de pesca de acero inoxidable, 50 piezas, cambio rápido',
    )
    expect(corregirTexto('Alimentador de pesca de 9 km, jaula de cebo para minutería')).toBe(
      'Alimentador de pesca, jaula de cebo para minutería',
    )
    expect(corregirTexto('Anzuelos con soporte para cebo 9 km – simples, triples y especiales')).toBe(
      'Anzuelos con soporte para cebo – simples, triples y especiales',
    )
    expect(corregirTexto('Caña de pescar de doble pie 9KM MV, 5 para minutería')).toBe(
      'Caña de pescar de doble pie, 5 para minutería',
    )
  })

  it('no toca medidas de verdad', () => {
    expect(corregirTexto('Línea trenzada 300 m 0,18 mm')).toBe('Línea trenzada 300 m 0,18 mm')
    expect(corregirTexto('Caña telescópica de 9 m')).toBe('Caña telescópica de 9 m')
    expect(corregirTexto('Plomos de 90 g')).toBe('Plomos de 90 g')
  })

  it('corrige las erratas medidas', () => {
    expect(corregirTexto('Rodaamiento de bolas de pesca de 9 km')).toBe('Rodamiento de bolas de pesca')
    expect(corregirTexto('Kit de emergillones y grapas')).toBe('Kit de emerillones y grapas')
    expect(corregirTexto('Emergillón con broche')).toBe('Emerillón con broche')
  })

  it('deja la cadena vacía como está', () => {
    expect(corregirTexto('')).toBe('')
  })
})

describe('limpiarDescripcion', () => {
  it('quita las frases de relleno con enlace a la categoría', () => {
    const d =
      'Anzuelos de acero al carbono con punta química para dorada y sargo. Encuentra más opciones en nuestra sección de [anzuelos](/categories/anzuelos).'
    expect(limpiarDescripcion(d)).toBe('Anzuelos de acero al carbono con punta química para dorada y sargo.')
  })

  it('quita las variantes con «Puedes encontrar»', () => {
    const d =
      'Señuelo vinilo de 10 cm con cola de pala. Puedes encontrar más **señuelos** como este en nuestra categoría de [señuelos](/categories/senuelos). Monta en cabeza plomada de 7 a 14 g.'
    expect(limpiarDescripcion(d)).toBe('Señuelo vinilo de 10 cm con cola de pala. Monta en cabeza plomada de 7 a 14 g.')
    expect(
      limpiarDescripcion(
        'Un kit completo. Puedes encontrar una variedad de señuelos en nuestra tienda, desde vinilos hasta cebos.',
      ),
    ).toBe('Un kit completo.')
  })

  it('quita las coletillas sin dato', () => {
    const d =
      'Alimentador de jaula para pescar carpa a fondo. Mejora tus jornadas de pesca con este alimentador de pesca de 9 km.'
    expect(limpiarDescripcion(d)).toBe('Alimentador de jaula para pescar carpa a fondo.')
  })

  it('conserva una frase con dato aunque empiece parecido', () => {
    const d =
      'Giratorio de acero inoxidable de 25 kg. Mejora tus jornadas de pesca en roca porque no se oxida con el agua salada ni se abre con un pez grande que tira fuerte y largo.'
    expect(limpiarDescripcion(d)).toBe(d)
  })

  it('arregla marca y erratas dentro del texto', () => {
    expect(
      limpiarDescripcion('Descubre los anzuelos de carpa de 9 km, ideales para el pelo. Incluye emergillones.'),
    ).toBe('Descubre los anzuelos de carpa, ideales para el pelo. Incluye emerillones.')
  })

  it('si todo era relleno, no deja la ficha vacía', () => {
    const d = 'Encuentra más opciones en nuestra sección de [plomos](/categories/plomos).'
    expect(limpiarDescripcion(d)).toBe(d)
  })

  it('respeta los párrafos', () => {
    const d =
      'Primer párrafo con dato de 20 g.\n\nSegundo párrafo con otro dato. Encuentra más opciones en nuestra sección de [plomos](/categories/plomos).'
    expect(limpiarDescripcion(d)).toBe('Primer párrafo con dato de 20 g.\n\nSegundo párrafo con otro dato.')
  })
})

describe('nombres de peces', () => {
  it('van en minúscula en medio de la frase', () => {
    expect(limpiarDescripcion('Ideal para la captura de Lucio, Lubina y Black Bass desde orilla.')).toBe(
      'Ideal para la captura de lucio, lubina y black bass desde orilla.',
    )
  })

  it('al principio de frase se quedan con mayúscula', () => {
    expect(limpiarDescripcion('Vinilo de 10 cm. Lubina y dorada son su objetivo.')).toBe(
      'Vinilo de 10 cm. Lubina y dorada son su objetivo.',
    )
  })
})

describe('medidasQueNoEstan', () => {
  it('encuentra la medida que la fuente no dice', () => {
    expect(
      medidasQueNoEstan('12 líderes de fluorocarbono de 0,25-0,35 mm y 20 cm', '12 líderes fluorocarbono 20cm'),
    ).toEqual(['0,25 mm', '0,35 mm'])
  })

  it('acepta la misma medida escrita de otra forma', () => {
    expect(medidasQueNoEstan('Bobina de 1.000 m y 0,30 mm, plomo de 2,5 g', 'Sedal 1000m 0.30mm plomo 2.5g')).toEqual(
      [],
    )
  })

  it('acepta un cambio de unidad, pero no un número que solo coincide', () => {
    expect(
      medidasQueNoEstan('Caña de 2,1 m y señuelo de 9 cm, plomo de 0,1 kg', 'Caña 210cm señuelo 90mm plomo 100g'),
    ).toEqual([])
    expect(medidasQueNoEstan('Fluorocarbono de 0,35 mm', 'Pack 35 g')).toEqual(['0,35 mm'])
  })

  it('no mira números sin unidad', () => {
    expect(medidasQueNoEstan('Pack de 200 anzuelos del número 6', 'Anzuelos carpa')).toEqual([])
  })
})

describe('datosInventados', () => {
  it('cantidades de pack y tallas de anzuelo que la fuente no da', () => {
    expect(
      datosInventados(
        'Anzuelos con soporte para cebo. Pack de 6 unidades talla 6/0.',
        'Anzuelos con soporte para cebo',
      ),
    ).toEqual(['6 unidades', '6/0'])
    expect(datosInventados('Pack de 50 uds del 6/0', 'Anzuelos circulares 6/0 50PCS')).toEqual([])
  })

  it('materiales que la fuente no dice', () => {
    expect(datosInventados('Anzuelo de acero inoxidable con ojal', 'Anzuelos de carpa con ojal')).toEqual([
      'inoxidable',
    ])
    expect(datosInventados('Anzuelo de acero inoxidable', 'Anzuelos stainless steel')).toEqual([])
    expect(datosInventados('Caña de fibra de carbono', 'Caña de pescar carbon telescópica')).toEqual([])
    // «Corta el fluorocarbono» no dice de qué está hecha la tijera (falso positivo del 2026-12-09).
    expect(datosInventados('Corta trenzado, nailon y fluorocarbono', 'Tijeras de titanio')).toEqual([])
  })

  it('incluye las medidas', () => {
    expect(datosInventados('Líder de 0,35 mm', 'Líder de fluorocarbono')).toEqual(['0,35 mm'])
  })
})
