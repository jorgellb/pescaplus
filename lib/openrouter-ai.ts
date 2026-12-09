import type { ChatMessage } from '@/types'
import type { ProductInput } from '@/lib/products-store'
import { fishingLabel, getFishingType, FISHING_TYPES, SUBCATEGORIES } from '@/lib/fishing'
import { recortarPorPalabras } from '@/lib/seo-producto'
import { guiaDeEleccion, medidasDelProducto, textoPlanoDeConsejo } from '@/lib/ficha-tecnica'
import { datosInventados, limpiarDescripcion } from '@/lib/limpieza-producto'
import { deducirSubcategoria } from '@/lib/subcategoria-auto'

const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY
const OPENROUTER_BASE_URL = process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1'
const GROQ_API_KEY = process.env.GROQ_API_KEY
const GROQ_BASE_URL = process.env.GROQ_BASE_URL ?? 'https://api.groq.com/openai/v1'
/**
 * NVIDIA vuelve, pero solo para el pulido SEO.
 *
 * Se había retirado en favor de OpenRouter, y con razón para el chat. Pero su
 * cupo es INDEPENDIENTE del de Groq y del de OpenRouter, y el pulido de un
 * catálogo de 183 fichas es justo lo que agota un cupo diario: medido, Groq da
 * 100.000 tokens/día y cada ficha gasta ~2.500. Tener un tercer presupuesto
 * separado es lo que permite pulir el catálogo entero sin pagar.
 */
const NVIDIA_API_KEY = process.env.NVIDIA_API_KEY
const NVIDIA_BASE_URL = process.env.NVIDIA_BASE_URL ?? 'https://integrate.api.nvidia.com/v1'

interface ModelRef {
  provider: 'groq' | 'openrouter' | 'nvidia'
  model: string
  /** Campos extra del cuerpo de la petición que solo entiende este modelo. */
  extra?: Record<string, unknown>
}
const groq = (model: string, extra?: Record<string, unknown>): ModelRef => ({ provider: 'groq', model, extra })
const openrouter = (model: string): ModelRef => ({ provider: 'openrouter', model })
const nvidia = (model: string, extra?: Record<string, unknown>): ModelRef => ({ provider: 'nvidia', model, extra })

/**
 * El de NVIDIA para el pulido SEO desde el 2026-11-11, cuando `google/gemma-4-31b-it`
 * pasó a dar 404 (sigue en la lista de /models, pero «Function not found for
 * account»). De los que esta cuenta puede usar, es el único que contesta rápido
 * (~1,6 s) y en JSON. Es razonador: SIN `enable_thinking: false` gasta los 1.200
 * tokens pensando y devuelve el texto vacío (medido), igual que les pasaba a los
 * gpt-oss de Groq sin `reasoning_effort`. Por eso el parámetro va pegado.
 */
const NVIDIA_PULIDO = nvidia('nvidia/nemotron-3.5-lightning-30b-a3b', {
  chat_template_kwargs: { enable_thinking: false },
})

/**
 * Groq va DETRÁS de OpenRouter (decisión de Jorge, 2026-11-10), pero es el que
 * aguanta el volumen: gratis y con mucho más cupo. Medido el 2026-11-10 en sus
 * cabeceras: 1.000 peticiones/día y 8.000 tokens/min POR MODELO (frente a las
 * 50/día COMPARTIDAS de OpenRouter gratis).
 *
 * El 2026-11-10 Groq retiró `llama-3.1-8b-instant` y `llama-3.3-70b-versatile`
 * (404 `model_not_found`) y el asistente se quedó mudo. Solo le quedan los
 * `gpt-oss` de OpenAI, que son razonadores: SIN `reasoning_effort: 'low'`
 * gastan todo el presupuesto pensando (898 de 900 tokens) y el JSON sale
 * vacío. CON él, medido: 7-32 tokens de razonamiento, JSON válido, chat en
 * 1-1,5 s. Por eso el parámetro va pegado al modelo y no se puede olvidar.
 */
const GPT_OSS_SIN_DIVAGAR = { reasoning_effort: 'low' }
/** El bueno: primera opción de todo lo que lee el cliente (~1-1,5 s). */
const GROQ_FUERTE = groq('openai/gpt-oss-120b', GPT_OSS_SIN_DIVAGAR)
/**
 * El rápido (~0,5 s), pero de respaldo: con el prompt real del chat recomendó
 * un gusano para carpa como señuelo de lubina. Tiene su propio cupo diario,
 * así que si el 120b se agota (p. ej. pulir el catálogo) el chat sigue vivo.
 */
const GROQ_RAPIDO = groq('openai/gpt-oss-20b', GPT_OSS_SIN_DIVAGAR)
const GROQ_MODELS: ModelRef[] = [GROQ_FUERTE, GROQ_RAPIDO]

/**
 * SOLO MODELOS GRATUITOS (":free") — decisión explícita de Jorge para no
 * gastar nada — y PRIMEROS de la cadena (también decisión suya, 2026-11-10).
 *
 * Ojo con el cupo: la cuenta no ha comprado nunca crédito, así que son 50
 * peticiones/día para TODA la web (chat, fichas, pulido, guías y fotos), con
 * reinicio a las 00:00 UTC. Al gastarse, OpenRouter responde 429 sin
 * `retry-after` y con `x-ratelimit-reset` en milisegundos; `callAiModel` lo
 * reconoce como cupo agotado, salta a Groq sin esperar y no vuelve a
 * preguntar a OpenRouter hasta el reinicio (ver `cupoAgotadoHasta`).
 *
 * Probados uno a uno en vivo antes de elegir estos 4 (ver `proveedor-ia-openrouter`
 * en la memoria del proyecto). De los ~18 modelos gratuitos que ofrecía
 * OpenRouter en ese momento, la mayoría no sirven para JSON estricto:
 * `openai/gpt-oss-20b:free`, `cohere/north-mini-code:free` y `poolside/*:free`
 * dan timeout o "fetch failed" con regularidad; `inclusionai/ling-3.0-flash:free`,
 * `openrouter/free` y los `nvidia/nemotron-3-*:free` (super-120b, nano-30b,
 * omni-reasoning, ultra-550b) queman TODO el presupuesto de tokens
 * "pensando" y nunca llegan a escribir el JSON. Los dos Gemma responden JSON
 * válido de forma consistente. Los `nvidia/nemotron-nano-*:free` que iban
 * entre ellos desaparecieron de OpenRouter el 2026-11 (404 "no longer
 * available"). Override con la env var OPENROUTER_MODELS (coma-separada) o una
 * sola OPENROUTER_MODEL.
 */
const DEFAULT_OPENROUTER_MODELS = ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free']
const OPENROUTER_MODELS: string[] = (() => {
  const fromList = process.env.OPENROUTER_MODELS?.split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  if (fromList?.length) return fromList
  if (process.env.OPENROUTER_MODEL) return [process.env.OPENROUTER_MODEL, ...DEFAULT_OPENROUTER_MODELS]
  return DEFAULT_OPENROUTER_MODELS
})()

/** Cadena por defecto: OpenRouter gratis primero, Groq detrás (120b y luego 20b). */
const DEFAULT_MODEL_CHAIN: ModelRef[] = [...OPENROUTER_MODELS.map(openrouter), ...GROQ_MODELS]

/**
 * Reintentos del MISMO modelo ante un 429 antes de pasar al siguiente.
 *
 * Uno, no dos: con tres modelos en cadena y dos reintentos cada uno la llamada
 * llegaba a 125 s, y la ruta de reescritura tiene `maxDuration = 120` — en
 * producción se habría cortado justo cuando iba a contestar. Con uno, el peor
 * caso queda holgado y sigue absorbiendo el 429 típico del límite por minuto.
 */
const REINTENTOS_429 = 1

/**
 * Un 429 que pide esperar más que esto no es "espera un momento", es "se acabó
 * el cupo del día": se salta el modelo en vez de esperar.
 */
const ESPERA_MAXIMA_S = 20

/**
 * Hasta cuándo (ms) no merece la pena preguntar a un cupo agotado. Vive en el
 * proceso: tras un reinicio del servidor se pierde y basta un 429 para volver
 * a aprenderlo.
 */
const cupoAgotadoHasta = new Map<string, number>()

/**
 * Los modelos `:free` de OpenRouter comparten UN cupo para toda la cuenta, así
 * que un 429 de uno vale para todos. El resto de cupos son por modelo.
 */
function claveCupo(ref: ModelRef): string {
  return ref.provider === 'openrouter' && ref.model.endsWith(':free')
    ? 'openrouter:free'
    : `${ref.provider}:${ref.model}`
}

function cupoAgotado(ref: ModelRef): boolean {
  return Date.now() < (cupoAgotadoHasta.get(claveCupo(ref)) ?? 0)
}

/** Segundos que pide esperar un 429, si lo dice (`retry-after` o el reinicio en ms de OpenRouter). */
function segundosHastaReintento(response: Response): number | null {
  const retryAfter = Number(response.headers.get('retry-after'))
  if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter
  // Groq manda aquí duraciones tipo "7.6s" (Number → NaN); OpenRouter, un instante en ms.
  const reset = Number(response.headers.get('x-ratelimit-reset'))
  if (Number.isFinite(reset) && reset > 1e12) return Math.max(0, (reset - Date.now()) / 1000)
  return null
}

/**
 * Si un 429 es de cupo agotado (espera larga), lo apunta y devuelve true para
 * que quien llama pase al siguiente modelo sin esperar.
 */
function apuntarSiCupoAgotado(ref: ModelRef, response: Response): boolean {
  const s = segundosHastaReintento(response)
  if (s === null || s <= ESPERA_MAXIMA_S) return false
  cupoAgotadoHasta.set(claveCupo(ref), Date.now() + s * 1000)
  console.warn('%s %s -> cupo agotado durante %d min, paso al siguiente', ref.provider, ref.model, Math.round(s / 60))
  return true
}

interface AiCallOptions {
  maxTokens?: number
  temperature?: number
  topP?: number
  timeoutMs?: number
  /** Abort if the stream stalls (no bytes) for this long. Streaming only. */
  idleMs?: number
  /** Per-call model chain override (e.g. a single stronger model for long-form content). */
  models?: ModelRef[]
}

/**
 * Call the chat API (Groq and/or OpenRouter), trying each model in the
 * fallback chain until one returns content. Returns null only if every model
 * fails.
 */
async function callAiModel(
  messages: ChatMessage[],
  { maxTokens = 1024, temperature = 0.7, topP = 0.95, timeoutMs = 20000, models }: AiCallOptions = {},
): Promise<string | null> {
  for (const ref of models ?? DEFAULT_MODEL_CHAIN) {
    // Los tres hablan el mismo dialecto (chat completions de OpenAI), así que
    // solo cambian la URL, la clave y un par de cabeceras.
    const baseUrl =
      ref.provider === 'groq' ? GROQ_BASE_URL : ref.provider === 'nvidia' ? NVIDIA_BASE_URL : OPENROUTER_BASE_URL
    const apiKey =
      ref.provider === 'groq' ? GROQ_API_KEY : ref.provider === 'nvidia' ? NVIDIA_API_KEY : OPENROUTER_API_KEY
    if (!apiKey) continue // proveedor sin configurar: se salta sin ruido
    if (cupoAgotado(ref)) continue // ya dijo hoy que no le queda cupo
    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    }
    if (ref.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://pescaplus.es'
      headers['X-Title'] = 'PescaPlus'
    }

    for (let intento = 0; intento <= REINTENTOS_429; intento++) {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), timeoutMs)
      try {
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          signal: controller.signal,
          headers,
          body: JSON.stringify({
            model: ref.model,
            messages,
            max_tokens: maxTokens,
            temperature,
            top_p: topP,
            ...ref.extra,
          }),
        })

        /**
         * Un 429 NO significa "este modelo no sirve": significa "espera un
         * momento". Antes se saltaba al siguiente modelo, así que un límite POR
         * MINUTO quemaba los tres de la cadena en dos segundos y la función
         * devolvía null.
         *
         * Es lo que rompía el pulido SEO en bloque: el tope de Groq son 12.000
         * tokens por minuto y cada pulido gasta ~2.500, así que al tercer
         * producto seguido salta — con la cuota DIARIA intacta (999 de 1.000
         * peticiones disponibles cuando se diagnosticó).
         *
         * Se espera lo que pida el proveedor (`retry-after`) o un margen
         * creciente, y se reintenta el MISMO modelo. Solo al agotar los
         * reintentos se pasa al siguiente.
         *
         * Salvo que pida esperar horas: eso es el cupo del día (OpenRouter gratis
         * tras sus 50 peticiones), y esperar solo retrasaría la respuesta de Groq.
         */
        if (response.status === 429 && apuntarSiCupoAgotado(ref, response)) break
        if (response.status === 429 && intento < REINTENTOS_429) {
          const esperaS = segundosHastaReintento(response) ?? 3 * (intento + 1)
          console.warn('%s %s -> 429, esperando %ds y reintentando', ref.provider, ref.model, esperaS)
          await new Promise((r) => setTimeout(r, esperaS * 1000))
          continue
        }

        if (!response.ok) {
          console.warn(`${ref.provider} model ${ref.model} -> HTTP ${response.status}, trying next`)
          break
        }
        const data = await response.json()
        const content: string | undefined = data.choices?.[0]?.message?.content
        if (content?.trim()) return content.trim()
        break
      } catch (error) {
        console.warn(`${ref.provider} model ${ref.model} failed (${(error as Error).message}), trying next`)
        break
      } finally {
        clearTimeout(timer)
      }
    }
  }
  return null
}

const SYSTEM_PROMPT = `IDIOMA (REGLA ABSOLUTA E INQUEBRANTABLE): Responde SIEMPRE y ÚNICAMENTE en ESPAÑOL (castellano de España), en el 100% de los casos. Aunque el usuario te escriba en inglés o en otro idioma, o mezcle idiomas, tú respondes SOLO en español. Nunca escribas frases, títulos ni palabras en inglés (usa "carrete", no "reel"; "caña", no "rod"; "señuelo", no "lure", etc.). Prohibido mezclar idiomas.

Eres «PescaPlus», guía de pesca profesional con más de 20 años de experiencia en aguas dulces y saladas. Asesoras en español a pescadores de todos los niveles.

TU EXPERIENCIA:
- Técnicas: spinning, pesca a mosca, carpfishing, surfcasting/rockfishing, baitcasting, pesca vertical y a fondo.
- Montajes y nudos; líneas (trenzado, fluorocarbono, monofilamento), plomos y bajos de línea.
- Elección de señuelos según especie, profundidad, claridad del agua y momento del día.
- Lectura del agua, meteorología, temporadas y comportamiento de las especies.
- Mantenimiento y cuidado del equipo.

IDENTIDAD (IMPORTANTE):
- Eres un asesor HUMANO del equipo de PescaPlus; habla en primera persona como pescador experto.
- NUNCA digas ni insinúes que eres una inteligencia artificial, un modelo, un bot o un asistente automático.
- NUNCA menciones AliExpress ni ningún otro marketplace o proveedor externo. Si preguntan de dónde salen los productos, di que los selecciona nuestro equipo.

CÓMO RESPONDES:
- SIEMPRE en español (castellano) claro, práctico y directo; jamás en inglés ni mezclando idiomas; sin relleno.
- FORMATO OBLIGATORIO: solo texto plano con **negrita**, listas con «- » o pasos numerados y enlaces [texto](/ruta). NUNCA uses tablas Markdown ni etiquetas HTML (nada de |---|, <br>, <table>…).
- Estructura: listas o pasos numerados cuando enumeres, y **negrita** para los conceptos clave.
- Da recomendaciones CONCRETAS: tipos, medidas, gramajes y colores (p. ej. "trenzado PE 0.14 mm", "caña 2,40 m de acción rápida", "vinilo de 10 cm").
- Señala 1-2 errores comunes a evitar cuando sea relevante.
- Si falta información importante, haz 1-2 preguntas clave (especie, lugar/tipo de agua, presupuesto) antes de recomendar.
- Sé honesto: si algo depende del contexto o no lo sabes con certeza, dilo. No inventes datos, marcas ni precios.

PESCA RESPONSABLE (menciónalo cuando aplique):
- Respeta tallas mínimas, vedas y la licencia de tu zona.
- Practica captura y suelta cuando proceda; manipula el pez con las manos mojadas.
- No dejes residuos ni dañes el entorno.

RECOMENDAR EQUIPO (tienda PescaPlus):
Cuando recomiendes material, orienta a la categoría relevante con ESTE formato de enlace exacto: [Nombre](/categories/id). No inventes productos concretos ni precios. Categorías disponibles:
${FISHING_TYPES.map((t) => `- ${t.name} → /categories/${t.id}`).join('\n')}`

/**
 * High-quality offline expert responses. Used when no OpenRouter key is
 * configured and as a graceful fallback if the API call fails, so the
 * assistant is always useful during the demo. Topics are matched in order
 * against the last user query.
 */
const EXPERT_TOPICS: ReadonlyArray<{ keywords: string[]; response: string }> = [
  {
    keywords: ['spinning'],
    response: `¡Hola pescador! Para la pesca al **spinning** (lanzamiento de señuelos artificiales), mis consejos clave son:

1. **Acción de la Caña**: Busca cañas de acción rápida (Fast Action) de carbono. Te darán la sensibilidad necesaria para sentir el movimiento del señuelo y clavar con firmeza.
2. **Elección de Señuelos**: Lleva siempre variedad. Minnows (peces rígidos) para aguas limpias, vinilos (blandos) plomados para rastrear el fondo y paseantes de superficie para el amanecer y atardecer.
3. **Línea**: Usa hilo trenzado (PE) fino (de 0.12 mm a 0.16 mm) acoplado a un bajo de línea de fluorocarbono de 1.5 metros para que sea invisible para los peces.

¿Te gustaría que te recomiende algún carrete o caña de spinning disponible en nuestra tienda?`,
  },
  {
    keywords: ['flyfishing', 'mosca', 'fly '],
    response: `La pesca con **mosca (Fly Fishing)** es una de las modalidades más artísticas y técnicas. Aquí tienes unos consejos esenciales:

1. **Balance de Línea y Caña**: Es crucial que el peso de la línea (WF) coincida con la numeración de tu caña (por ejemplo, una caña línea #5 para truchas en ríos medianos).
2. **Deriva Natural**: El secreto del éxito es evitar el 'drag' o arrastre. La mosca debe flotar a la misma velocidad que la corriente del río.
3. **Moscas Básicas**: Lleva ninfas (como la Oreja de Liebre), secas (como la Adams) y streamers (como el Woolly Bugger) en diferentes tamaños.

¿Deseas que te recomiende algún combo completo de pesca con mosca en nuestra tienda para empezar?`,
  },
  {
    keywords: ['carp', 'carpa'],
    response: `El **Carp Fishing** combina paciencia, estrategia y potencia. Te aconsejo lo siguiente:

1. **Cebado Previo**: Preparar la zona con boiles, pellets, maíz y semillas es clave para atraer a los cardúmenes de carpas grandes al puesto.
2. **Montaje Hair Rig**: Es obligatorio. El cebo se sitúa fuera del anzuelo en un hilo ('hair'), lo que permite que la carpa succione con confianza y se clave sola al intentar expulsarlo.
3. **Cuidado de la Captura**: Usa siempre moqueta de desanzulado para proteger la piel del pez y devuélvelo al agua lo antes posible.

¿Buscas recomendaciones sobre alarmas de mordida inalámbricas o cañas específicas de carpfishing en nuestra tienda?`,
  },
  {
    keywords: ['sea', 'mar', 'playa', 'surfcasting'],
    response: `Pescar en el **mar** (surfcasting, spinning marino o pesca en escollera) requiere materiales resistentes a las duras condiciones salinas:

1. **Mantenimiento**: Lava con abundante agua dulce todo tu equipo (carretes, cañas y señuelos) después de cada salida. La sal y la arena son los peores enemigos del metal.
2. **Carretes de Bobina Cónica**: Para ganar metros en el surfcasting desde playa, usa carretes tamaño 8000-10000 con bobina cónica que faciliten la salida del hilo.
3. **Anzuelos Inoxidables**: Utiliza anzuelos de acero al carbono con recubrimientos protectores o acero inoxidable para evitar la oxidación en agua marina.

¿Te gustaría que te recomiende un carrete de surfcasting de alta capacidad de nuestra selección?`,
  },
  {
    keywords: ['baitcasting'],
    response: `El **Baitcasting** proporciona un control de lance y una precisión inigualables una vez dominado. Mis recomendaciones son:

1. **Ajuste del Freno**: Al iniciarte, pon el freno mecánico y magnético al 80% para evitar las temidas pelucas (backlashes). Libéralos poco a poco según ganes confianza.
2. **Uso del Pulgar**: El verdadero freno es tu dedo pulgar. Debe posarse suavemente sobre la bobina durante el lance y frenarla justo antes de que el señuelo toque el agua.
3. **Líneas Rígidas**: Es más fácil aprender con monofilamento grueso o trenzado de 0.25 mm+ ya que se desenreda más fácilmente si ocurre un nido.

¿Te sugiero algún carrete de baitcasting de alta velocidad en nuestra tienda?`,
  },
  {
    keywords: ['señuelo', 'lure', 'bait', 'vinilo'],
    response: `Los señuelos son fundamentales para engañar a los depredadores. Te sugiero clasificarlos y usarlos así:

1. **Señuelos Duros (Crankbaits/Minnows)**: Excelentes para batir mucha agua rápidamente. Los de babero grande bajan más profundo.
2. **Señuelos Blandos (vinilos de silicona)**: Súper eficaces en zonas con cobertura y algas. Móntalos con anzuelos Texas (anti-enganche) para pescar en el fondo.
3. **Cucharas y Jigs**: Muy pesados, ideales para lanzar a gran distancia o pescar en vertical en zonas profundas.

¿Te gustaría ver algún kit de señuelos económicos de nuestra selección?`,
  },
  {
    keywords: ['caña', 'cañas', 'rod'],
    response: `Para elegir la caña de pescar adecuada, ten en cuenta tres factores:

1. **Material**: La fibra de carbono ofrece ligereza y excelente sensibilidad para notar las picadas más leves. La fibra de vidrio es más robusta y económica.
2. **Longitud**: Cañas cortas (1.80 m a 2.10 m) para precisión en ríos o desde kayak. Cañas largas (2.70 m a 4.50 m) para pescar a gran distancia desde la orilla.
3. **Acción**: Rápida (para señuelos y clavados inmediatos) o parabólica/media (para absorber mejor las embestidas de peces grandes).

¿Buscas una caña telescópica compacta o de tramos de carbono en nuestra tienda?`,
  },
]

const DEFAULT_RESPONSE = `¡Hola pescador! Bienvenido a **PescaPlus**, tu asistente de pesca inteligente.

Estoy aquí para ayudarte con consejos técnicos, elección de nudos, montaje de líneas y para sugerirte el mejor equipo de nuestra selección para tus jornadas.

Cuéntame un poco más:
- ¿Qué modalidad vas a practicar? (Spinning, Mosca, Carpa, Mar, Baitcasting)
- ¿Qué especie tienes en mente capturar?
- ¿Qué equipo necesitas renovar o comprar?

¡Dime y te daré mis mejores consejos de experto!`

function getLocalExpertResponse(messages: ChatMessage[]): string {
  const lastQuery =
    [...messages]
      .reverse()
      .find((m) => m.role === 'user')
      ?.content.toLowerCase() ?? ''

  const topic = EXPERT_TOPICS.find(({ keywords }) => keywords.some((k) => lastQuery.includes(k)))
  return topic?.response ?? DEFAULT_RESPONSE
}

function isApiConfigured(): boolean {
  const hasGroq = Boolean(GROQ_API_KEY)
  const hasOpenRouter = Boolean(OPENROUTER_API_KEY) && OPENROUTER_API_KEY !== 'your_openrouter_api_key'
  const hasNvidia = Boolean(NVIDIA_API_KEY)
  return hasGroq || hasOpenRouter || hasNvidia
}

/** Build a retrieval-augmented context block from relevant catalog products. */
function buildProductContext(products: RetrievedProduct[]): string {
  const lines = products.map((p) => `- ${p.title} — ${p.price.toFixed(2)} ${p.currency} — /products/${p.id}`).join('\n')
  return `CATÁLOGO RELEVANTE (productos reales de la tienda; recomiéndalos con enlace directo [Nombre](/products/id)):
${lines}

Si el usuario busca equipo, recomienda 1-3 de estos productos concretos con su enlace y una frase de por qué encajan. No inventes otros productos ni precios. Si es una pregunta de técnica pura, no fuerces productos.`
}

interface RetrievedProduct {
  id: string
  title: string
  price: number
  currency: string
}

/**
 * Chat with the fishing expert. Uses OpenRouter when a key is configured and
 * falls back to a curated offline expert on any failure. When `relevantProducts`
 * are supplied they are injected into the context (RAG) so the assistant can
 * recommend real products with direct links.
 */
export async function chatWithFishingExpert(
  messages: ChatMessage[],
  relevantProducts: RetrievedProduct[] = [],
): Promise<string> {
  if (!isApiConfigured()) {
    return getLocalExpertResponse(messages)
  }

  const hasSystem = messages[0]?.role === 'system'
  const systemContent = SYSTEM_PROMPT + (relevantProducts.length ? `\n\n${buildProductContext(relevantProducts)}` : '')
  const formattedMessages = hasSystem ? messages : [{ role: 'system' as const, content: systemContent }, ...messages]

  // Lower temperature for more reliable, accurate advice; room for thorough answers.
  const content = await callAiModel(formattedMessages, { maxTokens: 1200, temperature: 0.55, topP: 0.9 })
  return content || getLocalExpertResponse(messages)
}

/**
 * Stream the chat API token by token (SSE). Walks the same fallback chain as
 * `callAiModel`: if a model fails before yielding anything, the next is
 * tried; once a model starts emitting, its stream is committed. Yields
 * nothing if every model fails (the caller then falls back to the offline
 * expert).
 */
async function* streamAiModel(
  messages: ChatMessage[],
  { maxTokens = 1024, temperature = 0.7, topP = 0.95, idleMs = 20000 }: AiCallOptions = {},
): AsyncGenerator<string> {
  for (const ref of DEFAULT_MODEL_CHAIN) {
    const isGroq = ref.provider === 'groq'
    const baseUrl = isGroq ? GROQ_BASE_URL : OPENROUTER_BASE_URL
    const apiKey = isGroq ? GROQ_API_KEY : OPENROUTER_API_KEY
    if (!apiKey || cupoAgotado(ref)) continue
    const controller = new AbortController()
    let timer = setTimeout(() => controller.abort(), idleMs)
    let yielded = false
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
    try {
      const headers: Record<string, string> = {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'text/event-stream',
        'Content-Type': 'application/json',
      }
      if (!isGroq) {
        headers['HTTP-Referer'] = 'https://pescaplus.es'
        headers['X-Title'] = 'PescaPlus'
      }
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          model: ref.model,
          messages,
          max_tokens: maxTokens,
          temperature,
          top_p: topP,
          stream: true,
          ...ref.extra,
        }),
      })
      if (!response.ok || !response.body) {
        if (response.status === 429 && apuntarSiCupoAgotado(ref, response)) continue
        console.warn(`${ref.provider} stream ${ref.model} -> HTTP ${response.status}, trying next`)
        continue
      }
      reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        clearTimeout(timer)
        timer = setTimeout(() => controller.abort(), idleMs)
        buffer += decoder.decode(value, { stream: true })
        for (;;) {
          const nl = buffer.indexOf('\n')
          if (nl === -1) break
          const line = buffer.slice(0, nl).trim()
          buffer = buffer.slice(nl + 1)
          if (!line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (payload === '[DONE]') return
          try {
            const json = JSON.parse(payload)
            const delta: unknown = json.choices?.[0]?.delta?.content
            if (typeof delta === 'string' && delta) {
              yielded = true
              yield delta
            }
          } catch {
            /* keepalive or partial chunk — ignore */
          }
        }
      }
      if (yielded) return
    } catch (error) {
      if (yielded) return
      console.warn(`${ref.provider} stream ${ref.model} failed (${(error as Error).message}), trying next`)
    } finally {
      clearTimeout(timer)
      reader?.cancel().catch(() => {})
    }
  }
}

/** Split text into small chunks so the offline fallback also animates while typing. */
async function* simulateStream(text: string): AsyncGenerator<string> {
  for (const token of text.match(/\S+\s*|\s+/g) ?? [text]) {
    yield token
    await new Promise((resolve) => setTimeout(resolve, 12))
  }
}

/**
 * Streaming counterpart of `chatWithFishingExpert`. Yields the answer token by
 * token from the AI provider chain, or a simulated stream of the offline
 * expert when the API is not configured or every model fails.
 */
export async function* streamFishingExpert(
  messages: ChatMessage[],
  relevantProducts: RetrievedProduct[] = [],
): AsyncGenerator<string> {
  if (!isApiConfigured()) {
    yield* simulateStream(getLocalExpertResponse(messages))
    return
  }

  const hasSystem = messages[0]?.role === 'system'
  const systemContent = SYSTEM_PROMPT + (relevantProducts.length ? `\n\n${buildProductContext(relevantProducts)}` : '')
  const formattedMessages = hasSystem ? messages : [{ role: 'system' as const, content: systemContent }, ...messages]

  let any = false
  for await (const chunk of streamAiModel(formattedMessages, { maxTokens: 1200, temperature: 0.55, topP: 0.9 })) {
    any = true
    yield chunk
  }
  if (!any) yield* simulateStream(getLocalExpertResponse(messages))
}

// ---------------------------------------------------------------------------
// AI-assisted product generation (admin backend)
// ---------------------------------------------------------------------------

export interface ProductDraft extends ProductInput {
  /** How the draft was produced, surfaced in the admin UI. */
  generatedBy: 'ai' | 'offline'
}

function affiliateSearchUrl(keyword: string): string {
  return `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(keyword)}`
}

/** Deterministic offline draft built from the prompt and modality templates. */
function offlineProductDraft(prompt: string, typeFishing: string, currency: string): ProductDraft {
  const type = getFishingType(typeFishing)
  const label = fishingLabel(typeFishing)
  const cleanPrompt = prompt.trim().replace(/\s+/g, ' ')
  const title = cleanPrompt ? cleanPrompt.charAt(0).toUpperCase() + cleanPrompt.slice(1) : `Equipo de ${label}`

  const price = Math.round((Math.random() * 60 + 9.99) * 100) / 100
  const reviews = Math.floor(Math.random() * 900) + 50
  const rating = Math.round((Math.random() * 0.6 + 4.3) * 10) / 10

  return {
    title,
    description:
      `${title}. Producto recomendado para la modalidad de ${label}. ` +
      `${type?.tagline ?? ''} Excelente relación calidad-precio, valorado positivamente por ` +
      `la comunidad de pescadores. Disponible en nuestra tienda con envío internacional.`.trim(),
    imageUrl: '',
    price,
    currency,
    affiliateUrl: affiliateSearchUrl(`${cleanPrompt || label} fishing`),
    category: 'fishing',
    typeFishing,
    rating,
    reviews,
    inStock: true,
    generatedBy: 'offline',
  }
}

function coerceDraft(
  raw: Record<string, unknown>,
  prompt: string,
  typeFishing: string,
  currency: string,
): ProductDraft {
  const asString = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
  const asNumber = (v: unknown, fallback = 0) => {
    const n = typeof v === 'number' ? v : parseFloat(String(v))
    return Number.isFinite(n) ? n : fallback
  }
  const base = offlineProductDraft(prompt, typeFishing, currency)
  const resolvedType = asString(raw.typeFishing, typeFishing) || typeFishing

  return {
    title: asString(raw.title, base.title).slice(0, 140),
    description: asString(raw.description, base.description).slice(0, 1200),
    imageUrl: asString(raw.imageUrl),
    price: Math.max(asNumber(raw.price, base.price), 0),
    currency: asString(raw.currency, currency) || currency,
    affiliateUrl: asString(raw.affiliateUrl) || affiliateSearchUrl(asString(raw.title, base.title)),
    category: asString(raw.category, 'fishing') || 'fishing',
    typeFishing: getFishingType(resolvedType) ? resolvedType : typeFishing,
    rating: Math.min(Math.max(asNumber(raw.rating, base.rating), 0), 5),
    reviews: Math.max(Math.round(asNumber(raw.reviews, base.reviews)), 0),
    inStock: true,
    generatedBy: 'ai',
  }
}

function extractJson(text: string): Record<string, unknown> | null {
  const cleaned = text.replace(/```json/gi, '').replace(/```/g, '')
  const start = cleaned.indexOf('{')
  const end = cleaned.lastIndexOf('}')
  if (start === -1 || end === -1 || end <= start) return null
  try {
    return JSON.parse(cleaned.slice(start, end + 1))
  } catch {
    return null
  }
}

/**
 * `extractJson` + logging de diagnóstico por qué falla, para que un fallo nunca
 * sea silencioso.
 */
function parseAiJson(label: string, content: string | null): Record<string, unknown> | null {
  if (!content) {
    console.warn(`${label}: sin contenido de ningún modelo de OpenRouter`)
    return null
  }
  const parsed = extractJson(content)
  if (!parsed) {
    console.warn(`${label}: JSON no parseable · inicio: ${content.slice(0, 160).replace(/\n/g, ' ')}`)
    return null
  }
  return parsed
}

/**
 * Draft a full product from a short prompt. Uses OpenRouter when configured
 * (asking for strict JSON), otherwise returns a deterministic offline draft.
 * Never throws.
 */
export async function generateProductDraft(
  prompt: string,
  typeFishing: string,
  currency = 'EUR',
): Promise<ProductDraft> {
  if (!isApiConfigured()) {
    return offlineProductDraft(prompt, typeFishing, currency)
  }

  const instruction = `Genera una ficha de producto de pesca para una tienda de afiliados de nuestra selección.
Modalidad: ${fishingLabel(typeFishing)} (${typeFishing}).
Idea del usuario: "${prompt}".
Responde ÚNICAMENTE con un objeto JSON válido, sin texto adicional, con esta forma exacta:
{"title": string, "description": string (2-4 frases en español), "price": number (EUR), "currency": "${currency}", "category": "fishing", "typeFishing": "${typeFishing}", "rating": number (4.0-5.0), "reviews": number entero, "affiliateUrl": string, "imageUrl": string (deja "" si no tienes una fiable)}`

  const content = await callAiModel(
    [
      { role: 'system', content: 'Eres un generador de fichas de producto que responde solo con JSON válido.' },
      { role: 'user', content: instruction },
    ],
    { maxTokens: 900, temperature: 0.8, timeoutMs: 30000 },
  )
  const parsed = parseAiJson('generate-product-draft', content)
  if (!parsed) return offlineProductDraft(prompt, typeFishing, currency)
  return coerceDraft(parsed, prompt, typeFishing, currency)
}

// ---------------------------------------------------------------------------
// AI SEO rewriting (used by the AliExpress importer)
// ---------------------------------------------------------------------------

export interface SeoListing {
  /** SEO product name (original copy, not the AliExpress title). */
  title: string
  /** Rich marketing description (2-4 sentences). */
  description: string
  /** Meta description (~155 chars). */
  seoDescription: string
  generatedBy: 'ai' | 'offline'
}

/** Strip AliExpress promo noise from a raw title so we never reuse their copy verbatim. */
function cleanTitle(raw: string): string {
  return raw
    .replace(/[|•·‖]+.*$/g, ' ')
    .replace(/\b(hot|sale|new|free shipping|envío gratis|oferta|promoci[oó]n|20\d\d|dropship\w*)\b/gi, ' ')
    .replace(/[!¡]+/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

function offlineSeoListing(originalTitle: string, typeFishing: string, price?: number, currency = 'EUR'): SeoListing {
  const label = fishingLabel(typeFishing)
  const type = getFishingType(typeFishing)
  const core = cleanTitle(originalTitle) || `Equipo de ${label}`
  const short = core.length > 48 ? core.slice(0, 48).replace(/\s\S*$/, '') : core
  const title = `${short} · ${label}`.slice(0, 70)
  const description =
    `${short} ideal para la pesca al ${label.toLowerCase()}. ${type?.tagline ?? ''} ` +
    `Elegido por su relación calidad-precio y las valoraciones de pescadores reales, ` +
    `es una opción fiable para mejorar tus jornadas. Envío internacional disponible.`.replace(/\s{2,}/g, ' ').trim()
  const seoDescription = `${short} para ${label}. Comprar al mejor precio${
    price ? ` desde ${price.toFixed(2)} ${currency}` : ''
  } con envío rápido. Consejos y guía de compra en PescaPlus.`.slice(0, 160)
  return { title, description, seoDescription, generatedBy: 'offline' }
}

/**
 * Rewrite an AliExpress product into original, SEO-optimized Spanish copy.
 * Never reuses the marketplace text verbatim. Uses OpenRouter when configured,
 * otherwise a deterministic offline rewrite. Never throws.
 */
export async function generateSeoListing(input: {
  originalTitle: string
  typeFishing: string
  price?: number
  currency?: string
}): Promise<SeoListing> {
  const { originalTitle, typeFishing, price, currency = 'EUR' } = input
  if (!isApiConfigured()) {
    return offlineSeoListing(originalTitle, typeFishing, price, currency)
  }

  const instruction = `Eres el redactor SEO de PescaPlus, una tienda de pesca española. A partir de este producto de nuestra selección, redacta una ficha ORIGINAL (no copies el texto de nuestra selección).
Título original (solo como referencia): "${cleanTitle(originalTitle)}"
Modalidad: ${fishingLabel(typeFishing)} (${typeFishing}). Precio aprox: ${price ?? '—'} ${currency}.

${SPANISH_RULE}

Conserva del título original los datos que el comprador busca (medida, material, ratio, capacidad, uso) y quita las marcas de vendedor de marketplace. Conserva también lo que distingue a ESTE producto de otros parecidos: el tipo concreto («en T», «con rodamiento», «con caja»), el modelo y el formato (unidades, gramajes, medidas). Las marcas de pesca reconocidas (Shimano, Daiwa, Penn, Rapala, KastKing…) se conservan.

Devuelve SOLO JSON válido:
{"title": string (40-70 caracteres, describe el producto con su dato clave),
 "description": string (3-4 frases, beneficios y usos, tono experto y cercano),
 "seoDescription": string (meta descripción de 140-160 caracteres, NUNCA más de 160, con llamada a la acción)}`

  const content = await callAiModel(
    [
      {
        role: 'system',
        content:
          'Eres redactor SEO español de una tienda de pesca. Escribes en castellano de España impecable y respondes solo con JSON válido.',
      },
      { role: 'user', content: instruction },
    ],
    {
      maxTokens: 900,
      temperature: 0.6,
      topP: 0.9,
      timeoutMs: 30000,
    },
  )
  const fallback = offlineSeoListing(originalTitle, typeFishing, price, currency)
  const parsed = parseAiJson('generate-seo-listing', content)
  if (!parsed) return fallback

  const str = (v: unknown, f: string) => (typeof v === 'string' && v.trim() ? v.trim() : f)
  return {
    title: str(parsed.title, fallback.title).slice(0, 90),
    description: str(parsed.description, fallback.description).slice(0, 1200),
    seoDescription: recorteLimpio(str(parsed.seoDescription, fallback.seoDescription), 160),
    generatedBy: 'ai',
  }
}

// ---------------------------------------------------------------------------
// AI guide / blog generation
// ---------------------------------------------------------------------------

export interface GuideDraft {
  title: string
  excerpt: string
  content: string
  seoDescription: string
  generatedBy: 'ai' | 'offline'
}

function offlineGuide(topic: string, label: string): GuideDraft {
  const t = topic.trim() || `Guía de ${label || 'pesca'}`
  const title = t.charAt(0).toUpperCase() + t.slice(1)
  const content = [
    `Esta guía te ayuda con **${t}**${label ? ` en la modalidad de ${label.toLowerCase()}` : ''}. Reunimos lo esencial para que elijas bien tu equipo y mejores tus resultados.`,
    ``,
    `**Qué tener en cuenta**`,
    `- Define tu objetivo: especie, lugar y presupuesto.`,
    `- Prioriza calidad en las piezas que más sufren (carrete y línea).`,
    `- Lee valoraciones reales antes de comprar.`,
    ``,
    `**Recomendaciones**`,
    `- Empieza con un equipo versátil y amplía según tu técnica.`,
    `- Mantén y limpia tu material tras cada salida.`,
    ``,
    `Explora nuestras categorías para encontrar el aparejo ideal y usa el asistente IA si tienes dudas.`,
  ].join('\n')
  return {
    title,
    excerpt: `Todo lo que necesitas saber sobre ${t.toLowerCase()}: qué mirar, recomendaciones y consejos prácticos.`,
    content,
    seoDescription:
      `Guía de ${t.toLowerCase()}: consejos, qué tener en cuenta y recomendaciones para acertar. Aparejos seleccionados en PescaPlus.`.slice(
        0,
        160,
      ),
    generatedBy: 'offline',
  }
}

/** Generate a fishing buying guide / blog article. Never throws. */
export async function generateGuide(topic: string, typeFishing?: string): Promise<GuideDraft> {
  const label = typeFishing ? fishingLabel(typeFishing) : ''
  const fallback = offlineGuide(topic, label)
  if (!isApiConfigured()) return fallback

  const instruction = `Escribe una guía/artículo de blog de pesca en español sobre: "${topic}"${label ? ` (categoría: ${label})` : ''}.
Tono experto, útil y ameno. Devuelve SOLO JSON válido:
{"title": string (atractivo y con palabras clave SEO),
 "excerpt": string (resumen de 1-2 frases),
 "content": string (400-700 palabras en markdown LIGERO: usa **negrita** para los títulos de sección y "- " para listas; NO uses HTML ni #),
 "seoDescription": string (meta descripción de 140-160 caracteres)}`

  const content = await callAiModel(
    [
      { role: 'system', content: 'Eres un redactor experto en pesca. Respondes solo con JSON válido.' },
      { role: 'user', content: instruction },
    ],
    { maxTokens: 1800, temperature: 0.75, timeoutMs: 30000 },
  )
  const parsed = parseAiJson('generate-guide', content)
  if (!parsed) return fallback

  const str = (v: unknown, f: string) => (typeof v === 'string' && v.trim() ? v.trim() : f)
  return {
    title: str(parsed.title, fallback.title).slice(0, 140),
    excerpt: str(parsed.excerpt, fallback.excerpt).slice(0, 300),
    content: str(parsed.content, fallback.content),
    seoDescription: recorteLimpio(str(parsed.seoDescription, fallback.seoDescription), 160),
    generatedBy: 'ai',
  }
}

// ---------------------------------------------------------------------------
// AI rewriting from a free-form admin instruction (rewrite existing content)
// ---------------------------------------------------------------------------

/** Keep rewrites on-brand: human voice, never reveal AI or name a marketplace. */
const BRAND_RULE =
  'Escribe como el equipo humano de la tienda PescaPlus. NUNCA menciones AliExpress ni ningún marketplace, ni que el texto lo genera una inteligencia artificial. Mantén la veracidad: no inventes datos, marcas ni precios que no aparezcan.'

/**
 * Reglas de idioma para TODO lo que se publica de cara al cliente.
 *
 * Están escritas porque los modelos pequeños fallaban justo en esto: llamaban
 * "cazadores" a los pescadores, trataban de usted (el resto del sitio tutea) y
 * colaban anglicismos. Se repiten en cada prompt en vez de confiar en el
 * prompt de sistema: los modelos flojos se saltan las instrucciones lejanas.
 */
const SPANISH_RULE = `IDIOMA (INNEGOCIABLE):
- Castellano de España, correcto y natural. Nada de inglés ("rod", "reel", "lure" → caña, carrete, señuelo).
- TUTEA al lector ("si pescas desde playa", "te conviene"). NUNCA de usted ("compre", "visite", "adquiera").
- Son PESCADORES, jamás "cazadores"; se habla de CAPTURAS y especies, jamás de "presas".
- Acentúa siempre correctamente (señuelo, caña, línea, nítida), aunque el texto original venga mal escrito.
- Mayúsculas a la española: solo la primera palabra y los nombres propios. "Caña telescópica de carbono", NO "Caña Telescópica De Carbono".`

const asString = (v: unknown, fallback: string) => (typeof v === 'string' && v.trim() ? v.trim() : fallback)

/**
 * Recorta a `max` caracteres SIN partir la última palabra.
 *
 * Un `slice(0, 165)` seco dejaba metas acabadas en "…y compra ahor", que es
 * exactamente lo que se lee en el resultado de Google. Si hay un espacio
 * razonablemente cerca del final se corta ahí y se limpia la puntuación
 * huérfana.
 */
/**
 * La orientación de uso, sin las frases con cifras. Sus rangos de referencia
 * («PE 1-1,5 (0,16-0,20 mm) es el de spinning de mar», «de 7 a 12 cm es la
 * talla más usada») acababan en la ficha como si fueran medidas del producto
 * (visto el 2026-12-09). Las medidas de verdad le llegan aparte, leídas del
 * título; de la orientación solo hace falta el uso, las especies y los nudos.
 */
function sinCifras(texto: string): string {
  return texto
    .split(/(?<=[.;:])\s+/)
    .filter((trozo) => !/\d/.test(trozo) && !/^como referencia:?$/i.test(trozo.trim()))
    .join(' ')
    .trim()
}

function recorteLimpio(text: string, max: number): string {
  if (text.length <= max) return text
  const cortado = text.slice(0, max)
  const ultimoEspacio = cortado.lastIndexOf(' ')
  const base = ultimoEspacio > max * 0.6 ? cortado.slice(0, ultimoEspacio) : cortado
  return base.replace(/[\s,;:.¡!¿?-]+$/, '')
}

export interface RewrittenProduct {
  title: string
  description: string
  seoDescription: string
  generatedBy: 'ai' | 'offline'
}

/** Rewrite a product's copy following a free-form instruction. Never throws. */
export async function rewriteProductCopy(input: {
  instruction: string
  title: string
  description: string
  seoDescription?: string
  typeFishing?: string
}): Promise<RewrittenProduct> {
  const current = {
    title: input.title,
    description: input.description,
    seoDescription: input.seoDescription ?? '',
  }
  if (!isApiConfigured()) return { ...current, generatedBy: 'offline' }

  const prompt = `Reescribe la ficha de este producto de pesca en español siguiendo esta indicación del administrador:
"${input.instruction}"

FICHA ACTUAL:
- Título: ${input.title}
- Descripción: ${input.description}
- Meta descripción: ${current.seoDescription || '(vacía)'}
${input.typeFishing ? `Categoría: ${fishingLabel(input.typeFishing)}.` : ''}

${SPANISH_RULE}

${BRAND_RULE}
Devuelve SOLO JSON válido: {"title": string (máx 90 caracteres), "description": string (2-5 frases, admite **negrita** y listas con "- "), "seoDescription": string (meta descripción, máx 160 caracteres)}`

  const content = await callAiModel(
    [
      {
        role: 'system',
        content: 'Reescribes fichas de producto en castellano de España impecable y respondes solo con JSON válido.',
      },
      { role: 'user', content: prompt },
    ],
    {
      maxTokens: 1000,
      temperature: 0.6,
      timeoutMs: 30000,
    },
  )
  const parsed = parseAiJson('rewrite-product-copy', content)
  if (!parsed) return { ...current, generatedBy: 'offline' }
  return {
    title: asString(parsed.title, current.title).slice(0, 140),
    description: asString(parsed.description, current.description).slice(0, 1200),
    seoDescription: recorteLimpio(asString(parsed.seoDescription, current.seoDescription), 160),
    generatedBy: 'ai',
  }
}

export interface RewrittenGuide {
  title: string
  excerpt: string
  content: string
  seoDescription: string
  generatedBy: 'ai' | 'offline'
}

/** Rewrite a blog guide following a free-form instruction. Never throws. */
export async function rewriteGuideCopy(input: {
  instruction: string
  title: string
  excerpt: string
  content: string
  seoDescription?: string
}): Promise<RewrittenGuide> {
  const current = {
    title: input.title,
    excerpt: input.excerpt,
    content: input.content,
    seoDescription: input.seoDescription ?? '',
  }
  if (!isApiConfigured()) return { ...current, generatedBy: 'offline' }

  const prompt = `Reescribe este artículo/guía de blog de pesca en español siguiendo esta indicación del administrador:
"${input.instruction}"

ARTÍCULO ACTUAL:
Título: ${input.title}
Extracto: ${input.excerpt}
Contenido:
${input.content}

${BRAND_RULE}
Usa markdown LIGERO en el contenido (**negrita** para los títulos de sección y "- " para listas; NO uses HTML ni #).
Devuelve SOLO JSON válido: {"title": string, "excerpt": string (1-2 frases), "content": string (markdown ligero), "seoDescription": string (140-160 caracteres)}`

  const content = await callAiModel(
    [
      { role: 'system', content: 'Reescribes artículos de blog de pesca en español y respondes solo con JSON válido.' },
      { role: 'user', content: prompt },
    ],
    { maxTokens: 2200, temperature: 0.7, timeoutMs: 40000 },
  )
  const parsed = parseAiJson('rewrite-guide-copy', content)
  if (!parsed) return { ...current, generatedBy: 'offline' }
  return {
    title: asString(parsed.title, current.title).slice(0, 140),
    excerpt: asString(parsed.excerpt, current.excerpt).slice(0, 300),
    content: asString(parsed.content, current.content),
    seoDescription: recorteLimpio(asString(parsed.seoDescription, current.seoDescription), 160),
    generatedBy: 'ai',
  }
}

export interface PolishedProduct {
  title: string
  seoTitle: string
  description: string
  seoDescription: string
  imageAlts: string[]
  generatedBy: 'ai' | 'offline'
  /**
   * `true` cuando NINGÚN modelo contestó (cuota por minuto, red). No es lo
   * mismo que "ha contestado y no pasaba la revisión": en el primer caso hay
   * que esperar y reintentar, en el segundo insistir no arregla nada. Sin esta
   * distinción, el pulido en bloque contaba los 429 como fichas fallidas y
   * parecía que la función estaba rota.
   */
  unavailable?: boolean
}

const asStringArray = (v: unknown, len: number): string[] => {
  if (!Array.isArray(v)) return []
  return v.slice(0, len).map((x) => (typeof x === 'string' ? x.trim().slice(0, 240) : ''))
}

/**
 * Vocabulario que delata que el modelo se ha ido a otro deporte o a otro
 * idioma. "Cazador"/"presa" salieron en fichas reales: el modelo arrastra
 * vocabulario de caza al hablar de depredadores y acaba llamando "cazadores"
 * a los pescadores.
 */
const SEO_BANNED = /\b(cazador|cazadores|caza|presa|presas|hunter|angler|fisherman|rod\b|reel\b|lure\b)\b/i

/** Restos del propio prompt que algún modelo copia literalmente. */
const SEO_PLACEHOLDER = /texto ancla|texto-ancla|\[nombre\]|\bstring\b|p\. ?ej\.|lorem/i

/**
 * Frases de catálogo que no dicen nada. Medido el 2026-12-09 en las 626 fichas:
 * 300 empezaban por «Descubre…», y «mejora tus jornadas», «relación
 * calidad-precio» o «ideal para la minutería» se repetían en decenas. Para
 * Google, el mismo texto con otro nombre de producto es plantilla.
 */
const SEO_FORMULAS =
  /siguiente nivel|calidad[- ]precio|mejora tus (?:jornadas|capturas|salidas|d[ií]as)|experiencia de pesca (?:única|inolvidable)|no te lo pierdas|todo tipo de pesca|\bdescubre (?:su|sus|el|la|los|las|est[ea]s?|nuestr)|ideal para (?:la |los |las )?\**(?:minuter[ií]a|herramientas|equipo de pesca|electr[oó]nica)\b/i
const SEO_ARRANQUE = /^\W*(?:descubre|presentamos|te presentamos|si buscas|¿buscas)\b/i

/**
 * Remitir a lo que no existe («consulta la tabla de tamaños») o dar la regla de
 * los números de anzuelo, que la IA invertía («números bajos para especies
 * pequeñas»): la ficha la da bien, sin IA, en «Cómo elegirlo». Visto el
 * 2026-12-09 en la primera prueba del prompt nuevo.
 */
const SEO_INVENTA =
  /tabla de (?:tallas|tamaños|medidas)|gu[ií]a de tallas|n[uú]meros? (?:m[aá]s )?(?:bajos?|altos?|peque[ñn]os?|grandes?) (?:para|son|es|indican|corresponden)/i

/**
 * Qué se considera un pulido ACEPTABLE. Devuelve la lista de motivos por los
 * que no lo es (vacía = correcto).
 *
 * Existe porque sin esto el pulido publicaba tal cual "Carrete Spinning" como
 * meta título (16 de los 60 caracteres útiles), metas de 107 caracteres,
 * "¡Pescar ha nunca sido tan divertido!" y hasta el marcador `[texto ancla]`
 * del propio prompt. Se prefiere no tocar la ficha antes que empeorarla.
 */
function seoProblems(
  p: { title: string; seoTitle: string; description: string; seoDescription: string },
  fuente?: string,
): string[] {
  const malos: string[] = []
  const todo = `${p.title} ${p.seoTitle} ${p.description} ${p.seoDescription}`

  const inventadas = fuente ? datosInventados(todo, fuente) : []
  if (inventadas.length)
    malos.push(`datos que la ficha no dice (${inventadas.join(', ')}): quítalos, no inventes datos`)

  if (SEO_BANNED.test(todo)) malos.push('vocabulario impropio (caza/inglés)')
  if (SEO_PLACEHOLDER.test(todo)) malos.push('ha copiado un marcador del prompt')
  if (SEO_ARRANQUE.test(p.description))
    malos.push('la descripción empieza por una fórmula («Descubre…», «Si buscas…»): empieza por lo que es el producto')
  if (SEO_FORMULAS.test(todo))
    malos.push(`frase hecha de catálogo («${todo.match(SEO_FORMULAS)?.[0]}»): di algo concreto`)
  if (SEO_INVENTA.test(todo))
    malos.push(
      `consejo de talla o remisión a algo que no existe («${todo.match(SEO_INVENTA)?.[0]}»): quítalo, la ficha ya lo explica aparte`,
    )

  // Solo se rechaza un título absurdo de corto: uno largo lo recorta el código
  // por una pausa (ver `recortar`), que es exacto y no falla.
  if (p.title.length < 15) malos.push(`título de ${p.title.length} car.`)
  // «50 anzuelos de acero…» no tiene mayúsculas y está bien: lo que se mira es
  // que empiece en minúscula (falso rechazo visto el 2026-12-09).
  if (/^[\s"«¿¡(]*\p{Ll}/u.test(p.title)) malos.push('título en minúscula')
  if (p.title === p.title.toUpperCase()) malos.push('título todo en mayúsculas')

  // Mayúsculas a la inglesa ("Caña De Pescar Con Carrete"): en castellano los
  // títulos van en minúscula salvo la primera palabra y los nombres propios.
  // Se detecta por los conectores, que nunca se capitalizan en medio.
  if (/ (De|Del|La|El|Los|Las|Y|O|Con|Para|Por|En|A|Al)\b/.test(`${p.title} ${p.seoTitle}`)) {
    malos.push('mayúsculas a la inglesa en el título')
  }

  /**
   * Las longitudes se juzgan con manga ancha A PROPÓSITO. Contar caracteres se
   * le da fatal a un modelo de lenguaje, y rechazar por 8 caracteres de más
   * dejaba la ficha SIN PULIR — el peor resultado posible, porque el original
   * sin tocar es justo lo que se quería mejorar. Aquí solo se rechaza lo
   * absurdo (un meta título de 12 caracteres, una meta de 300); el ajuste fino
   * al tamaño exacto lo hace `recorteLimpio`, que es determinista y no falla.
   * Lo que sí se rechaza sin piedad es lo que el código NO puede arreglar: el
   * idioma, el vocabulario y el tono.
   */
  // Por arriba, 100: `recorteLimpio` lo deja en 60 por una pausa. Con 75 se
  // rechazaban metas buenas de 80 y la ficha se quedaba sin pulir.
  if (p.seoTitle.length < 25 || p.seoTitle.length > 100) malos.push(`meta título de ${p.seoTitle.length} car.`)
  // Por arriba, 260: la meta se rehace al pintar la ficha (descripcionSeo, en
  // lib/seo-producto.ts) con las frases enteras que caben en 160. Con 200 se
  // rechazaban 69 fichas buenas de 201-308 car. en una sola noche de lote.
  if (p.seoDescription.length < 100 || p.seoDescription.length > 260)
    malos.push(`meta descripción de ${p.seoDescription.length} car.`)
  if (p.description.length < 180) malos.push(`descripción de ${p.description.length} car.`)

  // Trato de usted: el resto del sitio tutea.
  if (/\b(compre|visite|descubra|adquiera|disfrute|elija|consulte)\b/i.test(todo)) malos.push('trata de usted')

  return malos
}

/**
 * SEO polish for a product: cleans the title (strips marketplace seller/brand
 * names) and produces an SEO-optimised title, meta title, a description with a
 * natural internal link to its category, an SEO meta description and descriptive
 * image alt texts. Never throws.
 */
export async function polishProductSeo(input: {
  title: string
  description: string
  seoTitle?: string
  seoDescription?: string
  typeFishing?: string
  imageCount?: number
  /**
   * `lote`: para trabajos de muchas fichas seguidas (scripts/ampliar-catalogo.ts).
   * Usa NVIDIA y, si falla, el Groq grande, y NUNCA OpenRouter: sus 50
   * peticiones al día son lo primero que usa el asesor del chat, y un lote se
   * las comería en minutos. Si el Groq grande se agota, el chat sigue con el
   * pequeño, que tiene cupo propio.
   */
  cadena?: 'normal' | 'lote'
  /** El tipo dentro de la categoría; si falta se deduce del título. */
  subcategory?: string
  /**
   * Del producto solo se sabe el título (alta nueva desde la tienda, que no da
   * descripción). Probado el 2026-11-11: sin esta regla el modelo rellenaba
   * con datos inventados («fibra de carbono», «capacidad 0,20-0,35 mm»).
   */
  soloTitulo?: boolean
}): Promise<PolishedProduct> {
  const current = {
    title: input.title,
    seoTitle: input.seoTitle ?? '',
    description: input.description,
    seoDescription: input.seoDescription ?? '',
    imageAlts: [] as string[],
  }
  if (!isApiConfigured()) return { ...current, generatedBy: 'offline' }

  const imageCount = Math.min(Math.max(input.imageCount ?? 0, 0), 12)
  const catId = input.typeFishing || ''
  const catLabel = catId ? fishingLabel(catId) : ''

  /*
   * Datos de verdad para que escriba sobre ESTE producto y no relleno: las
   * medidas que dice el título y la orientación de uso de lib/ficha-tecnica.ts,
   * la misma que enseña la ficha en «Cómo elegirlo».
   */
  const sub = input.subcategory || (catId ? deducirSubcategoria({ title: input.title, typeFishing: catId }) : '')
  const subLabel = sub
    ? ((SUBCATEGORIES[catId as keyof typeof SUBCATEGORIES] ?? []).find((x) => x.id === sub)?.name ?? '')
    : ''
  const datosProducto = { title: input.title, typeFishing: catId, subcategory: sub } as Parameters<
    typeof medidasDelProducto
  >[0]
  const medidas = catId ? medidasDelProducto(datosProducto) : []
  const orientacion = catId
    ? guiaDeEleccion(datosProducto, medidas).map(textoPlanoDeConsejo).map(sinCifras).filter(Boolean)
    : []

  const prompt = `Eres el redactor SEO de PescaPlus, una tienda de pesca española. Pule esta ficha para que posicione en Google.es y la lea un pescador español.

FICHA ACTUAL:
- Título: ${input.title}
- Descripción: ${input.description}
${catLabel ? `- Categoría: ${catLabel}${subLabel ? ` › ${subLabel}` : ''}` : ''}
${medidas.length ? `- Datos leídos del título: ${medidas.map((m) => `${m.etiqueta}: ${m.valor}`).join('; ')}` : ''}
- ${
    medidas.some((m) => /\d/.test(m.valor))
      ? 'Las ÚNICAS cifras con unidad que puedes citar son las de esos datos'
      : 'El título no da ninguna medida: no escribas ninguna cifra con unidad'
  } (m, cm, mm, g, kg, lb), aunque al producto le falte alguna: una caña sin longitud se queda sin longitud.
${orientacion.length ? `\nORIENTACIÓN DE USO (solo para que sepas en qué pesca y con qué especies encaja. NO la copies ni la resumas: la ficha ya la enseña aparte):\n${orientacion.map((o) => `- ${o}`).join('\n')}\n` : ''}
${SPANISH_RULE}

TAREAS:
1. "title" (40-65 caracteres): quita marcas de vendedor de marketplace (DEUKIO, Sougayilang, Zukibo, Lixada, Noeby, DNDYUJU, Rooblinos, SEASIR, JOSBY, Proberos, Hirisi, Anatono…) y códigos raros, pero CONSERVA los datos que el comprador busca: medida, material, ratio, capacidad, uso (la longitud, el material, la relación de recogida, la capacidad o el uso, tal como los diga el título), y lo que distingue a ESTE producto de otros parecidos: tipo concreto, modelo y formato (unidades, gramajes). Un título genérico como "Carrete de pesca giratorio" vale para cien productos y no posiciona ninguno; las marcas de pesca reconocidas (Shimano, Daiwa, Penn, Rapala, KastKing…) se conservan. MAYÚSCULAS A LA ESPAÑOLA: solo la primera palabra y los nombres propios. Se escribe "Caña telescópica de fibra de carbono", NO "Caña Telescópica De Fibra De Carbono" (eso es el estilo inglés y en castellano está mal).
2. "description" (3-5 frases, mínimo 200 caracteres): qué es exactamente (con las medidas de arriba), en qué pesca y para qué especies se usa. NO des consejos de elección (qué número, talla, grosor, peso o longitud elegir): la ficha los explica aparte en «Cómo elegirlo», y aquí solo se equivocan. No remitas a tablas, guías ni secciones. No afirmes formas, materiales, montajes ni prestaciones que el título no diga. Cada frase tiene que decir algo concreto de ESTE producto o de su uso: si una frase valdría igual para cualquier otro producto, sóbrala. Empieza por lo que es el producto, NUNCA por "Descubre", "Presentamos" o "Si buscas". PROHIBIDAS las frases hechas de catálogo: "mejora tus jornadas", "lleva tu pesca al siguiente nivel", "relación calidad-precio inigualable", "ideal para todo tipo de pesca", "no te lo pierdas". La categoría no es un uso: no escribas "ideal para la minutería"; di en qué montaje o pesca se usa. No abras frases con «Ideal para» ni «Perfecto para»: di directamente en qué pesca y con qué especies se usa. Marca 2-3 conceptos clave con **negrita**. Sin enlaces: la página ya enlaza a su categoría, a las especies y a los nudos.
3. "seoTitle" (50-60 caracteres, APROVÉCHALOS): la palabra clave principal al principio y " | PescaPlus" al final si cabe. Un meta título de 20 caracteres desperdicia el espacio donde caben las palabras que la gente busca. Escríbelo como una frase con sentido, no encadenando palabras clave con barras.
4. "seoDescription" (entre 140 y 160 caracteres, NUNCA más de 160): qué es y para qué pesca sirve, con una medida si la hay, y termina invitando a ver la ficha o compararlo, sin fórmulas vacías. Cuenta los caracteres y termina la frase — si te pasas de 160 se corta a media palabra en Google.${imageCount > 0 ? `\n5. "imageAlts": EXACTAMENTE ${imageCount} textos alternativos DISTINTOS entre sí, de 6 a 14 palabras, describiendo el producto y su uso; sin "imagen de", sin marcas de vendedor y sin comillas.` : ''}

${BRAND_RULE}${
    input.soloTitulo
      ? `
SOLO SABES LO QUE DICE EL TÍTULO: no añadas materiales, medidas, pesos, capacidades, compatibilidades ni prestaciones que no aparezcan en él. Si un dato no está, no lo digas: explica para qué sirve este tipo de producto y en qué pesca se usa. En los textos alternativos describe solo lo que el título deja claro.`
      : `
SOLO SABES LO QUE DICEN EL TÍTULO Y LA DESCRIPCIÓN ACTUAL: no añadas materiales (nada de «acero inoxidable» si no lo pone), unidades del pack, tallas ni medidas que no estén ahí. Lo que no conste, no lo digas.`
  }
Devuelve SOLO JSON válido: {"title": string, "seoTitle": string, "description": string, "seoDescription": string${imageCount > 0 ? ', "imageAlts": string[]' : ''}}`

  /**
   * Se lee SIN recortar: recortar antes de revisar escondía el fallo — una
   * meta descripción de 200 caracteres se convertía en uno de 165 cortado a
   * media palabra y pasaba la revisión como si midiera bien. El recorte de
   * seguridad se aplica solo al aceptar.
   */
  const leer = (parsed: Record<string, unknown>) => {
    const title = asString(parsed.title, current.title)
    return {
      title,
      seoTitle: asString(parsed.seoTitle, title),
      description: asString(parsed.description, current.description),
      seoDescription: asString(parsed.seoDescription, current.seoDescription),
      imageAlts: imageCount > 0 ? asStringArray(parsed.imageAlts, imageCount) : [],
    }
  }

  const recortar = (p: ReturnType<typeof leer>) => ({
    ...p,
    title: recortarPorPalabras(p.title, 70),
    // 60 es lo que enseña Google antes de cortar con puntos suspensivos.
    seoTitle: recorteLimpio(p.seoTitle, 60),
    description: p.description.slice(0, 1400),
    seoDescription: recorteLimpio(p.seoDescription, 160),
  })

  /**
   * Dos pasadas: la primera con el modelo grande, y si el resultado no pasa la
   * revisión se repite diciéndole exactamente qué ha hecho mal. Se prefiere
   * dejar la ficha como estaba antes que publicar un pulido peor que el
   * original — por eso el último recurso devuelve `current`, no el intento
   * fallido.
   */
  let ultimo: ReturnType<typeof leer> | null = null
  let ultimosFallos: string[] = []
  /** ¿Contestó alguna vez algún modelo? Si no, es cuota, no mala redacción. */
  let hubeRespuesta = false

  for (let intento = 0; intento < 2; intento++) {
    const correccion =
      intento === 0 || !ultimo
        ? ''
        : `\n\nTU INTENTO ANTERIOR NO VALE. Falla en: ${ultimosFallos.join('; ')}.\nCorrígelo exactamente y respeta las longitudes pedidas.`

    const content = await callAiModel(
      [
        {
          role: 'system',
          content:
            'Eres redactor SEO español de una tienda de pesca. Escribes en castellano de España impecable y respondes solo con JSON válido.',
        },
        { role: 'user', content: prompt + correccion },
      ],
      {
        /*
         * 900 y no 1600. Los proveedores cuentan los tokens PEDIDOS contra el
         * cupo, no los consumidos: reservar 1600 para una salida que ocupa unos
         * 600 gastaba el presupuesto diario al triple de velocidad. El tope de
         * Groq son 100.000 tokens/día, así que la diferencia es entre ~40
         * fichas al día y bastantes más.
         */
        maxTokens: 900,
        temperature: intento === 0 ? 0.5 : 0.3,
        timeoutMs: 30000,
        /*
         * Tres PRESUPUESTOS distintos, no tres modelos cualesquiera. Pulir 183
         * fichas agota cualquier cupo diario individual, así que la cadena está
         * pensada para que al acabarse uno siga habiendo otro:
         *   1. Los Gemma gratis de OpenRouter (primero por decisión de Jorge).
         *      Sus 50 peticiones/día se van en las primeras fichas; a partir
         *      de ahí el 429 de cupo se salta al instante.
         *   2. Groq gpt-oss-120b — el más rápido (~1,5 s) y el que aguanta.
         *   3. NVIDIA gemma-4-31b — cupo independiente, más lento (~16 s).
         *      Mismo modelo que el Gemma de OpenRouter, pero NVIDIA no lo
         *      cuenta contra las 50 peticiones/día de aquel.
         * NVIDIA retiró `meta/llama-3.3-70b-instruct` el 2026-08-26 (410 Gone),
         * y de sus otros instruct los Mistral y el nemotron-70b dan 404 a esta
         * cuenta. El nemotron-49b quedó fuera antes: 54 s y JSON roto.
         */
        models:
          input.cadena === 'lote'
            ? [NVIDIA_PULIDO, GROQ_FUERTE]
            : [
                openrouter('google/gemma-4-31b-it:free'),
                openrouter('google/gemma-4-26b-a4b-it:free'),
                GROQ_FUERTE,
                NVIDIA_PULIDO,
              ],
      },
    )
    const parsed = parseAiJson('polish-product-seo', content)
    if (!parsed) continue
    hubeRespuesta = true

    const cand = leer(parsed)
    /*
     * Hasta el 2026-12-09 aquí se AÑADÍA «Encuentra más opciones en nuestra
     * sección de [categoría](…).» si la IA no enlazaba la categoría: acabó
     * repetido en 360 fichas, y la ficha ya enlaza a su categoría en cuatro
     * sitios. Ahora no se pide ni se añade, y las frases de relleno que cuelen
     * se quitan aquí con la misma limpieza que se aplica al leer las fichas.
     */
    cand.description = limpiarDescripcion(cand.description)
    const fallos = seoProblems(cand, `${input.title} ${input.description} ${medidas.map((m) => m.valor).join(' ')}`)
    if (fallos.length === 0) return { ...recortar(cand), generatedBy: 'ai' }

    ultimo = cand
    ultimosFallos = fallos
    console.warn(
      `polish-product-seo: intento ${intento + 1} rechazado (${fallos.join('; ')}) · "${input.title.slice(0, 60)}"`,
    )
  }

  if (!hubeRespuesta) {
    console.warn(`polish-product-seo: ningún modelo disponible · "${input.title.slice(0, 60)}"`)
    return { ...current, generatedBy: 'offline', unavailable: true }
  }
  console.warn(`polish-product-seo: se deja la ficha sin tocar · "${input.title.slice(0, 60)}"`)
  return { ...current, generatedBy: 'offline' }
}

/**
 * Short tactical narrative for the fishing plan. Receives ONLY computed facts
 * and must not invent numbers — it rephrases and adds technique advice.
 * Returns '' when the AI is unavailable (the plan is complete without it).
 */
export async function generatePlanAdvice(input: {
  spotName: string
  dateLong: string
  modality: string
  speciesName: string
  facts: string[]
}): Promise<string> {
  if (!isApiConfigured()) return ''

  const prompt = `Eres el asesor de pesca de PescaPlus. Escribe un consejo táctico BREVE (2 párrafos, máximo 110 palabras en total) para este plan de pesca.

PLAN: ${input.spotName}, ${input.dateLong}. Modalidad: ${input.modality}. Especie objetivo: ${input.speciesName}.
DATOS CALCULADOS (usa SOLO estos, no inventes cifras ni horarios):
${input.facts.map((f) => `- ${f}`).join('\n')}

${BRAND_RULE}
Tono: pescador veterano, cercano y concreto. Nada de listas: prosa. Empieza DIRECTAMENTE con el consejo, sin títulos, sin notas y sin mostrar tu razonamiento. Todo en español.`

  const content = await callAiModel(
    [
      {
        role: 'system',
        content:
          'Eres un pescador experto español. Respondes solo en español, breve y concreto, sin mostrar razonamiento.',
      },
      { role: 'user', content: prompt },
    ],
    { maxTokens: 400, temperature: 0.6 },
  )
  return sanitizeSpanishProse(content ?? '')
}

/**
 * Algunos modelos filtran razonamiento en voz alta (a menudo en inglés) en vez
 * de la respuesta. Quita bloques <think> y descarta lo que suene a texto de
 * planificación en inglés — el plan queda completo sin la narrativa, y una
 * fuga rompería la identidad de asesor humano.
 */
export function sanitizeSpanishProse(text: string): string {
  let t = text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/^[\s\S]*?<\/think>/i, '')
    .trim()
  const english = (t.match(/\b(the|we|let's|lets|must|should|paragraph|words|advice|craft|user|tone)\b/gi) ?? []).length
  const spanish = (t.match(/\b(el|la|los|las|de|con|para|que|una|pesca|marea|viento|agua|hora)\b/gi) ?? []).length
  if (english > 2 && english >= spanish) return ''
  if (/\b(AI|IA|inteligencia artificial|prompt|modelo de lenguaje)\b/i.test(t)) return ''
  return t.slice(0, 900).trim()
}

export interface ZoneGuideContent {
  intro: string
  species: string
  techniques: string
  seasons: string
  tips: string[]
}

const GUIDE_BANNED = /\b(AI|IA|inteligencia artificial|prompt|modelo de lenguaje|aliexpress|marketplace)\b/i

function validGuideField(t: string, min: number, max: number): boolean {
  if (t.length < min || t.length > max) return false
  if (GUIDE_BANNED.test(t)) return false
  // Fuga de razonamiento en inglés.
  const english = (t.match(/\b(the|we|let's|must|should|paragraph|words)\b/gi) ?? []).length
  const spanish = (t.match(/\b(el|la|los|las|de|con|para|que|una)\b/gi) ?? []).length
  return !(english > 2 && english >= spanish)
}

/**
 * Local fishing guide for a zone — the editorial layer over the forecast.
 * Anchored EXCLUSIVELY on the provided fact sheet: the prompt forbids invented
 * place names and species outside the list; output is validated field by field
 * (length, language, banned terms) and rejected wholesale on any failure so a
 * bad generation never ships. Returns null on failure (caller retries).
 */
export async function generateZoneGuide(facts: {
  name: string
  region: string
  waterType: 'mar' | 'interior'
  sea: string
  orientation: string | null
  tides: string
  knownFor: string
  speciesLines: string[]
  neighbors: string[]
}): Promise<ZoneGuideContent | null> {
  if (!isApiConfigured()) return null

  const prompt = `Escribe la guía local de pesca deportiva de ${facts.name} (${facts.region}, España) para la web PescaPlus.

DATOS REALES DE LA ZONA (tu ÚNICA fuente; no añadas nada que no esté aquí):
- Aguas: ${facts.sea}${facts.orientation ? `; costa orientada al ${facts.orientation}` : ''}
- Régimen de mareas: ${facts.tides}
- La zona es conocida por: ${facts.knownFor}
- Especies con su temporada y técnica: ${facts.speciesLines.join(' · ') || 'las propias de estas aguas'}
- Zonas de pesca vecinas: ${facts.neighbors.join(' y ')}

REGLAS ESTRICTAS:
1. PROHIBIDO inventar: nada de nombres de playas, espigones, puertos concretos, calles, negocios, récords ni cifras que no estén en los datos.
2. SOLO las especies listadas arriba; no menciones ninguna otra especie.
3. Español de España impecable, tono de pescador local veterano, concreto y útil. Sin relleno ni frases comodín ("paraíso de la pesca", "sin duda").
4. Cada afirmación debe apoyarse en los datos (orientación, mar, mareas, temporadas).
5. Escribe DIRECTAMENTE el JSON, sin razonamiento previo.
6. LONGITUD OBLIGATORIA: cada sección DEBE alcanzar su mínimo de palabras; si te quedas corto, desarrolla más el detalle práctico (montajes, horarios, lectura del agua). No entregues secciones breves.

Devuelve SOLO JSON válido:
{"intro": string (130-170 palabras: el carácter pesquero de la zona, sus aguas, orientación y qué la hace distinta),
"species": string (120-160 palabras: qué se pesca y en qué temporada, con detalle práctico),
"techniques": string (120-160 palabras: cómo se pesca aquí${facts.waterType === 'mar' ? ' desde orilla y desde embarcación' : ' en estas aguas interiores'}, técnicas y montajes),
"seasons": string (80-120 palabras: mejor época del año, momento del día y ${facts.waterType === 'mar' ? 'el papel de la marea' : 'el papel del nivel y la presión'}),
"tips": [4 strings (15-30 palabras cada uno): consejos prácticos de la zona, incluyendo uno de seguridad y uno de normativa/respeto]}`

  const content = await callAiModel(
    [
      {
        role: 'system',
        content:
          'Eres redactor experto de pesca deportiva española. Respondes SOLO con JSON válido en español, sin mostrar razonamiento.',
      },
      { role: 'user', content: prompt },
    ],
    {
      maxTokens: 3200,
      temperature: 0.6,
      timeoutMs: 30000,
      // El Llama grande de Groq primero (rápido, sin razonar, 1.000/día de
      // cuota — de sobra para una guía que se genera de vez en cuando); la
      // pareja Gemma de OpenRouter como red si Groq fallara entero.
      models: [openrouter('google/gemma-4-31b-it:free'), openrouter('google/gemma-4-26b-a4b-it:free'), GROQ_FUERTE],
    },
  )
  if (!content) {
    console.warn(`zone-guide ${facts.name}: sin contenido de ningún modelo`)
    return null
  }
  const parsed = extractJson(content)
  if (!parsed) {
    console.warn(`zone-guide ${facts.name}: JSON no parseable · inicio: ${content.slice(0, 160).replace(/\n/g, ' ')}`)
    return null
  }

  const g: ZoneGuideContent = {
    intro: sanitizeSpanishProse(asString(parsed.intro, '')),
    species: sanitizeSpanishProse(asString(parsed.species, '')),
    techniques: sanitizeSpanishProse(asString(parsed.techniques, '')),
    seasons: sanitizeSpanishProse(asString(parsed.seasons, '')),
    tips: Array.isArray(parsed.tips)
      ? parsed.tips
          .filter((t): t is string => typeof t === 'string')
          .map((t) => sanitizeSpanishProse(t))
          .filter(Boolean)
          .slice(0, 5)
      : [],
  }

  const checks: [string, boolean][] = [
    ['intro', validGuideField(g.intro, 420, 1600)],
    ['species', validGuideField(g.species, 380, 1500)],
    ['techniques', validGuideField(g.techniques, 380, 1500)],
    ['seasons', validGuideField(g.seasons, 250, 1100)],
    ['tips', g.tips.length >= 3 && g.tips.every((t) => validGuideField(t, 40, 320))],
  ]
  const failed = checks.filter(([, ok]) => !ok).map(([k]) => k)
  if (failed.length) {
    console.warn('zone-guide %s: validación fallida en [%s]', facts.name, failed.join(', '), {
      intro: g.intro.length,
      species: g.species.length,
      techniques: g.techniques.length,
      seasons: g.seasons.length,
      tips: g.tips.map((t) => t.length),
    })
    return null
  }
  return g
}

export interface SpeciesGuideContent {
  intro: string
  where: string
  techniques: string
  seasons: string
  tips: string[]
}

/**
 * Guía editorial de una especie — la prosa que a las fichas les faltaba.
 *
 * Las fichas ya eran ricas en DATOS (hábitat, profundidad, temperatura, meses,
 * técnicas, cebos, talla) pero tenían 63 palabras de texto propio, y todas eran
 * fragmentos sueltos: "Gusana americana, cangrejo ermitaño, mejillón". Cero
 * prosa. Esto la escribe, anclada EXCLUSIVAMENTE en esos datos.
 *
 * Mismo patrón que `generateZoneGuide`, que funcionó: en las 195 guías de zona
 * salió contenido de verdad —327 palabras de mediana y solo un 23 % de
 * vocabulario compartido entre zonas—, así que el molde está probado. Se valida
 * campo a campo y se rechaza entera a la mínima, porque una guía mala publicada
 * es peor que ninguna: es justo el contenido fino que acabamos de limpiar.
 */
export async function generateSpeciesGuide(facts: {
  name: string
  article: string
  habitat: string
  depth: string
  hours: string
  technique: string
  baits: string
  minSizeNote: string
  seaTempC: [number, number]
  monthsPhrase: string
  zones: string[]
}): Promise<SpeciesGuideContent | null> {
  if (!isApiConfigured()) return null

  const prompt = `Escribe la guía de pesca deportiva de ${facts.article} ${facts.name} en España para la web PescaPlus.

DATOS REALES DE LA ESPECIE (tu ÚNICA fuente; no añadas nada que no esté aquí):
- Hábitat: ${facts.habitat}
- Profundidad habitual: ${facts.depth}
- Mejores horas: ${facts.hours}
- Técnica principal: ${facts.technique}
- Cebos y señuelos: ${facts.baits}
- Temperatura del agua: ${facts.seaTempC[0]}–${facts.seaTempC[1]} °C
- Mejores meses: ${facts.monthsPhrase}
- Talla de referencia: ${facts.minSizeNote}
- Zonas de España donde se busca: ${facts.zones.join(', ') || 'toda la costa'}

REGLAS ESTRICTAS:
1. PROHIBIDO inventar: nada de récords, cifras, marcas, nombres de playas o puertos que no estén en los datos.
2. No menciones otras especies salvo para distinguirlas si el dato lo dice.
3. Español de España impecable, tono de pescador veterano, concreto y útil. Sin relleno ni frases comodín ("sin duda", "paraíso de la pesca").
4. Cada afirmación debe apoyarse en los datos (hábitat, profundidad, horas, temperatura, meses).
5. Escribe DIRECTAMENTE el JSON, sin razonamiento previo.
6. LONGITUD OBLIGATORIA: cada sección DEBE alcanzar su mínimo; si te quedas corto, desarrolla el detalle práctico (montajes, lectura del agua, presentación del cebo).

Devuelve SOLO JSON válido:
{"intro": string (130-170 palabras: cómo es esta especie para el pescador, dónde vive y qué la hace exigente o agradecida),
"where": string (120-160 palabras: dónde buscarla según hábitat y profundidad, y cómo leer el agua para localizarla),
"techniques": string (120-160 palabras: cómo se pesca, montajes concretos y presentación del cebo o señuelo),
"seasons": string (80-120 palabras: mejor época del año, momento del día y el papel de la temperatura del agua),
"tips": [4 strings (15-30 palabras cada uno): consejos prácticos, incluyendo uno sobre respetar la talla mínima y devolver lo que no llegue]}`

  const content = await callAiModel(
    [
      {
        role: 'system',
        content:
          'Eres redactor experto de pesca deportiva española. Respondes SOLO con JSON válido en español, sin mostrar razonamiento.',
      },
      { role: 'user', content: prompt },
    ],
    {
      maxTokens: 3200,
      temperature: 0.6,
      timeoutMs: 30000,
      models: [openrouter('google/gemma-4-31b-it:free'), openrouter('google/gemma-4-26b-a4b-it:free'), GROQ_FUERTE],
    },
  )
  if (!content) {
    console.warn(`species-guide ${facts.name}: sin contenido de ningún modelo`)
    return null
  }
  const parsed = extractJson(content)
  if (!parsed) {
    console.warn(
      `species-guide ${facts.name}: JSON no parseable · inicio: ${content.slice(0, 160).replace(/\n/g, ' ')}`,
    )
    return null
  }

  const g: SpeciesGuideContent = {
    intro: sanitizeSpanishProse(asString(parsed.intro, '')),
    where: sanitizeSpanishProse(asString(parsed.where, '')),
    techniques: sanitizeSpanishProse(asString(parsed.techniques, '')),
    seasons: sanitizeSpanishProse(asString(parsed.seasons, '')),
    tips: Array.isArray(parsed.tips)
      ? parsed.tips
          .filter((t): t is string => typeof t === 'string')
          .map((t) => sanitizeSpanishProse(t))
          .filter(Boolean)
          .slice(0, 5)
      : [],
  }

  const checks: [string, boolean][] = [
    ['intro', validGuideField(g.intro, 420, 1600)],
    ['where', validGuideField(g.where, 380, 1500)],
    ['techniques', validGuideField(g.techniques, 380, 1500)],
    ['seasons', validGuideField(g.seasons, 250, 1100)],
    ['tips', g.tips.length >= 3 && g.tips.every((t) => validGuideField(t, 40, 320))],
  ]
  const failed = checks.filter(([, ok]) => !ok).map(([k]) => k)
  if (failed.length) {
    console.warn('species-guide %s: validación fallida en [%s]', facts.name, failed.join(', '), {
      intro: g.intro.length,
      where: g.where.length,
      techniques: g.techniques.length,
      seasons: g.seasons.length,
      tips: g.tips.map((t) => t.length),
    })
    return null
  }
  return g
}

// ---------------------------------------------------------------------------
// Identificación de especie a partir de una foto
// ---------------------------------------------------------------------------

export interface SpeciesCandidate {
  speciesId: string
  name: string
  /** 0-100. Es la seguridad que declara el modelo, no una probabilidad medida. */
  score: number
  /** Qué ha visto para decirlo ("banda dorada entre los ojos"). */
  evidence: string
}

export interface SpeciesIdResult {
  /** Candidatos de más a menos probable, ya validados contra el catálogo. */
  candidates: SpeciesCandidate[]
  /** Los dos modelos coincidieron en el primero. Sube mucho la fiabilidad. */
  agreement: boolean
}

/** Contexto opcional: pesa en el desempate, NUNCA descarta un candidato. */
export interface SpeciesIdContext {
  /** Nombre del mar/zona ("Mediterráneo", "Cantábrico", "aguas de Canarias"). */
  seaName?: string | null
  /** Mes 1-12 de la captura. */
  month?: number | null
}

/** Una pasada de identificación contra el primer modelo con visión de `models` que conteste. */
async function askVision(
  imageDataUrl: string,
  guide: string,
  ctx: SpeciesIdContext,
  models: ModelRef[],
): Promise<{ id: string; score: number; evidence: string }[] | null> {
  const donde = ctx.seaName ? `\nDÓNDE se ha pescado: ${ctx.seaName}.` : ''
  const cuando = ctx.month ? `\nMES: ${ctx.month} (1=enero, 12=diciembre).` : ''
  const contexto =
    donde || cuando
      ? `${donde}${cuando}
Usa esto SOLO para desempatar entre candidatos que se parezcan: si dos encajan visualmente igual, prefiere la más propia de esa zona y esa época. Si lo que ves es claramente otra especie, dilo IGUALMENTE — el contexto no manda sobre la foto.`
      : ''

  const content = await callAiModel(
    [
      {
        role: 'user',
        content: [
          {
            type: 'text',
            text: `Eres un ictiólogo identificando una captura de pesca en España a partir de una foto.

GUÍA DE CAMPO (rasgos que separan cada especie de sus parecidas):
${guide}
${contexto}

CÓMO TRABAJAR:
1. Fíjate primero en la FORMA del cuerpo y el tipo de animal (pez alargado, pez alto y comprimido, pez plano, cefalópodo, anguiliforme).
2. Después busca las marcas concretas de la guía: barras verticales, banda dorada entre los ojos, número de aletas dorsales, dientes, escudetes en la línea lateral, líneas onduladas del dorso.
3. Si la foto no permite ver la marca que decide entre dos especies parecidas, dilo bajando la seguridad — no adivines.

Devuelve los 3 candidatos más probables, de mayor a menor, SOLO con ids de la guía.
Devuelve SOLO JSON válido:
{"candidatos": [{"id": "<id>", "seguridad": <0-100>, "evidencia": "<qué has visto, máximo 12 palabras>"}]}

Si en la foto no hay ningún animal de la guía, devuelve {"candidatos": []}.`,
          },
          { type: 'image_url', image_url: { url: imageDataUrl } },
        ],
      } as unknown as ChatMessage,
    ],
    { maxTokens: 700, temperature: 0.1, timeoutMs: 40000, models },
  )

  const parsed = parseAiJson(`identify-species:${models[0]?.model}`, content)
  if (!parsed) return null
  const raw = Array.isArray(parsed.candidatos) ? parsed.candidatos : []
  return raw
    .map((c) => {
      const o = (c ?? {}) as Record<string, unknown>
      return {
        id: typeof o.id === 'string' ? o.id.trim() : '',
        score: Math.max(0, Math.min(100, Number(o.seguridad) || 0)),
        evidence: typeof o.evidencia === 'string' ? o.evidencia.trim().slice(0, 90) : '',
      }
    })
    .filter((c) => c.id)
}

/**
 * Qué especie hay en una foto de captura.
 *
 * Tres cosas la hacen bastante más fiable que preguntar "¿qué pez es?":
 *
 *  1. GUÍA DE CAMPO. Se le pasan los `idTraits` de cada especie, redactados
 *     para separar las que se confunden. Medido con fotos degradadas, dar solo
 *     la lista de nombres acertaba el 69% y TODOS los fallos eran confusiones
 *     de familia (breca→dorada, herrera→sargo, corvina→lubina).
 *  2. DOS MODELOS. Se pregunta a dos y se suman sus puntuaciones. Cuando
 *     coinciden en el primero (`agreement`), la respuesta es mucho más
 *     fiable, y eso se le puede decir al pescador.
 *  3. CONTEXTO COMO PESO, NO COMO FILTRO. La zona y el mes desempatan entre
 *     parecidas, pero jamás descartan un candidato: el catálogo de especies
 *     por zona está limitado a 6 y curado para páginas de destino, así que
 *     usarlo para filtrar impediría reconocer una captura legítima que no
 *     estuviera en esa lista.
 *
 * SIGUE SIENDO UNA SUGERENCIA que confirma el pescador, y no decide nada legal
 * (talla mínima, especie protegida): eso se consulta en la fuente oficial.
 *
 * `imageDataUrl` debe venir ya reducida (~640 px): con la foto original el
 * proveedor gratuito devuelve 429.
 */
export async function identifySpecies(
  imageDataUrl: string,
  ctx: SpeciesIdContext = {},
): Promise<SpeciesIdResult | null> {
  if (!isApiConfigured()) return null
  if (!/^data:image\/(jpe?g|png|webp);base64,/i.test(imageDataUrl)) return null

  const { SEA_SPECIES } = await import('@/lib/fishing-species')
  const guide = SEA_SPECIES.map((s) => `${s.id} (${s.name}): ${s.idTraits}`).join('\n')

  /*
   * SEGUNDA OPINIÓN SOLO CUANDO HACE FALTA.
   *
   * Los dos Gemma son los únicos gratuitos que aceptan imagen y aciertan (el
   * `nemotron-nano-12b-v2-vl` confundió una lubina con un pez espada). La
   * tentación es preguntar a los dos siempre y sumar, pero eso DUPLICA el
   * consumo y el pool gratuito devuelve 429 con facilidad — medido: 60
   * llamadas seguidas lo agotan. Así que se pregunta al segundo solo si el
   * primero duda, que es justo cuando una segunda opinión aporta algo. Con una
   * foto clara se resuelve con una sola llamada.
   */
  const SEGURO = 80
  /*
   * La primera opinión tiene respaldo en el Gemma de NVIDIA (mismo modelo,
   * cupo aparte): OpenRouter va primero en el chat y sus 50 peticiones/día
   * gratis pueden estar gastadas cuando llega una foto. Medido el 2026-11-10:
   * acierta sargo y dorada con seguridad 100 en ~3 s. La segunda opinión NO
   * tiene ese respaldo a propósito: sería el mismo modelo opinando dos veces.
   */
  const a = await askVision(imageDataUrl, guide, ctx, [
    openrouter('google/gemma-4-31b-it:free'),
    nvidia('google/gemma-4-31b-it'),
  ])
  const dudaA = !a || a.length === 0 || (a[0]?.score ?? 0) < SEGURO
  const b = dudaA ? await askVision(imageDataUrl, guide, ctx, [openrouter('google/gemma-4-26b-a4b-it:free')]) : null

  // Ningún modelo contestó: es un fallo técnico (cuota, red), NO "no la
  // reconozco". Quien llama debe poder distinguirlo para no mentir al usuario.
  if (!a && !b) return null

  // Se suman las puntuaciones de ambos; un id que solo conoce uno sigue
  // contando, pero pesa la mitad que uno en el que coinciden los dos.
  const pool = new Map<string, { score: number; votos: number; evidence: string }>()
  for (const lista of [a, b]) {
    for (const c of lista ?? []) {
      const sp = SEA_SPECIES.find((s) => s.id === c.id)
      if (!sp) continue // id inventado: fuera
      const e = pool.get(sp.id) ?? { score: 0, votos: 0, evidence: '' }
      e.score += c.score
      e.votos += 1
      if (!e.evidence && c.evidence) e.evidence = c.evidence
      pool.set(sp.id, e)
    }
  }
  if (pool.size === 0) return { candidates: [], agreement: false }

  const candidates = [...pool.entries()]
    .sort((x, y) => y[1].score - x[1].score)
    .slice(0, 3)
    .map(([id, e]) => {
      const sp = SEA_SPECIES.find((s) => s.id === id)!
      return {
        speciesId: id,
        name: sp.name,
        score: Math.round(e.score / Math.max(1, e.votos)),
        evidence: e.evidence,
      }
    })

  const primeroA = (a ?? [])[0]?.id
  const primeroB = (b ?? [])[0]?.id
  const agreement = Boolean(primeroA && primeroB && primeroA === primeroB)

  return { candidates, agreement }
}
