import { describe, expect, it } from 'vitest'
import { corregirTexto, limpiarDescripcion } from '@/lib/limpieza-producto'

// Ejemplos reales de las fichas publicadas el 2026-12-09.
describe('corregirTexto', () => {
  it('quita la marca 9KM traducida como kilómetros', () => {
    expect(corregirTexto('Anzuelo circular de pesca de 9 km con rodamiento')).toBe('Anzuelo circular de pesca con rodamiento')
    expect(corregirTexto('Anzuelos de carpa de 9 km')).toBe('Anzuelos de carpa')
    expect(corregirTexto('Anzuelos de pesca de vástago largo 9km')).toBe('Anzuelos de pesca de vástago largo')
    expect(corregirTexto('Clips de pesca de acero inoxidable 9KM, 50 piezas, cambio rápido')).toBe(
      'Clips de pesca de acero inoxidable, 50 piezas, cambio rápido',
    )
    expect(corregirTexto('Alimentador de pesca de 9 km, jaula de cebo para minutería')).toBe('Alimentador de pesca, jaula de cebo para minutería')
    expect(corregirTexto('Anzuelos con soporte para cebo 9 km – simples, triples y especiales')).toBe(
      'Anzuelos con soporte para cebo – simples, triples y especiales',
    )
    expect(corregirTexto('Caña de pescar de doble pie 9KM MV, 5 para minutería')).toBe('Caña de pescar de doble pie, 5 para minutería')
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
    expect(limpiarDescripcion('Un kit completo. Puedes encontrar una variedad de señuelos en nuestra tienda, desde vinilos hasta cebos.')).toBe(
      'Un kit completo.',
    )
  })

  it('quita las coletillas sin dato', () => {
    const d = 'Alimentador de jaula para pescar carpa a fondo. Mejora tus jornadas de pesca con este alimentador de pesca de 9 km.'
    expect(limpiarDescripcion(d)).toBe('Alimentador de jaula para pescar carpa a fondo.')
  })

  it('conserva una frase con dato aunque empiece parecido', () => {
    const d = 'Giratorio de acero inoxidable de 25 kg. Mejora tus jornadas de pesca en roca porque no se oxida con el agua salada ni se abre con un pez grande que tira fuerte y largo.'
    expect(limpiarDescripcion(d)).toBe(d)
  })

  it('arregla marca y erratas dentro del texto', () => {
    expect(limpiarDescripcion('Descubre los anzuelos de carpa de 9 km, ideales para el pelo. Incluye emergillones.')).toBe(
      'Descubre los anzuelos de carpa, ideales para el pelo. Incluye emerillones.',
    )
  })

  it('si todo era relleno, no deja la ficha vacía', () => {
    const d = 'Encuentra más opciones en nuestra sección de [plomos](/categories/plomos).'
    expect(limpiarDescripcion(d)).toBe(d)
  })

  it('respeta los párrafos', () => {
    const d = 'Primer párrafo con dato de 20 g.\n\nSegundo párrafo con otro dato. Encuentra más opciones en nuestra sección de [plomos](/categories/plomos).'
    expect(limpiarDescripcion(d)).toBe('Primer párrafo con dato de 20 g.\n\nSegundo párrafo con otro dato.')
  })
})
