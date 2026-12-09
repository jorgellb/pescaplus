import { describe, expect, it } from 'vitest'
import {
  guiaDeEleccion,
  medidasDelProducto,
  propiedadesJsonLd,
  textoPlanoDeConsejo,
  type Medida,
} from '@/lib/ficha-tecnica'
import type { Product } from '@/types'

const p = (title: string, typeFishing: string, subcategory?: string) =>
  ({ title, typeFishing, subcategory }) as Pick<Product, 'title' | 'typeFishing' | 'subcategory'>

const tabla = (ms: Medida[]) => Object.fromEntries(ms.map((m) => [m.etiqueta, m.valor]))

// Títulos reales del catálogo (2026-12-09) y alguno escrito a propósito para un caso límite.
describe('medidasDelProducto', () => {
  it('lee una caña: longitud, margen de lance, tramos y material', () => {
    expect(
      tabla(medidasDelProducto(p('Caña de carbono spinning 2,40 m 10-40 g 2 tramos', 'canas', 'spinning'))),
    ).toEqual({
      'Peso de lance': '10 – 40 g',
      Longitud: '2,4 m',
      Tramos: '2',
      Material: 'Fibra de carbono',
    })
    expect(
      tabla(
        medidasDelProducto(
          p('Caña de Pesca NOEBY Shore Jigging 2.6m-3.05m | Surfcasting Agua Salada 40-160g H XH', 'canas', 'mar'),
        ),
      ),
    ).toMatchObject({
      'Peso de lance': '40 – 160 g',
      Longitud: '2,6 · 3,05 m',
      Agua: 'Salada',
    })
  })

  it('lee un carrete: serie, ratio, rodamientos y freno', () => {
    expect(
      tabla(medidasDelProducto(p('Carrete spinning 3000 5.2:1 13+1BB freno 10kg', 'carretes', 'spinning'))),
    ).toEqual({
      'Freno máximo': '10 kg',
      'Tamaño (serie)': '3000',
      'Relación de recogida': '5,2:1',
      Rodamientos: '13 + 1',
    })
  })

  it('lee una línea: bobina, diámetro, PE, hebras y resistencia', () => {
    expect(
      tabla(medidasDelProducto(p('Línea trenzada PE 1.5 8 hebras 300m 0,20mm 30lb', 'lineas', 'trenzado'))),
    ).toEqual({
      'Longitud de bobina': '300 m',
      Diámetro: '0,2 mm',
      'Grosor PE': 'PE 1,5',
      Hebras: '8',
      Resistencia: '30 lb',
    })
    expect(
      tabla(
        medidasDelProducto(
          p('Línea de pesca resistente con aparejos transparentes 100M/200M para ríos y lagos', 'lineas'),
        ),
      ),
    ).toEqual({
      'Longitud de bobina': '100 · 200 m',
    })
  })

  it('lee un señuelo en cm, en mm o con peso', () => {
    expect(
      tabla(medidasDelProducto(p('Blux Happy Sandeel 13 cm 27 g suave anguila viva', 'senuelos', 'vinilos'))),
    ).toEqual({
      Peso: '27 g',
      'Tamaño del señuelo': '13 cm',
    })
    expect(
      tabla(medidasDelProducto(p('Blux Natrix 60/90 topwater lápiz 60 mm 90 mm', 'senuelos', 'superficie'))),
    ).toEqual({
      'Tamaño del señuelo': '6 · 9 cm',
    })
  })

  it('lee anzuelos: numeración con /0, unidades y material', () => {
    expect(
      tabla(medidasDelProducto(p('Anzuelos circulares nº 2/0 a 6/0 acero inoxidable 50 uds', 'anzuelos', 'simples'))),
    ).toEqual({
      Numeración: '2/0 · 6/0',
      Unidades: '50',
      Material: 'Acero inoxidable',
    })
  })

  it('distingue el acero al carbono de los anzuelos de la fibra de carbono', () => {
    expect(
      tabla(medidasDelProducto(p('200 uds anzuelos Baitholder carpa púas grandes acero carbono', 'anzuelos'))).Material,
    ).toBe('Acero al carbono')
    expect(tabla(medidasDelProducto(p('Anzuelos de carbono para carpa', 'anzuelos'))).Material).toBe('Acero al carbono')
    expect(tabla(medidasDelProducto(p('Caña telescópica de carbono 3,6 m', 'canas'))).Material).toBe('Fibra de carbono')
  })

  it('agua dulce y salada en cualquier orden', () => {
    expect(tabla(medidasDelProducto(p('carrete de pesca para agua salada y dulce', 'carretes'))).Agua).toBe(
      'Dulce y salada',
    )
    expect(tabla(medidasDelProducto(p('Señuelo para agua dulce', 'senuelos'))).Agua).toBe('Dulce')
  })

  it('no inventa: sin números no hay medidas, y «kg» no se lee como gramos', () => {
    expect(medidasDelProducto(p('carrete de pesca ligero', 'carretes'))).toEqual([])
    expect(
      medidasDelProducto(p('Alicates de pesca con extractor de anzuelos punta curva y cortador', 'herramientas')),
    ).toEqual([])
    expect(tabla(medidasDelProducto(p('Báscula digital de pesca 50 kg', 'herramientas')))).toEqual({
      Capacidad: '50 kg',
    })
  })

  it('las medidas salen como PropertyValue para el JSON-LD', () => {
    expect(propiedadesJsonLd([{ clave: 'peso', etiqueta: 'Peso', valor: '27 g' }])).toEqual([
      { '@type': 'PropertyValue', name: 'Peso', value: '27 g' },
    ])
  })
})

describe('guiaDeEleccion', () => {
  const titulos = (title: string, cat: string, sub?: string) => guiaDeEleccion(p(title, cat, sub)).map((c) => c.titulo)
  const enlaces = (title: string, cat: string, sub?: string) =>
    guiaDeEleccion(p(title, cat, sub)).flatMap((c) => c.texto.flatMap((t) => (typeof t === 'string' ? [] : [t.href])))

  it('explica lo que el título dice, no otra cosa', () => {
    expect(titulos('Carrete spinning 3000 5.2:1 13+1BB freno 10kg', 'carretes', 'spinning')).toEqual([
      'Qué tamaño elegir',
      'Relación de recogida',
      'Freno',
    ])
    expect(titulos('Línea trenzada PE 1.5 8 hebras 300m', 'lineas', 'trenzado')).toEqual([
      'Qué grosor elegir',
      'Por qué 8 hebras',
      'Cuánta línea',
    ])
  })

  it('la relación de recogida se juzga por bandas', () => {
    const texto = (r: string) =>
      textoPlanoDeConsejo(
        guiaDeEleccion(p(`Carrete ${r}`, 'carretes', 'spinning')).find((c) => c.titulo === 'Relación de recogida')!,
      )
    expect(texto('5.2:1')).toContain('media')
    expect(texto('7.1:1')).toContain('alta')
    expect(texto('4.7:1')).toContain('baja')
  })

  it('enlaza a especies y nudos que existen', () => {
    const hrefs = enlaces('Línea trenzada PE 1.5 8 hebras 300m', 'lineas', 'trenzado')
    expect(hrefs).toContain('/nudos/nudo-fg')
    expect(hrefs).toContain('/especies/lubina')
    expect(enlaces('Kit de plomos tipo bala para montajes Texas', 'plomos', 'especiales')).toContain(
      '/nudos/montaje-texas',
    )
  })

  it('todos los señuelos tienen guía, aunque el título no traiga medidas', () => {
    for (const sub of ['vinilos', 'duros', 'cucharillas', 'superficie']) {
      expect(guiaDeEleccion(p('Señuelo de pesca', 'senuelos', sub)).length, sub).toBeGreaterThan(0)
    }
  })

  it('el consejo de surfcasting solo con pesos de surfcasting', () => {
    const texto = (title: string) =>
      guiaDeEleccion(p(title, 'plomos', 'fondo'))
        .map(textoPlanoDeConsejo)
        .join(' ')
    expect(texto('Plomos de fondo 0,5g 1g 2g para lastrar vinilos')).not.toMatch(/surfcasting/)
    expect(texto('Plomos de pirámide 100g 125g 150g')).toMatch(/surfcasting/)
    expect(texto('Plomos de pesca de fondo 60g 80g')).toMatch(/surfcasting/)
  })

  it('las anillas no reciben el consejo de las grapas', () => {
    const texto = guiaDeEleccion(p('Anillas de pesca de 9 mm', 'minuteria', 'conectores'))
      .map(textoPlanoDeConsejo)
      .join(' ')
    expect(texto).toContain('anillas')
    expect(texto).not.toContain('grapa')
  })

  // Las 64 fichas que el 2026-12-09 salían sin «Cómo elegirlo»: títulos reales.
  it('los accesorios de orilla, barco y kayak tienen guía por lo que son', () => {
    const casos: [string, string, string, string][] = [
      ['Red de aterrizaje ultraligera TAIYU malla silicona aleación aluminio', 'equipo', 'accesorios', 'sacadera'],
      ['Red de pesca flotante cesta tejida gruesa para peces y camarones cubo', 'equipo', 'accesorios', 'vivos'],
      [
        'Soporte para caña de pescar barco WEIHE plástico tres piezas marina',
        'embarcaciones',
        'accesorios',
        'empotrados',
      ],
      ['Soporte Inflable para Cáñas PVC Plegable Botes Kayaks', 'equipo', 'accesorios', 'empotrados'],
      ['Soporte ajustable para cañas de pescar 360° plegable aluminio orilla', 'equipo', 'accesorios', 'orilla'],
      [
        'Soporte para cañas de pescar pared techo juego 2 unidades capacidad 5',
        'embarcaciones',
        'accesorios',
        'guardar',
      ],
      ['Ancla plegable metálica resistente a la corrosión para kayak', 'embarcaciones', 'accesorios', 'cabo'],
      ['Calcetín de deriva Goture 19/24/42 pulgadas ancla marina con cuerda', 'embarcaciones', 'accesorios', 'frena'],
      ['Adaptador de riel deslizante para kayak base montaje GPS sonda pesca', 'embarcaciones', 'accesorios', 'riel'],
      ['Correa elástica para remo kayak ajustable con gancho seguridad cordón', 'embarcaciones', 'accesorios', 'remo'],
      ['Faro LED COB con clip y batería recargable USB para pesca nocturna', 'electronica', 'accesorios', 'noche'],
      [
        'Bombillas LED Recargables USB para Pesca y Camping: Luces Nitidas para la Noche',
        'equipo',
        'accesorios',
        'noche',
      ],
      ['Juego 5 luces LED punta caña pescar alerta picada resistente agua', 'electronica', 'accesorios', 'puntera'],
      ['Plomos anti-enredos con esmerillón 3,5g-20g para Carolina Rig y Drop', 'plomos', 'especiales', 'carolina'],
      ['Plomos de pesca MUUNN 5 piezas lágrima 1.3-10.5g para lubina y agua', 'plomos', 'especiales', 'drop shot'],
      ['Plomos de Pesca Trolling Acción Rápida Esmerillón Doble', 'plomos', 'especiales', 'curricán'],
      ['Plomo de peso ajustado con barril giratorio para lubina y bagre', 'plomos', 'especiales', 'retuerce'],
    ]
    for (const [title, cat, sub, palabra] of casos) {
      const texto = guiaDeEleccion(p(title, cat, sub))
        .map(textoPlanoDeConsejo)
        .join(' ')
      expect(texto.toLowerCase(), title).toContain(palabra)
    }
  })

  it('la sacadera no recibe el consejo del vivero, ni el ancla el de la deriva', () => {
    const texto = (title: string, cat: string) =>
      guiaDeEleccion(p(title, cat, 'accesorios'))
        .map(textoPlanoDeConsejo)
        .join(' ')
    expect(texto('Red de pesca de aterrizaje retráctil 190cm-55cm con mango telescópico', 'equipo')).not.toMatch(
      /vivos/,
    )
    expect(texto('Ancla plegable con cuerda para bote pequeño y canoa', 'embarcaciones')).not.toMatch(/deriva/)
    expect(texto('Soporte de montaje para cámara kayak con base de succión para acción', 'embarcaciones')).not.toMatch(
      /riel/,
    )
  })

  it('una palabra suelta no basta: el toldo «con anclaje» no es un ancla, el pasacables no va en el riel', () => {
    const texto = (title: string) =>
      guiaDeEleccion(p(title, 'embarcaciones', 'accesorios'))
        .map(textoPlanoDeConsejo)
        .join(' ')
    expect(texto('Toldo parasol Kayak impermeable 210T poliéster anclaje remolque barco')).not.toMatch(/ancla|cabo/)
    const pasacables = texto('Juego pasacables kayak instalación sonda motor iluminación accesorios')
    expect(pasacables).not.toMatch(/riel/)
    expect(pasacables).toMatch(/agua/)
  })

  it('lo que no se sabe explicar se queda sin guía', () => {
    expect(
      guiaDeEleccion(
        p('Escalera de barco plegable acero inoxidable 3 escalones tijera', 'embarcaciones', 'accesorios'),
      ),
    ).toEqual([])
  })

  it('no nombra la tienda de origen ni la IA', () => {
    const muestras = [
      p('Carrete spinning 3000 5.2:1', 'carretes', 'spinning'),
      p('Línea trenzada PE 1.5', 'lineas', 'trenzado'),
      p('Vinilo 10 cm 12 g', 'senuelos', 'vinilos'),
      p('Sonda de pesca', 'electronica', 'sondas'),
    ]
    for (const m of muestras) {
      const texto = guiaDeEleccion(m).map(textoPlanoDeConsejo).join(' ')
      expect(texto).not.toMatch(/aliexpress|\bIA\b|inteligencia artificial/i)
    }
  })
})
