import { describe, expect, it } from 'vitest'
import { motivoParaReescribir } from '../scripts/reescribir-fichas'

// Qué fichas publicadas se vuelven a redactar (scripts/reescribir-fichas.ts).
describe('motivoParaReescribir', () => {
  const larga =
    'Vinilo de 10 cm con cola de pala para lubina desde roca o playa, que vibra con una recogida lenta. '.repeat(3)

  it('las que empiezan por una fórmula', () => {
    expect(motivoParaReescribir(`Descubre este vinilo. ${larga}`)).toMatch(/fórmula/)
    expect(motivoParaReescribir(`${larga} Es ideal para la **minutería** de mar.`)).toMatch(/fórmula/)
  })

  it('las que se quedan cortas una vez quitado el relleno', () => {
    const d = 'Anzuelos de carpa. Encuentra más opciones en nuestra sección de [anzuelos](/categories/anzuelos).'
    expect(motivoParaReescribir(d)).toMatch(/corta/)
  })

  it('deja en paz las que están bien', () => {
    expect(motivoParaReescribir(larga)).toBe('')
  })
})
