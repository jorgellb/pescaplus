import { unstable_cache } from 'next/cache'
import { anotarRespuestaOpenMeteo, openMeteoEnPausa } from '@/lib/open-meteo-cupo'
import type { FishingSpot } from '@/lib/fishing-spots'
import { solunarDay, type SolunarDay } from '@/lib/solunar'
import { getSpecies, type SpeciesProfile } from '@/lib/fishing-species'

/**
 * Hourly angling forecast (Windguru-style) built from Open-Meteo's free forecast
 * and marine APIs (no key), merged with our own solunar engine into a per-hour
 * fishing score. Fetched server-side (CSP) and cached via ISR. Never throws.
 */
export interface HourPoint {
  time: number // UTC ms
  dateISO: string // local (Madrid) date
  hourLabel: string // "07:00" local
  isDay: boolean
  temp: number | null
  windKmh: number | null
  gustKmh: number | null
  windDir: number | null
  windDirLabel: string | null
  pressure: number | null
  precipProb: number | null
  precipMm: number | null
  cloud: number | null
  code: number | null
  waveM: number | null
  wavePeriod: number | null
  waveDir: number | null
  swellM: number | null
  swellPeriod: number | null
  swellDir: number | null
  currentKmh: number | null
  currentDir: number | null
  seaTempC: number | null
  uv: number | null
  visibilityKm: number | null
  solunar: boolean
  twilight: boolean
  isNow: boolean
  /** Predicted fish activity (solunar, light, pressure, species) 0..100. */
  activity: number
  /** Conditions quality for the selected modality (wind, gusts, waves) 0..100. */
  conditions: number
  /** Combined score used for windows/charts, 0..100. */
  score: number
}

/** Fishing modality — each gets its own condition thresholds. A kayak is not a small boat. */
export type Modality = 'tierra' | 'barco' | 'kayak'

export interface ModalityProfile {
  id: Modality
  name: string
  emoji: string
  /** Wind (km/h): fully comfortable up to `windOk`, unusable at `windMax`. */
  windOk: number
  windMax: number
  gustMax: number
  /** Waves (m): fine up to `waveOk`, unusable at `waveMax`. */
  waveOk: number
  waveMax: number
  /** Thresholds for a "safe outing" window (used for salida/regreso). */
  navWind: number
  navGust: number
  navWave: number
}

export const MODALITIES: ModalityProfile[] = [
  {
    id: 'tierra',
    name: 'Tierra',
    emoji: '🏖️',
    windOk: 25,
    windMax: 55,
    gustMax: 75,
    waveOk: 2,
    waveMax: 3.5,
    navWind: 35,
    navGust: 55,
    navWave: 2.5,
  },
  {
    id: 'barco',
    name: 'Embarcación',
    emoji: '🚤',
    windOk: 18,
    windMax: 40,
    gustMax: 50,
    waveOk: 1.0,
    waveMax: 2.0,
    navWind: 30,
    navGust: 45,
    navWave: 1.25,
  },
  {
    id: 'kayak',
    name: 'Kayak',
    emoji: '🛶',
    windOk: 12,
    windMax: 26,
    gustMax: 35,
    waveOk: 0.6,
    waveMax: 1.2,
    navWind: 18,
    navGust: 28,
    navWave: 0.8,
  },
]

export function getModality(id?: string | null): ModalityProfile {
  return MODALITIES.find((m) => m.id === id) ?? MODALITIES[0]
}

/** One scored factor — powers the transparent "¿por qué esta puntuación?" breakdown. */
export interface ScoreFactor {
  label: string
  pts: number
  /** 'modelo' = physical model data (Open-Meteo); 'propio' = PescaPlus calculation (solunar…). */
  kind: 'modelo' | 'propio'
}

export interface MarineForecast {
  available: boolean
  hasMarine: boolean
  hours: HourPoint[]
  meta: {
    /** Epoch ms when the provider was queried (page generation time under ISR). */
    fetchedAt: number | null
    /** Distance (km) from the spot to the weather model grid point. */
    gridKm: number | null
    /** Distance (km) from the spot to the marine model grid point. */
    marineGridKm: number | null
  }
}

/**
 * Cada cuánto se vuelve a pedir la previsión. Tres horas, no media.
 *
 * Open-Meteo actualiza su modelo cada 3-6 horas, así que refrescar cada 30
 * minutos pedía SEIS VECES el mismo dato. Con 195 puntos y dos llamadas por
 * punto eso son 18.720 peticiones diarias contra un límite gratuito de 10.000
 * —por IP, y el contenedor entero comparte una—, y de ahí el 429 que dejó la web
 * sin previsión. A tres horas baja a unas 3.100.
 *
 * No se pierde nada de precisión: el dato nuevo no existe hasta que el modelo
 * corre otra vez.
 */
export const FORECAST_REVALIDATE_S = 3 * 60 * 60

function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * 111.32
  const dLon = (lon2 - lon1) * 111.32 * Math.cos(((lat1 + lat2) / 2) * (Math.PI / 180))
  return Math.round(Math.sqrt(dLat * dLat + dLon * dLon) * 10) / 10
}

export interface FishingWindow {
  start: number
  end: number
  avg: number
}

/** Best contiguous fishing window of a day (highest-scoring run of hours). */
export function bestWindow(hours: HourPoint[]): FishingWindow | null {
  if (hours.length === 0) return null
  const GOOD = 55
  let best: (FishingWindow & { span: number }) | null = null
  let i = 0
  while (i < hours.length) {
    if (hours[i].score >= GOOD) {
      let j = i
      while (j + 1 < hours.length && hours[j + 1].score >= GOOD) j++
      const seg = hours.slice(i, j + 1)
      const avg = seg.reduce((s, h) => s + h.score, 0) / seg.length
      const span = j - i + 1
      if (!best || avg * span > best.avg * best.span)
        best = { start: hours[i].time, end: hours[j].time + 3600000, avg, span }
      i = j + 1
    } else i++
  }
  if (best) return { start: best.start, end: best.end, avg: Math.round(best.avg) }
  const top = [...hours].sort((a, b) => b.score - a.score)[0]
  return { start: top.time, end: top.time + 3600000, avg: top.score }
}

/** Group the flat hourly list by local day. */
export function groupByDay(hours: HourPoint[]): { dateISO: string; hours: HourPoint[] }[] {
  const out: { dateISO: string; hours: HourPoint[] }[] = []
  for (const h of hours) {
    const last = out[out.length - 1]
    if (last && last.dateISO === h.dateISO) last.hours.push(h)
    else out.push({ dateISO: h.dateISO, hours: [h] })
  }
  return out
}

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO']
export const windDirLabel = (deg: number | null) => (deg == null ? null : COMPASS[Math.round(deg / 22.5) % 16])

/**
 * Último motivo por el que falló la previsión, para poder diagnosticarlo.
 *
 * Antes esto no existía y el fallo era MUDO: la página decía «no disponible» y
 * no había forma de saber si era un 429 por cuota, un tiempo de espera agotado,
 * un problema de DNS del servidor o un cambio en la API. Con el sitio caído y
 * sin pista, la única opción era adivinar.
 *
 * Se guarda en memoria del proceso, sin base de datos: es información de
 * diagnóstico del momento, no un histórico.
 */
let ultimoFallo: { cuando: string; url: string; motivo: string } | null = null

export function fallosDePrevision() {
  return ultimoFallo
}

/**
 * La última respuesta BUENA de cada URL, para no quedarnos mudos.
 *
 * Cuando Open-Meteo devuelve 429, la web entera dejaba de mostrar previsión: ni
 * viento, ni olas, ni ventanas de pesca. Y para decidir si sales a pescar, un
 * dato de hace cuatro horas vale infinitamente más que una pantalla vacía —
 * sobre todo cuando el modelo solo se actualiza cada tres.
 *
 * Se guarda en memoria del proceso y con tope de entradas: es un colchón para
 * un corte de horas, no un almacén. Si el contenedor se reinicia se pierde, y no
 * pasa nada — se vuelve a llenar con la primera petición que salga bien.
 */
const MAX_RESPALDO = 200
const RESPALDO_VALIDO_MS = 12 * 60 * 60 * 1000
const respaldo = new Map<string, { cuando: number; datos: any }>()

/** Antigüedad en horas del dato servido, o null si es fresco. Para avisar. */
let ultimaAntiguedadH: number | null = null
export function antiguedadPrevisionH(): number | null {
  return ultimaAntiguedadH
}

async function getJson(url: string): Promise<any | null> {
  // Tras un 429 no se llama: se tira del último dato bueno (ver open-meteo-cupo).
  if (openMeteoEnPausa()) return deRespaldo(url)
  try {
    const res = await fetch(url, { next: { revalidate: FORECAST_REVALIDATE_S }, signal: AbortSignal.timeout(12000) })
    if (!res.ok) {
      await anotarRespuestaOpenMeteo(res)
      // El 429 es el sospechoso habitual: Open-Meteo limita por IP y el
      // servidor entero comparte una sola, así que se agota mucho antes de lo
      // que sugieren las pruebas hechas desde un portátil.
      const motivo = `HTTP ${res.status}${res.status === 429 ? ' (cuota de Open-Meteo agotada para la IP del servidor)' : ''}`
      ultimoFallo = { cuando: new Date().toISOString(), url: url.slice(0, 120), motivo }
      console.warn('[PREVISIÓN] fallo:', motivo, url.slice(0, 120))
      return deRespaldo(url)
    }
    ultimoFallo = null
    const datos = await res.json()
    if (respaldo.size >= MAX_RESPALDO) respaldo.delete(respaldo.keys().next().value as string)
    respaldo.set(url, { cuando: Date.now(), datos })
    ultimaAntiguedadH = null
    return datos
  } catch (e) {
    const motivo = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
    ultimoFallo = { cuando: new Date().toISOString(), url: url.slice(0, 120), motivo }
    console.warn('[PREVISIÓN] fallo:', motivo, url.slice(0, 120))
    return deRespaldo(url)
  }
}

/**
 * El último dato bueno, si no es demasiado viejo.
 *
 * Doce horas es el tope: pasado eso, una previsión deja de describir el mar de
 * hoy y enseñarla sería peor que no enseñar nada, porque el visitante se la
 * creería.
 */
function deRespaldo(url: string): any | null {
  const guardado = respaldo.get(url)
  if (!guardado) return null
  const edad = Date.now() - guardado.cuando
  if (edad > RESPALDO_VALIDO_MS) {
    respaldo.delete(url)
    return null
  }
  ultimaAntiguedadH = Math.round((edad / 3_600_000) * 10) / 10
  console.warn(`[PREVISIÓN] sirviendo respaldo de hace ${ultimaAntiguedadH} h`)
  return guardado.datos
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

type ScoredInput = Omit<HourPoint, 'score' | 'activity' | 'conditions'>

const clamp100 = (v: number) => Math.max(0, Math.min(100, Math.round(v)))

/**
 * Fish-activity factors: what the fish are predicted to be doing (solunar,
 * light, pressure trend, species preferences). Base 40; each factor is listed
 * so the UI can show the transparent breakdown.
 */
export function activityFactors(h: ScoredInput, pressure3hAgo: number | null, p: SpeciesProfile): ScoreFactor[] {
  const f: ScoreFactor[] = []
  if (h.solunar) f.push({ label: 'Periodo solunar', pts: p.solunar, kind: 'propio' })
  if (h.twilight) f.push({ label: 'Amanecer / atardecer', pts: p.dawnDusk, kind: 'propio' })
  else if (!h.isDay && p.night > 0)
    f.push({ label: `Horas nocturnas (${p.name.toLowerCase()})`, pts: p.night, kind: 'propio' })

  if (h.pressure != null && pressure3hAgo != null) {
    const d = h.pressure - pressure3hAgo
    if (d < -0.6) f.push({ label: 'Presión bajando', pts: p.pressureFall, kind: 'modelo' })
    else if (d > 0.6) f.push({ label: 'Presión subiendo', pts: -8, kind: 'modelo' })
  }

  const w = h.windKmh
  if (w != null && w >= 6 && w <= 30) f.push({ label: 'Agua rizada por el viento', pts: 6, kind: 'modelo' })

  if (h.waveM != null) {
    const m = h.waveM
    if (p.wavePref === 'rough') {
      if (m >= 0.75 && m <= 2.5)
        f.push({ label: `Rompiente que activa a la ${p.name.toLowerCase()}`, pts: 10, kind: 'modelo' })
      else if (m < 0.4) f.push({ label: 'Mar demasiado plano para la especie', pts: -4, kind: 'modelo' })
    } else if (p.wavePref === 'calm') {
      if (m < 0.75) f.push({ label: 'Agua calmada, ideal para la especie', pts: 8, kind: 'modelo' })
      else if (m > 1.5) f.push({ label: 'Demasiada mar para la especie', pts: -8, kind: 'modelo' })
    } else if (m >= 0.5 && m <= 1.5) {
      f.push({ label: 'Algo de mar, favorable', pts: 6, kind: 'modelo' })
    }
  }
  return f
}

/**
 * Modality-conditions factors: whether a human can fish comfortably/safely in
 * this modality (wind, gusts, waves, rain). The SAME onshore wind that wakes up
 * the shore bite penalises a kayak here — never one sign for all modalities.
 */
export function conditionsFactors(h: ScoredInput, m: ModalityProfile): ScoreFactor[] {
  const f: ScoreFactor[] = []
  const w = h.windKmh
  if (w != null && w > m.windOk) {
    const over = Math.min(1, (w - m.windOk) / Math.max(1, m.windMax - m.windOk))
    f.push({
      label: `Viento de ${Math.round(w)} km/h para ${m.name.toLowerCase()}`,
      pts: -Math.round(15 + 45 * over),
      kind: 'modelo',
    })
  }
  if (h.gustKmh != null && h.gustKmh > m.gustMax) {
    f.push({ label: `Rachas de ${Math.round(h.gustKmh)} km/h`, pts: -20, kind: 'modelo' })
  }
  if (h.waveM != null && h.waveM > m.waveOk) {
    const over = Math.min(1, (h.waveM - m.waveOk) / Math.max(0.1, m.waveMax - m.waveOk))
    f.push({
      label: `Olas de ${h.waveM.toFixed(1)} m para ${m.name.toLowerCase()}`,
      pts: -Math.round(12 + 38 * over),
      kind: 'modelo',
    })
  }
  if (m.id !== 'tierra' && h.swellPeriod != null && h.swellPeriod >= 12 && (h.swellM ?? 0) >= 0.8) {
    f.push({ label: `Mar de fondo de ${Math.round(h.swellPeriod)} s`, pts: -10, kind: 'modelo' })
  }
  if (h.precipProb != null && h.precipProb > 70) f.push({ label: 'Lluvia probable', pts: -10, kind: 'modelo' })
  else if (h.precipProb != null && h.precipProb >= 40) f.push({ label: 'Posible lluvia', pts: -4, kind: 'modelo' })
  return f
}

const ACTIVITY_BASE = 40
const CONDITIONS_BASE = 90

function scoreHour(h: ScoredInput, pressure3hAgo: number | null, p: SpeciesProfile, m: ModalityProfile) {
  const activity = clamp100(ACTIVITY_BASE + activityFactors(h, pressure3hAgo, p).reduce((s, x) => s + x.pts, 0))
  const conditions = clamp100(CONDITIONS_BASE + conditionsFactors(h, m).reduce((s, x) => s + x.pts, 0))
  // Combined: activity-led, but unusable conditions cap the result — a great
  // bite you cannot fish is not a great hour.
  let score = Math.round(activity * 0.6 + conditions * 0.4)
  if (conditions < 30) score = Math.min(score, 35)
  return { activity, conditions, score: clamp100(score) }
}

/** Minimal identity for caching — excludes bulky fields so the cache key is tight. */
type SpotKey = { slug: string; lat: number; lon: number; type: 'mar' | 'interior' }

async function computeMarineForecast(
  spot: SpotKey,
  speciesId?: string | null,
  modalityId?: string | null,
): Promise<MarineForecast> {
  const profile = getSpecies(speciesId)
  const modality = getModality(modalityId)
  /*
   * Se pide por CELDA del modelo, no por punto exacto.
   *
   * Open-Meteo trabaja con una malla de unos 11 km: Chipiona y Rota caen en la
   * misma celda y devuelven exactamente el mismo dato, pero se pedían por
   * separado. Redondeando a 0,1° (≈11 km) los 195 puntos se quedan en unas
   * decenas de coordenadas distintas, y como la URL es la clave de caché, todos
   * los puntos de una celda comparten una sola petición.
   *
   * No se pierde precisión porque esa precisión nunca existió: el modelo ya
   * estaba devolviendo el valor de la celda, no el del punto.
   */
  const celda = (n: number) => (Math.round(n * 10) / 10).toFixed(1)
  const cLat = celda(spot.lat)
  const cLon = celda(spot.lon)

  const forecastUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${cLat}&longitude=${cLon}` +
    `&hourly=temperature_2m,precipitation,precipitation_probability,weather_code,cloud_cover,surface_pressure,wind_speed_10m,wind_gusts_10m,wind_direction_10m,is_day,uv_index,visibility` +
    `&timezone=Europe%2FMadrid&forecast_days=7`
  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine?latitude=${cLat}&longitude=${cLon}` +
    `&hourly=wave_height,wave_direction,wave_period,swell_wave_height,swell_wave_period,swell_wave_direction,ocean_current_velocity,ocean_current_direction,sea_surface_temperature` +
    `&timezone=Europe%2FMadrid&forecast_days=7`

  const [forecast, marine] = await Promise.all([
    getJson(forecastUrl),
    spot.type === 'mar' ? getJson(marineUrl) : Promise.resolve(null),
  ])
  const emptyMeta = { fetchedAt: null, gridKm: null, marineGridKm: null }
  if (!forecast?.hourly?.time) return { available: false, hasMarine: false, hours: [], meta: emptyMeta }

  // Trust metadata: when the data was fetched and how far the model grid point
  // sits from the actual spot (Open-Meteo returns its snapped coordinates).
  const meta: MarineForecast['meta'] = {
    fetchedAt: Date.now(),
    gridKm:
      typeof forecast.latitude === 'number' && typeof forecast.longitude === 'number'
        ? distanceKm(spot.lat, spot.lon, forecast.latitude, forecast.longitude)
        : null,
    marineGridKm:
      marine && typeof marine.latitude === 'number' && typeof marine.longitude === 'number'
        ? distanceKm(spot.lat, spot.lon, marine.latitude, marine.longitude)
        : null,
  }

  const off = (forecast.utc_offset_seconds ?? 0) * 1000
  const fh = forecast.hourly
  const toMs = (t: string) => Date.parse(`${t}:00Z`) - off

  // Marine values indexed by time string for a safe merge.
  const mh = marine?.hourly
  const mIndex = new Map<string, number>()
  if (mh?.time) mh.time.forEach((t: string, i: number) => mIndex.set(t, i))

  // Solunar (periods + twilight) for each date in the range.
  const solCache = new Map<string, SolunarDay>()
  const solFor = (dateISO: string) => {
    let s = solCache.get(dateISO)
    if (!s) {
      s = solunarDay(spot.lat, spot.lon, dateISO)
      solCache.set(dateISO, s)
    }
    return s
  }

  const now = Date.now()
  const nowHour = Math.floor(now / 3600000)

  const points: ScoredInput[] = fh.time.map((t: string, i: number) => {
    const time = toMs(t)
    const dateISO = t.slice(0, 10)
    const sol = solFor(dateISO)
    const inPeriod = sol.periods.some((p) => time + 3600000 > p.start && time < p.end)
    const twilight = [sol.sunrise, sol.sunset].some((tw) => tw != null && Math.abs(tw - time) <= 60 * 60000)
    const mi = mh ? mIndex.get(t) : undefined
    const dir = num(fh.wind_direction_10m?.[i])
    return {
      time,
      dateISO,
      hourLabel: t.slice(11, 16),
      isDay: fh.is_day?.[i] === 1,
      temp: num(fh.temperature_2m?.[i]),
      windKmh: num(fh.wind_speed_10m?.[i]),
      gustKmh: num(fh.wind_gusts_10m?.[i]),
      windDir: dir,
      windDirLabel: windDirLabel(dir),
      pressure: num(fh.surface_pressure?.[i]),
      precipProb: num(fh.precipitation_probability?.[i]),
      precipMm: num(fh.precipitation?.[i]),
      cloud: num(fh.cloud_cover?.[i]),
      code: num(fh.weather_code?.[i]),
      waveM: mi != null ? num(mh.wave_height?.[mi]) : null,
      wavePeriod: mi != null ? num(mh.wave_period?.[mi]) : null,
      waveDir: mi != null ? num(mh.wave_direction?.[mi]) : null,
      swellM: mi != null ? num(mh.swell_wave_height?.[mi]) : null,
      swellPeriod: mi != null ? num(mh.swell_wave_period?.[mi]) : null,
      swellDir: mi != null ? num(mh.swell_wave_direction?.[mi]) : null,
      currentKmh: mi != null ? num(mh.ocean_current_velocity?.[mi]) : null,
      currentDir: mi != null ? num(mh.ocean_current_direction?.[mi]) : null,
      seaTempC: mi != null ? num(mh.sea_surface_temperature?.[mi]) : null,
      uv: num(fh.uv_index?.[i]),
      visibilityKm: num(fh.visibility?.[i]) != null ? Math.round((fh.visibility[i] as number) / 100) / 10 : null,
      solunar: inPeriod,
      twilight,
      isNow: Math.floor(time / 3600000) === nowHour,
    }
  })

  const hours: HourPoint[] = points.map((p, i) => ({
    ...p,
    ...scoreHour(p, i >= 3 ? points[i - 3].pressure : null, profile, modality),
  }))

  return { available: hours.length > 0, hasMarine: !!mh, hours, meta }
}

/**
 * Cached compute: the fetch is already in the Data Cache, but parsing and
 * scoring 168 hourly points ran on every request. Now the whole scored result
 * is cached per (spot, species, modality) and shared across all visitors,
 * recomputed at most every 30 min — the biggest reusable CPU on the dashboard.
 * The only time-dependent field, `isNow`, is re-stamped fresh below.
 */
const cacheMarineForecast = unstable_cache(
  async (spot: SpotKey, speciesId: string | null, modalityId: string | null) => {
    const r = await computeMarineForecast(spot, speciesId, modalityId)
    // Un parte vacío NO se guarda: se quedaría 3 horas aunque Open-Meteo volviera
    // en un minuto. Lanzar es la forma de que la caché no lo apunte.
    if (!r.available) throw new Error(SIN_PREVISION)
    return r
  },
  ['marine-forecast-v1'],
  { revalidate: FORECAST_REVALIDATE_S, tags: ['marine-forecast'] },
)

const SIN_PREVISION = 'sin-prevision'
const PREVISION_VACIA: MarineForecast = {
  available: false,
  hasMarine: false,
  hours: [],
  meta: { fetchedAt: null, gridKm: null, marineGridKm: null },
}

async function cachedMarineForecast(
  spot: SpotKey,
  speciesId: string | null,
  modalityId: string | null,
): Promise<MarineForecast> {
  try {
    return await cacheMarineForecast(spot, speciesId, modalityId)
  } catch (e) {
    if (e instanceof Error && e.message === SIN_PREVISION) return PREVISION_VACIA
    throw e
  }
}

/** Re-stamp `isNow` from the current time (the cached copy is up to 30 min old). */
function restampNow(base: MarineForecast): MarineForecast {
  if (!base.available || base.hours.length === 0) return base
  const nowHour = Math.floor(Date.now() / 3600000)
  const hours = base.hours.map((h) => {
    const isNow = Math.floor(h.time / 3600000) === nowHour
    return h.isNow === isNow ? h : { ...h, isNow }
  })
  return { ...base, hours }
}

export async function getMarineForecast(
  spot: FishingSpot,
  speciesId?: string | null,
  modalityId?: string | null,
): Promise<MarineForecast> {
  return restampNow(
    await cachedMarineForecast(
      { slug: spot.slug, lat: spot.lat, lon: spot.lon, type: spot.type },
      speciesId ?? null,
      modalityId ?? null,
    ),
  )
}

/**
 * El parte de un punto cualquiera de la carta, no de un spot del catálogo.
 *
 * La clave de caché redondea a 2 decimales (~1,1 km) A PROPÓSITO: la malla del
 * modelo mide varios kilómetros, así que dos puntos separados 200 m devuelven
 * exactamente lo mismo. Redondear no pierde nada y evita fabricar miles de
 * entradas de caché idénticas cada vez que alguien arrastra el dedo por el mapa.
 */
export async function getForecastAt(lat: number, lon: number, modalityId?: string | null): Promise<MarineForecast> {
  const rlat = Math.round(lat * 100) / 100
  const rlon = Math.round(lon * 100) / 100
  return restampNow(
    await cachedMarineForecast(
      { slug: `punto:${rlat},${rlon}`, lat: rlat, lon: rlon, type: 'mar' },
      null,
      modalityId ?? null,
    ),
  )
}

/** Pressure 3 h before an hour of the list — for recomputing factor breakdowns at render. */
export function pressure3hAgo(hours: HourPoint[], h: HourPoint): number | null {
  const idx = hours.indexOf(h)
  return idx >= 3 ? hours[idx - 3].pressure : null
}
