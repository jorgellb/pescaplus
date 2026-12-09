import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * El pulido de fichas (polishProductSeo) desde el 2026-12-09:
 *  - le da al modelo las medidas del título y la orientación de uso, para que
 *    escriba sobre ESE producto;
 *  - ya no exige ni AÑADE «Encuentra más opciones en nuestra sección de…»,
 *    que acabó repetido en 360 fichas;
 *  - rechaza las fórmulas de catálogo («Descubre…», «siguiente nivel»).
 */

interface Peticion {
  url: string
  body: { messages?: { role: string; content: string }[] }
}

let peticiones: Peticion[] = []

function responderCon(...contenidos: object[]) {
  let i = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      peticiones.push({ url: String(url), body: JSON.parse(String(init?.body ?? '{}')) })
      const c = contenidos[Math.min(i++, contenidos.length - 1)]
      return Response.json({ choices: [{ message: { content: JSON.stringify(c) } }] })
    }),
  )
}

async function cargar() {
  vi.resetModules()
  return import('@/lib/openrouter-ai')
}

const buena = {
  title: 'Carrete spinning 3000 con relación 5,2:1 y freno de 10 kg',
  seoTitle: 'Carrete spinning 3000 con freno de 10 kg | PescaPlus',
  description:
    'Carrete de spinning de tamaño **3000**, la talla de uso general para pescar lubina desde roca o playa. Su relación de **5,2:1** recoge a un ritmo medio que vale para vinilos y duros. El freno de **10 kg** sobra para lubina si se regula a un tercio de la resistencia de la línea.',
  seoDescription:
    'Carrete spinning 3000 con relación 5,2:1 y freno de 10 kg, la talla de uso general para lubina desde roca o playa. Mira sus medidas y compáralo.',
}

const pulir = (m: Awaited<ReturnType<typeof cargar>>) =>
  m.polishProductSeo({
    title: 'Carrete spinning 3000 5.2:1 13+1BB freno 10kg',
    description: 'Carrete spinning 3000.',
    typeFishing: 'carretes',
    cadena: 'lote',
    soloTitulo: true,
  })

beforeEach(() => {
  peticiones = []
  vi.stubEnv('GROQ_API_KEY', 'test-groq')
  vi.stubEnv('NVIDIA_API_KEY', 'test-nvidia')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('polishProductSeo', () => {
  it('pasa al modelo las medidas del título y la orientación de uso', async () => {
    responderCon(buena)
    await pulir(await cargar())
    const prompt = peticiones[0].body.messages?.find((m) => m.role === 'user')?.content ?? ''
    expect(prompt).toContain('Tamaño (serie): 3000')
    expect(prompt).toMatch(/Las ÚNICAS cifras con unidad que puedes citar/)
    expect(prompt).toContain('Relación de recogida: 5,2:1')
    expect(prompt).toContain('ORIENTACIÓN DE USO')
    // Ya no se le pide el enlace a la categoría, y las muletillas salen solo
    // como prohibidas, no como ejemplo de tuteo (de ahí las copiaba).
    expect(prompt).not.toContain('/categories/carretes')
    expect(prompt).not.toContain('"descubre"')
    expect(prompt).toMatch(/PROHIBIDAS las frases hechas de catálogo: "mejora tus jornadas"/)
  })

  it('no le da al modelo cifras que pueda copiar como si fueran del producto', async () => {
    responderCon(buena)
    await pulir(await cargar())
    const prompt = peticiones[0].body.messages?.find((m) => m.role === 'user')?.content ?? ''
    // Los rangos de referencia de la orientación («2500-3000 es el spinning de
    // uso general») acababan en la ficha como medidas del producto.
    const orientacion = prompt.split('ORIENTACIÓN DE USO')[1]?.split('\n\n')[0] ?? ''
    expect(orientacion).toMatch(/freno a un tercio/)
    expect(orientacion).not.toMatch(/\d/)
    // Ni ejemplos con medidas: el «3 m» del ejemplo salía en las cañas.
    expect(prompt).not.toMatch(/"3 m"|carbono 3 m/)
  })

  it('le dice al modelo qué medidas puede citar, y que ninguna más', async () => {
    responderCon(buena)
    const m = await cargar()
    await m.polishProductSeo({
      title: 'Caña telescópica ultraligera de fibra de carbono para lago',
      description: 'Caña.',
      typeFishing: 'canas',
      cadena: 'lote',
      soloTitulo: true,
    })
    const prompt = peticiones[0].body.messages?.find((x) => x.role === 'user')?.content ?? ''
    // Sin longitud en el título, la IA se la inventaba («2,10 m»), 2026-12-09.
    expect(prompt).toMatch(/El título no da ninguna medida: no escribas ninguna cifra con unidad/)
  })

  it('acepta una meta larga: la ficha la recorta por frases al pintarse', async () => {
    const larga = {
      ...buena,
      seoDescription: `${buena.seoDescription} Compara su precio, sus medidas y su valoración con los demás carretes de su tipo.`,
    }
    expect(larga.seoDescription.length).toBeGreaterThan(200)
    responderCon(larga)
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('ai')
    expect(peticiones).toHaveLength(1)
  })

  it('acepta una buena sin añadirle la frase de la categoría', async () => {
    responderCon(buena)
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('ai')
    expect(r.description).toBe(buena.description)
    expect(r.description).not.toMatch(/Encuentra más opciones|\/categories\//)
  })

  it('rechaza la que empieza por «Descubre» y se queda con la corregida', async () => {
    responderCon(
      { ...buena, description: `Descubre este ${buena.description[0].toLowerCase()}${buena.description.slice(1)}` },
      buena,
    )
    const r = await pulir(await cargar())
    expect(peticiones).toHaveLength(2)
    const correccion = peticiones[1].body.messages?.find((m) => m.role === 'user')?.content ?? ''
    expect(correccion).toContain('TU INTENTO ANTERIOR NO VALE')
    expect(correccion).toContain('Descubre')
    expect(r.description).toBe(buena.description)
  })

  it('quita las frases de relleno que cuelen, sin gastar otra petición', async () => {
    responderCon({
      ...buena,
      description: `${buena.description} Encuentra más opciones en nuestra sección de [carretes](/categories/carretes).`,
    })
    const r = await pulir(await cargar())
    expect(peticiones).toHaveLength(1)
    expect(r.description).toBe(buena.description)
  })

  it('rechaza la regla de los números de anzuelo y las tablas que no existen', async () => {
    const invertida = {
      ...buena,
      description: `${buena.description} Elige la medida según la boca del pez: números bajos para especies pequeñas.`,
    }
    responderCon(invertida, buena)
    const r = await pulir(await cargar())
    expect(peticiones).toHaveLength(2)
    expect(r.description).toBe(buena.description)
    const tabla = { ...buena, description: `${buena.description} Consulta la tabla de tamaños antes de comprar.` }
    peticiones = []
    responderCon(tabla, tabla)
    expect((await pulir(await cargar())).generatedBy).toBe('offline')
  })

  it('un título que empieza por número no es «todo en minúsculas»', async () => {
    responderCon({ ...buena, title: '3000 spinning: carrete con relación 5,2:1 y freno de 10 kg' })
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('ai')
    expect(peticiones).toHaveLength(1)
  })

  it('rechaza un título que empieza en minúscula', async () => {
    const mal = { ...buena, title: 'carrete spinning 3000 con freno de 10 kg' }
    responderCon(mal, mal)
    expect((await pulir(await cargar())).generatedBy).toBe('offline')
  })

  it('rechaza una medida que no dice la ficha', async () => {
    const inventa = { ...buena, seoDescription: `${buena.seoDescription.slice(0, 100)} Línea de 0,35 mm.` }
    responderCon(inventa, buena)
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('ai')
    expect(peticiones).toHaveLength(2)
    expect(peticiones[1].body.messages?.at(-1)?.content).toMatch(/0,35 mm/)
  })

  it('rechaza un material que no dice la ficha', async () => {
    const inventa = { ...buena, description: `${buena.description} Fabricado en acero inoxidable.` }
    responderCon(inventa, buena)
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('ai')
    expect(peticiones[1].body.messages?.at(-1)?.content).toMatch(/inoxidable/)
  })

  it('rechaza «mejora tus jornadas» y «calidad-precio» a media frase', async () => {
    for (const coletilla of ['Con él mejora tus jornadas de spinning.', 'Tiene una buena relación calidad-precio.']) {
      peticiones = []
      const mala = { ...buena, description: `${buena.description} ${coletilla}` }
      responderCon(mala, mala)
      expect((await pulir(await cargar())).generatedBy).toBe('offline')
    }
  })

  it('rechaza las frases hechas de catálogo', async () => {
    const hueca = { ...buena, description: `${buena.description} Lleva tu pesca al siguiente nivel con este carrete.` }
    responderCon(hueca, hueca)
    const r = await pulir(await cargar())
    expect(r.generatedBy).toBe('offline')
  })
})
