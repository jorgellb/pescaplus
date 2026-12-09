import { Suspense } from 'react'
import SpotCatchActivity from './SpotCatchActivity'
import { getSpotActivity, getUserSpotCatches, getLureTips } from '@/lib/catch-reports'
import Link from 'next/link'
import Layout from '@/components/Layout'
import FishRating from '@/components/FishRating'
import HourlyTable from '@/components/forecast/HourlyTable'
import WindChart from '@/components/forecast/WindChart'
import TideChart from '@/components/forecast/TideChart'
import ActivityChart from '@/components/forecast/ActivityChart'
import DayTabs from '@/components/forecast/DayTabs'
import SourceBadge from '@/components/forecast/SourceBadge'
import SpotFavButton from '@/components/forecast/SpotFavButton'
import AlertSignup from '@/components/forecast/AlertSignup'
import ZoneMeetups from '@/components/quedadas/ZoneMeetups'
import { nearestSpots, type FishingSpot } from '@/lib/fishing-spots'
import { rankSpeciesToday } from '@/lib/what-to-fish'
import { solunarDay, type SolunarDay } from '@/lib/solunar'
import {
  getMarineForecast,
  bestWindow,
  groupByDay,
  pressure3hAgo,
  getModality,
  MODALITIES,
  activityFactors,
  conditionsFactors,
  FORECAST_REVALIDATE_S,
  type ScoreFactor,
} from '@/lib/marine-forecast'
import {
  getTides,
  tideCoefficient,
  coefficientLabel,
  tideHeightAt,
  nextExtremes,
  tideRisingAt,
  TIDE_DATUM_NOTE,
  TIDES_REVALIDATE_S,
} from '@/lib/tides'
import { getSpecies, GENERAL, SEA_SPECIES } from '@/lib/fishing-species'
import { gearPicks } from '@/lib/gear-picks'
import ProductImage from '@/components/ProductImage'
import {
  douglasState,
  safetyAlerts,
  navigationWindows,
  outAndBack,
  dayVerdict,
  gearForConditions,
} from '@/lib/sea-state'
import { seawardBearing, windRelation, windRelationLabel } from '@/lib/coast'
import { getRegulation, REGULATIONS_REVIEWED, NATIONAL_SIZES_URL } from '@/lib/fishing-regulations'
import { getZoneGuide } from '@/lib/zone-guides'
import { getZoneClimate, CLIMATE_YEARS } from '@/lib/zone-climate'
import { getCachedBriefing } from '@/lib/spot-briefing'
import { getSessionUser } from '@/lib/auth'
import SpotNotes from '@/components/forecast/SpotNotes'
import { getAemetBulletin, AEMET_REVALIDATE_S, type AemetBulletin } from '@/lib/aemet'
import { aemetZoneFor } from '@/lib/aemet-zones'
import { getAemetObservation, observationAgeMin, isObservationFresh, type AemetObservation } from '@/lib/aemet-obs'
import { AEMET_STATIONS } from '@/lib/aemet-stations'
import {
  getSpotAccuracy,
  getSpotAccuracyHistory,
  type SpotAccuracy,
  type AccuracyPoint,
} from '@/lib/verification-store'
import AccuracyTrend from '@/components/forecast/AccuracyTrend'
import LiveWeatherMap from '@/components/forecast/LiveWeatherMap'
import WhosGoingToday from '@/components/forecast/WhosGoingToday'
import PlanActions from '@/components/forecast/PlanActions'
import { getModelAgreement, AGREEMENT_LABEL } from '@/lib/model-agreement'
import { isSpeciesZone } from '@/lib/species-zones'
import { scoreLabel, scoreHex, windWord, weatherIcon } from '@/lib/forecast-format'
import {
  fmtTime,
  fmtDayLabel,
  fmtDateLong,
  fmtWindowRange,
  todayMadridISO,
  addDaysISO,
  ratingLabel,
} from '@/lib/solunar-format'
import { SITE_URL, breadcrumbJsonLd } from '@/lib/seo'
import CurvaMarea from '@/components/CurvaMarea'
import Icon, { type IconName } from '@/components/icons/Icon'

const MOD_ICON: Record<string, IconName> = { tierra: 'umbrella', kayak: 'kayak', barco: 'boat' }
const MONTH_NAMES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
]

interface StationData {
  obs: AemetObservation | null
  accuracy: SpotAccuracy | null
  history: AccuracyPoint[]
}

/** Streamed: the live AEMET station read + public verification, resolved from a
 * promise so its slow 2-step API never blocks the dashboard's first paint. */
async function StationPanel({
  promise,
  station,
  now,
  nowWindKmh,
}: {
  promise: Promise<StationData>
  station: { idema: string; name: string; km: number }
  now: number
  nowWindKmh: number | null
}) {
  const { obs, accuracy, history } = await promise
  const obsAgeMin = observationAgeMin(obs?.time ?? null, now)
  const obsFresh = isObservationFresh(obsAgeMin)
  return (
    <>
      {obs?.available && (
        <div
          className={`border rounded-xl p-3.5 space-y-2 ${obsFresh ? 'border-accent/30 bg-accent/[0.04]' : 'border-ink/10 bg-ink/[0.02]'}`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p
              className={`font-mono text-[10px] font-bold uppercase tracking-widest inline-flex items-center gap-1.5 ${obsFresh ? 'text-accent' : 'text-ink/60'}`}
            >
              <Icon name="radio" className="w-3.5 h-3.5" strokeWidth={2} />
              {obsFresh ? 'Observado ahora' : 'Última medición'} · estación {obs.stationName} (a {station.km} km)
            </p>
            {obs.time && (
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                {obs.time.slice(11, 16)} UTC
                {!obsFresh && obsAgeMin != null
                  ? ` · hace ${obsAgeMin >= 120 ? `${Math.round(obsAgeMin / 60)} h` : `${obsAgeMin} min`}`
                  : ''}
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[13px] text-ink/85">
            {obs.windKmh != null && (
              <span>
                <strong>Viento medido: {obs.windKmh} km/h</strong>
                {obs.gustKmh != null && ` (rachas ${obs.gustKmh})`}
                {obsFresh && nowWindKmh != null && (
                  <span
                    className={`inline-flex items-center gap-1 ${Math.abs(obs.windKmh - nowWindKmh) <= 5 ? 'text-accent' : 'text-amber-700'}`}
                  >
                    {' '}
                    · modelo {Math.round(nowWindKmh)}{' '}
                    {Math.abs(obs.windKmh - nowWindKmh) <= 5 ? (
                      <Icon name="checkCircle" className="w-3 h-3" strokeWidth={2.2} />
                    ) : (
                      `(Δ${Math.abs(Math.round(obs.windKmh - nowWindKmh))})`
                    )}
                  </span>
                )}
              </span>
            )}
            {obs.tempC != null && <span>Temp: {Math.round(obs.tempC)}°C</span>}
            {obs.pressureHpa != null && <span>Presión: {Math.round(obs.pressureHpa)} hPa</span>}
          </div>
          <p className="font-mono text-[9px] uppercase tracking-wide text-ink/60">
            Dato OBSERVADO (red oficial de estaciones de AEMET) — no es una previsión.
            {!obsFresh && ' La estación no ha reportado en la última hora; no lo comparamos con el modelo.'}
          </p>
        </div>
      )}
      {station.km <= 15 && (
        <div className="space-y-1.5">
          <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60 leading-relaxed inline-flex items-start gap-1.5">
            <Icon name="target" className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={2} />
            <span>
              Fiabilidad verificada:{' '}
              {accuracy
                ? `error medio del viento ±${accuracy.maeKmh} km/h · ${Math.round(accuracy.within5 * 100)}% de días dentro de ±5 (últimas ${accuracy.n} verificaciones contra la estación oficial)`
                : 'comparamos a diario nuestra previsión con la estación oficial de AEMET; primeras cifras públicas en cuanto acumulemos 3 días.'}
            </span>
          </p>
          {history.length >= 3 && (
            <div className="pl-5">
              <AccuracyTrend history={history} />
              <p className="font-mono text-[9px] uppercase tracking-wide text-ink/60 mt-0.5">
                Error por día (verde ≤5 km/h · ámbar ≤10 · rojo más) · encima de la línea = predijimos de más
              </p>
            </div>
          )}
        </div>
      )}
    </>
  )
}

function StationSkeleton({ km }: { km: number }) {
  return (
    <div className="border border-ink/[0.07] rounded-xl bg-ink/[0.02] p-3.5 space-y-2 animate-pulse" aria-hidden>
      <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60 inline-flex items-center gap-1.5">
        <Icon name="radio" className="w-3.5 h-3.5" strokeWidth={2} />
        Consultando estación oficial (a {km} km)…
      </p>
      <div className="h-3 w-2/3 rounded bg-ink/10" />
    </div>
  )
}

/** Streamed: the multi-model confidence chip for one day, from the shared
 * agreement promise (awaited once, distributed to every day's Suspense). */
async function DayAgreementChip({
  promise,
  dateISO,
}: {
  promise: ReturnType<typeof getModelAgreement>
  dateISO: string
}) {
  const agreement = await promise
  const agr = agreement.available ? agreement.days.find((d) => d.dateISO === dateISO) : undefined
  if (!agr) return null
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 ${
        agr.level === 'alta'
          ? 'text-accent border-accent/35'
          : agr.level === 'media'
            ? 'text-amber-700 border-amber-700/35'
            : 'text-red-800 border-red-800/35'
      }`}
      title={`Dispersión media del viento entre los modelos ECMWF (europeo), GFS (americano) e ICON (alemán) para este día: ±${agr.spreadKmh} km/h. Cuanto más coinciden, más fiable es la previsión.`}
    >
      <Icon name="compass" className="w-4 h-4" strokeWidth={1.8} />
      <span className="font-mono text-[10px] font-bold uppercase tracking-widest">
        Confianza {agr.level} · ±{agr.spreadKmh} km/h
      </span>
      <span className="font-mono text-[10px] uppercase tracking-wide text-ink/60 hidden sm:inline">
        {AGREEMENT_LABEL[agr.level]}
      </span>
    </span>
  )
}

/** Streamed: the AI daily briefing reads the day's own computed facts back in
 * plain language. Never blocks the initial paint — the rest of the dashboard
 * (which has every number this text merely narrates) is already useful
 * without it, so it streams in via its own Suspense boundary like the AEMET
 * station read and the model-agreement chip. */
async function DailyBriefing({ promise }: { promise: Promise<string> }) {
  const advice = await promise
  if (!advice) return null
  return (
    <div className="border border-accent/25 rounded-2xl bg-accent/[0.04] p-5 flex items-start gap-3">
      <Icon name="sparkles" className="w-5 h-5 text-accent shrink-0 mt-0.5" strokeWidth={1.6} />
      <div className="min-w-0">
        <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent mb-1">
          El resumen del asesor
        </p>
        <p className="text-[14px] text-ink/85 leading-relaxed">{advice}</p>
      </div>
    </div>
  )
}

function DailyBriefingSkeleton() {
  return (
    <div
      className="border border-ink/[0.07] rounded-2xl bg-ink/[0.02] p-5 flex items-start gap-3 animate-pulse"
      aria-hidden
    >
      <div className="w-5 h-5 rounded-full bg-ink/10 shrink-0" />
      <div className="flex-1 space-y-2 min-w-0">
        <div className="h-2.5 w-1/3 rounded bg-ink/10" />
        <div className="h-3 w-full rounded bg-ink/10" />
        <div className="h-3 w-2/3 rounded bg-ink/10" />
      </div>
    </div>
  )
}

function WindArrow({ deg }: { deg: number | null }) {
  if (deg == null) return <span className="text-ink/60">–</span>
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="currentColor"
      style={{ transform: `rotate(${deg + 180}deg)` }}
      className="inline-block"
    >
      <path d="M12 2l5 10h-3.2v10h-3.6V12H7z" />
    </svg>
  )
}

function Metric({
  label,
  value,
  icon,
  sub,
}: {
  label: string
  value: React.ReactNode
  icon: React.ReactNode
  sub?: string
}) {
  return (
    <div className="border border-ink/[0.07] rounded-xl bg-paper px-3 py-2.5">
      <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60 flex items-center gap-1">
        <span aria-hidden>{icon}</span> {label}
      </p>
      <p className="text-sm font-bold text-ink mt-1 leading-tight">{value}</p>
      {sub && <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60 capitalize">{sub}</p>}
    </div>
  )
}

export default async function SpotDashboard({
  spot: s,
  especie,
  modo,
  buildHref,
  subtitle,
}: {
  spot: FishingSpot
  especie: string | null
  modo: string | null
  /** Builds the URL for species/modality chips (null clears the param). */
  buildHref: (params: { especie: string | null; modo: string | null }) => string
  /** Small line under the title (e.g. "Cerca de Cádiz"). */
  subtitle?: string
}) {
  const species = getSpecies(especie)
  const modality = getModality(s.type === 'mar' ? modo : 'tierra')
  const today = todayMadridISO()
  const days = Array.from({ length: 7 }, (_, i) => solunarDay(s.lat, s.lon, addDaysISO(today, i)))
  const d0 = days[0]
  const aemetZone = aemetZoneFor(s)
  const station = AEMET_STATIONS[s.slug]
  // Block only on what shapes the page: the forecast (and tides for the sea).
  // The two secondary layers — the live AEMET station read and the multi-model
  // confidence — are kicked off here but NOT awaited; they stream in via their
  // own Suspense boundaries so the dashboard paints as soon as the forecast is
  // ready instead of waiting for the slowest of six requests.
  const [forecast, tides, aemet, user] = await Promise.all([
    getMarineForecast(s, species.id === 'general' ? null : species.id, modality.id),
    s.type === 'mar' ? getTides(s.lat, s.lon) : Promise.resolve(null),
    aemetZone ? getAemetBulletin(aemetZone.costa, aemetZone.keyword) : Promise.resolve(null as AemetBulletin | null),
    getSessionUser(),
  ])
  const userCatches = user ? await getUserSpotCatches(user.id, s.slug) : null
  const agreementPromise = getModelAgreement(s.lat, s.lon)
  const stationPromise: Promise<StationData> = station
    ? Promise.all([
        getAemetObservation(station.idema),
        getSpotAccuracy(s.slug).catch(() => null as SpotAccuracy | null),
        getSpotAccuracyHistory(s.slug).catch(() => [] as AccuracyPoint[]),
      ]).then(([obs, accuracy, history]) => ({ obs, accuracy, history }))
    : Promise.resolve({ obs: null, accuracy: null, history: [] })

  const hours = forecast.hours
  const nowHour = hours.find((h) => h.isNow) ?? hours[0] ?? null
  const now = nowHour?.time ?? hours[0]?.time ?? 0
  const todayHours = hours.filter((h) => h.dateISO === today)

  let pressureTrend: string | null = null
  if (nowHour?.pressure != null) {
    const idx = hours.indexOf(nowHour)
    const past = idx >= 3 ? hours[idx - 3] : null
    if (past?.pressure != null) {
      const diff = nowHour.pressure - past.pressure
      pressureTrend = diff > 0.6 ? 'subiendo' : diff < -0.6 ? 'bajando' : 'estable'
    }
  }

  const bestToday = [...todayHours]
    .filter((h) => h.time >= now - 3600000)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .sort((a, b) => a.time - b.time)

  const majors = d0.periods.filter((p) => p.kind === 'mayor')
  const minors = d0.periods.filter((p) => p.kind === 'menor')

  const byDay = groupByDay(hours).slice(0, 7)
  const solByDate = new Map<string, SolunarDay>(days.map((d) => [d.date, d]))
  const dayLabel = (dateISO: string, i: number) => (i === 0 ? 'Hoy' : i === 1 ? 'Mañana' : fmtDayLabel(dateISO))

  const breadcrumbLd = breadcrumbJsonLd([
    { name: 'Inicio', url: SITE_URL },
    { name: 'Mejores horas de pesca', url: `${SITE_URL}/mejores-horas` },
    { name: s.name },
  ])

  const scoreNoun =
    species.id === 'general'
      ? `Índice combinado · ${modality.name.toLowerCase()}`
      : `Índice combinado · ${species.name} · ${modality.name.toLowerCase()}`

  // Safety, sea state, onshore/offshore wind and gear advice.
  const fromNow = nowHour ? hours.slice(Math.max(0, hours.indexOf(nowHour))) : hours
  const alerts = safetyAlerts(fromNow)
  const seaNow = nowHour ? douglasState(nowHour.waveM) : null
  const seaward = seawardBearing(s)
  const windRel =
    seaward != null && nowHour?.windDir != null && (nowHour.windKmh ?? 0) >= 5
      ? windRelationLabel(windRelation(nowHour.windDir, seaward))
      : null
  const gearTips = gearForConditions(nowHour)
  // Aparejos reales para lo que dicen esos consejos y para la especie elegida.
  const picks = await gearPicks(
    species,
    gearTips.map((t) => t.href),
  )
  const uvMaxToday = todayHours.length ? Math.max(...todayHours.map((h) => h.uv ?? 0)) : 0

  // Transparent score breakdown for the current hour (physical model data vs
  // PescaPlus' own calculation, each factor with its contribution).
  const nowActivityFactors: ScoreFactor[] = nowHour
    ? activityFactors(nowHour, pressure3hAgo(hours, nowHour), species)
    : []
  const nowConditionsFactors: ScoreFactor[] = nowHour ? conditionsFactors(nowHour, modality) : []

  // Per-modality condition snapshot for the verdict card (never one sign for all).
  const modalitySnapshot = nowHour
    ? MODALITIES.filter((m) => s.type === 'mar' || m.id === 'tierra').map((m) => {
        const score = Math.max(0, Math.min(100, 90 + conditionsFactors(nowHour, m).reduce((sum, x) => sum + x.pts, 0)))
        return { m, score }
      })
    : []
  const worstFactorNow = [...nowConditionsFactors].sort((a, b) => a.pts - b.pts)[0] ?? null

  // Tides derived AT RENDER from the validated dataset + this page's "now" —
  // never from fetch-time snapshots (they'd contradict the charts under ISR).
  const tidesAll = tides?.available ? tides.all : []
  const upcomingTides = nextExtremes(tidesAll, now)
  const risingNow = tideRisingAt(tidesAll, now)

  // Best of the 7 days (to plan the weekend at a glance).
  const dayAverages = byDay.map((g) => Math.round(g.hours.reduce((sum, h) => sum + h.score, 0) / g.hours.length))
  const bestDayIdx = dayAverages.length ? dayAverages.indexOf(Math.max(...dayAverages)) : -1

  // Racha de días "Excelente" (≥70) seguidos en los próximos 7 días — la
  // pregunta real al planificar un fin de semana no es "¿qué día es mejor?"
  // sino "¿hay una racha para aprovechar?".
  const GOOD_SCORE = 70
  const streaks: { start: number; end: number }[] = []
  let streakStart = -1
  for (let i = 0; i <= dayAverages.length; i++) {
    const good = i < dayAverages.length && dayAverages[i] >= GOOD_SCORE
    if (good) {
      if (streakStart === -1) streakStart = i
    } else {
      if (streakStart !== -1 && i - streakStart >= 2) streaks.push({ start: streakStart, end: i - 1 })
      streakStart = -1
    }
  }
  const bestStreak = streaks.length ? streaks.reduce((a, b) => (b.end - b.start > a.end - a.start ? b : a)) : null

  // Mareas de la semana de un vistazo: mismo coeficiente que ya se calcula
  // día a día en la previsión horaria, aquí simplemente listado para los 7.
  const weekTides = s.type === 'mar' ? days.map((d) => tideCoefficient(d.moonPhase)) : []

  const regulation = getRegulation(s.region)
  const conditionsWord = (v: number) => (v >= 70 ? 'Buenas' : v >= 45 ? 'Regulares' : 'Desfavorables')
  const activityWord = (v: number) => (v >= 70 ? 'Alta' : v >= 50 ? 'Media' : 'Baja')

  // "Qué buscar hoy": season + measured water temperature + sea state + solunar.
  const currentMonth = Number(today.slice(5, 7))
  const speciesPicks =
    s.type === 'mar'
      ? rankSpeciesToday({
          month: currentMonth,
          seaTempC: nowHour?.seaTempC ?? null,
          waveM: nowHour?.waveM ?? null,
          solunarRating: d0.rating,
        }).slice(0, 3)
      : []

  // Next good window from now (hero chip).
  const remainingToday = todayHours.filter((h) => h.time >= now)
  const nextWin = remainingToday.length ? bestWindow(remainingToday) : null

  const nearby = nearestSpots(s, 5)

  const guide = getZoneGuide(s.slug)

  // Histórico real (ERA5, ${CLIMATE_YEARS}) para el mes en curso: la única
  // pregunta que la previsión de 7 días no puede responder por sí sola —
  // "¿esto es normal para la época, o es un día raro?".
  const monthClimate = getZoneClimate(s.slug)?.[currentMonth - 1] ?? null
  const climateWindDiff = monthClimate && nowHour?.windKmh != null ? Math.round(nowHour.windKmh - monthClimate.w) : null

  // "El resumen del asesor": narrates today's own computed facts, never
  // invents numbers. Same generator as the /plan page's tactical advice.
  const briefingFacts: string[] = []
  if (nowHour) briefingFacts.push(`Puntuación general de ahora: ${nowHour.score}/100 (${scoreLabel(nowHour.score)})`)
  if (nextWin)
    briefingFacts.push(
      `Mejor ventana de hoy: ${fmtWindowRange(nextWin.start, nextWin.end, todayHours[0]?.time ?? now)} (puntuación ${nextWin.avg})`,
    )
  briefingFacts.push(`Solunar de hoy: ${ratingLabel(d0.rating)}`)
  if (seaNow) briefingFacts.push(`Estado del mar: ${seaNow.name}`)
  if (risingNow !== null) {
    briefingFacts.push(
      `Marea: ${risingNow ? 'subiendo' : 'bajando'}${upcomingTides[0] ? ` · próxima ${upcomingTides[0].type === 'alta' ? 'pleamar' : 'bajamar'} a las ${fmtTime(upcomingTides[0].time)}` : ''}`,
    )
  }
  if (windRel) briefingFacts.push(`Viento: ${windRel.label}`)
  if (speciesPicks.length)
    briefingFacts.push(`Especies recomendadas hoy: ${speciesPicks.map((p) => p.species.name).join(', ')}`)
  if (alerts.length) briefingFacts.push(`Avisos de seguridad: ${alerts.map((a) => a.text).join('; ')}`)
  const briefingPromise: Promise<string> = briefingFacts.length
    ? getCachedBriefing(
        s.slug,
        today,
        modality.id,
        species.id,
        s.name,
        fmtDateLong(today),
        modality.name,
        species.id === 'general' ? 'cualquier especie' : species.name,
        briefingFacts,
      )
    : Promise.resolve('')

  // "Compartir/imprimir esta ficha" — mismo componente y formato que ya usa /plan.
  const waText = `🎣 Pesca en ${s.name} — ${fmtDateLong(today)}\n${
    nextWin && todayHours.length > 0
      ? `🎯 Mejor ventana: ${fmtWindowRange(Math.max(nextWin.start, now), nextWin.end, todayHours[0].time)} (${nextWin.avg}/100)\n`
      : ''
  }Previsión completa: ${SITE_URL}/mejores-horas/${s.slug}`

  // "Modo capitán": ventana de navegación segura de HOY (no de un día del
  // bucle de 7), para el checklist de seguridad antes de zarpar.
  const todayOuting = s.type === 'mar' && modality.id !== 'tierra' ? outAndBack(todayHours, modality) : null

  const SECTIONS = [
    { id: 'ahora', label: 'Ahora' },
    { id: 'mapa-vivo', label: 'Mapa en vivo' },
    { id: 'prevision', label: '7 días' },
    ...(guide ? [{ id: 'guia', label: 'Guía local' }] : []),
    ...(aemet?.available ? [{ id: 'aemet', label: 'Parte AEMET' }] : []),
    ...(speciesPicks.length ? [{ id: 'especies', label: 'Qué buscar' }] : []),
    { id: 'equipo', label: 'Equipo' },
    { id: 'capitan', label: 'Antes de zarpar' },
    { id: 'notas', label: 'Mis notas' },
    { id: 'sol-luna', label: 'Sol y luna' },
    ...(s.type === 'mar' && regulation ? [{ id: 'normativa', label: 'Normativa' }] : []),
  ]

  return (
    <Layout>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbLd) }} />

      <section className="bg-paper border-b border-ink/[0.07]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
          <nav className="font-mono text-[11px] uppercase tracking-widest text-ink/60 mb-5">
            <Link href="/" className="hover:text-accent">
              Inicio
            </Link>{' '}
            <span className="mx-1">/</span>{' '}
            <Link href="/mejores-horas" className="hover:text-accent">
              Mejores horas
            </Link>{' '}
            <span className="mx-1">/</span> <span className="text-ink">{s.name}</span>
          </nav>
          <p className="font-mono text-xs font-bold uppercase tracking-[0.2em] text-accent mb-3">
            {s.type === 'mar' ? '● Pesca en el mar' : '● Pesca en agua dulce'} · {s.region}
          </p>
          <h1 className="font-display uppercase text-3xl sm:text-4xl md:text-5xl leading-[1.02] text-ink break-words">
            Pesca en {s.name}
          </h1>
          <p className="text-ink/60 text-sm max-w-2xl mt-3">
            {subtitle ? `${subtitle}. ` : ''}Previsión completa para el pescador: viento,{' '}
            {s.type === 'mar' ? 'mareas, oleaje, ' : ''}presión, solunar y las mejores horas. {fmtDateLong(today)}.
          </p>
          {nowHour && (
            <p className="font-mono text-[11px] uppercase tracking-widest text-ink/60 mt-2">
              Hora local (España peninsular): {nowHour.hourLabel} · previsión actualizada{' '}
              {forecast.meta.fetchedAt ? fmtTime(forecast.meta.fetchedAt) : '—'}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3 mt-4 print:hidden">
            <Link
              href={`/mejores-horas/${s.slug}/plan${especie || modo ? `?${new URLSearchParams({ ...(especie ? { especie } : {}), ...(modo ? { modo } : {}) })}` : ''}`}
              className="inline-flex items-center gap-2 bg-ink text-paper px-4 py-2.5 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover-shift hover:bg-accent hover:border-accent"
            >
              <Icon name="clipboard" className="w-4 h-4" strokeWidth={1.8} />
              Genera mi plan de pesca
            </Link>
            <Link
              href={`/mejores-horas/comparar?zonas=${[s.slug, ...nearby.slice(0, 2).map((n) => n.slug)].join(',')}`}
              className="inline-flex items-center gap-2 bg-paper text-ink px-4 py-2.5 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover-shift hover:bg-ink hover:text-paper"
            >
              <Icon name="scale" className="w-4 h-4" strokeWidth={1.7} />
              Comparar con zonas cercanas
            </Link>
            <Link
              href={`/mejores-horas/${s.slug}/planificador`}
              className="inline-flex items-center gap-2 bg-paper text-ink px-4 py-2.5 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover-shift hover:bg-ink hover:text-paper"
            >
              <Icon name="calendar" className="w-4 h-4" strokeWidth={1.8} />
              Planificador de 12 meses
            </Link>
            {/* Solo en zonas de mar: la batimetría y el balizamiento son
                marinos, y en un embalse la carta no tendría nada que enseñar. */}
            {s.type === 'mar' && (
              <Link
                href={`/carta?zona=${s.slug}`}
                className="inline-flex items-center gap-2 bg-paper text-ink px-4 py-2.5 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover-shift hover:bg-ink hover:text-paper"
              >
                <Icon name="compass" className="w-4 h-4" strokeWidth={1.8} />
                Ver el fondo en la carta náutica
              </Link>
            )}
            <Link
              href={`/diario?zona=${s.slug}`}
              className="inline-flex items-center gap-2 bg-paper text-ink px-4 py-2.5 text-sm font-semibold border border-ink/10 rounded-full shadow-hard hover-shift hover:bg-ink hover:text-paper"
            >
              <Icon name="rod" className="w-4 h-4" strokeWidth={1.8} />
              Apunta tu captura
            </Link>
            <SpotFavButton slug={s.slug} name={s.name} />
          </div>
          <div className="mt-3">
            <PlanActions waText={waText} />
          </div>
          {nextWin && todayHours.length > 0 && (
            <p className="inline-flex flex-wrap items-center gap-2 mt-4 rounded-xl border border-accent/30 bg-accent/[0.06] px-3.5 py-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent">
                Próxima ventana hoy
              </span>
              <span className="font-display text-lg text-ink">
                {fmtWindowRange(Math.max(nextWin.start, now), nextWin.end, todayHours[0].time)}
              </span>
              <span
                className="text-paper text-[11px] font-bold rounded px-1.5 py-0.5"
                style={{ background: scoreHex(nextWin.avg) }}
              >
                {nextWin.avg}
              </span>
              <a
                href={`/api/calendario-ventana?zona=${s.slug}&inicio=${Math.max(nextWin.start, now)}&fin=${nextWin.end}&puntuacion=${nextWin.avg}`}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-accent hover:underline ml-1"
              >
                <Icon name="calendar" className="w-3 h-3" strokeWidth={2} />
                Añadir al calendario
              </a>
            </p>
          )}
        </div>
      </section>

      {/* In-page sticky nav */}
      <nav
        className="sticky top-16 z-40 bg-paper/95 backdrop-blur-sm border-b border-ink/10 print:hidden"
        aria-label="Secciones de la previsión"
      >
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex gap-1.5 overflow-x-auto py-2 scrollbar-none">
          {SECTIONS.map((sec) => (
            <a
              key={sec.id}
              href={`#${sec.id}`}
              className="flex-shrink-0 px-3.5 py-1.5 text-[13px] font-medium text-ink/70 border border-ink/[0.07] rounded-full hover:bg-ink hover:text-paper transition-colors"
            >
              {sec.label}
            </a>
          ))}
        </div>
      </nav>

      <section className="max-w-6xl mx-auto px-4 py-10 sm:px-6 space-y-10">
        {/* Official AEMET coastal warning */}
        {aemet?.hasAviso && (
          <div
            role="alert"
            className="rounded-2xl border border-red-700/40 bg-red-700/[0.07] text-red-900 px-5 py-4 text-sm font-semibold flex items-start gap-3"
          >
            <Icon name="warning" className="w-5 h-5 shrink-0" strokeWidth={2} />
            <span>
              <span className="font-mono text-[10px] font-bold uppercase tracking-widest block mb-1">
                Aviso oficial de AEMET · fenómenos costeros
              </span>
              {aemet.avisoTexto}
            </span>
          </div>
        )}

        {/* Safety alerts */}
        {alerts.map((a, i) => (
          <div
            key={i}
            role="alert"
            className={`rounded-2xl border px-5 py-4 text-sm font-semibold flex items-start gap-3 ${
              a.level === 'peligro'
                ? 'border-red-700/40 bg-red-700/[0.07] text-red-900'
                : 'border-amber-600/40 bg-amber-500/[0.08] text-amber-900'
            }`}
          >
            <Icon name={a.level === 'peligro' ? 'ban' : 'warning'} className="w-5 h-5 shrink-0" strokeWidth={2} />
            <span>{a.text}</span>
          </div>
        ))}

        {/* AI daily briefing — streamed, never blocks the rest of the page */}
        <Suspense fallback={<DailyBriefingSkeleton />}>
          <DailyBriefing promise={briefingPromise} />
        </Suspense>

        {/* Modality + species selectors (sea only) */}
        {s.type === 'mar' && (
          <div className="border border-ink/10 rounded-2xl bg-paper p-4 space-y-4 print:hidden">
            <div className="space-y-2">
              <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink/60">
                ¿Desde dónde pescas?
              </p>
              <div className="flex flex-wrap gap-2">
                {MODALITIES.map((m) => {
                  const active = m.id === modality.id
                  return (
                    <Link
                      key={m.id}
                      href={buildHref({ especie, modo: m.id === 'tierra' ? null : m.id })}
                      scroll={false}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-bold rounded-xl border transition-colors ${active ? 'bg-accent text-paper border-accent' : 'bg-paper text-ink/80 border-ink/10 hover:bg-ink/5'}`}
                    >
                      <Icon name={MOD_ICON[m.id]} className="w-4 h-4" strokeWidth={2} />
                      {m.name}
                    </Link>
                  )
                })}
              </div>
              <p className="text-[12px] text-ink/60">
                Cada modalidad tiene sus propios umbrales: el mismo viento que activa la orilla puede ser peligroso en
                kayak.
              </p>
            </div>
            <div className="space-y-2 border-t border-ink/10 pt-3">
              <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink/60">Especie objetivo</p>
              <div className="flex flex-wrap gap-2">
                {[GENERAL, ...SEA_SPECIES].map((sp) => {
                  const active = sp.id === species.id
                  return (
                    <Link
                      key={sp.id}
                      href={buildHref({ especie: sp.id === 'general' ? null : sp.id, modo })}
                      scroll={false}
                      className={`px-3 py-1.5 text-sm font-bold rounded-full border transition-colors ${active ? 'bg-ink text-paper border-ink' : 'bg-paper text-ink/80 border-ink/10 hover:bg-ink/5'}`}
                    >
                      {sp.name}
                    </Link>
                  )
                })}
              </div>
              <p className="text-[12px] text-ink/60">{species.tagline}.</p>
            </div>
          </div>
        )}

        {/* NOW dashboard */}
        {nowHour ? (
          <div id="ahora" className="grid grid-cols-1 lg:grid-cols-3 print:grid-cols-1 gap-6 scroll-mt-28">
            <div className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-3 border-b border-ink/[0.07] pb-4">
                <h2 className="font-display uppercase text-2xl text-ink leading-none">Ahora</h2>
                <span className="font-mono text-[11px] uppercase tracking-widest text-ink/60">{nowHour.hourLabel}</span>
              </div>
              <div className="text-center py-5">
                <div className="text-6xl font-display leading-none" style={{ color: scoreHex(nowHour.score) }}>
                  {nowHour.score}
                </div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-ink/60 mt-2">
                  {scoreNoun} · {scoreLabel(nowHour.score)}
                </p>
              </div>

              {/* Verdict per modality — activity vs conditions, never one sign for all */}
              <div className="space-y-1.5 border-t border-ink/[0.07] pt-4">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                    Actividad
                  </span>
                  <span className="font-bold" style={{ color: scoreHex(nowHour.activity) }}>
                    {activityWord(nowHour.activity)} ({nowHour.activity})
                  </span>
                </div>
                {modalitySnapshot.map(({ m, score: cs }) => (
                  <div key={m.id} className="flex items-center justify-between text-[13px]">
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60 inline-flex items-center gap-1">
                      <Icon name={MOD_ICON[m.id]} className="w-3 h-3" strokeWidth={2} />
                      {m.name}
                    </span>
                    <span className="font-bold" style={{ color: scoreHex(cs) }}>
                      {conditionsWord(cs)} ({Math.round(cs)})
                    </span>
                  </div>
                ))}
                {worstFactorNow && worstFactorNow.pts <= -15 && (
                  <p className="text-[11px] text-ink/60 pt-1">Motivo: {worstFactorNow.label.toLowerCase()}.</p>
                )}
              </div>

              <div className="flex items-center justify-between border-t border-ink/[0.07] pt-4">
                <span className="font-mono text-[11px] uppercase tracking-widest text-ink/60">Solunar hoy</span>
                <div className="text-right">
                  <FishRating value={d0.rating} />
                  <p className="font-mono text-[10px] uppercase tracking-widest text-ink/60 mt-1">
                    {ratingLabel(d0.rating)}
                  </p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-2 border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4">
              <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-4">
                Condiciones actuales
              </h2>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <Metric
                  label="Viento"
                  icon={<Icon name="wind" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                  value={
                    <span className="inline-flex items-center gap-1.5">
                      {nowHour.windKmh ?? '–'} km/h <WindArrow deg={nowHour.windDir} /> {nowHour.windDirLabel}
                    </span>
                  }
                  sub={windWord(nowHour.windKmh)}
                />
                <Metric
                  label="Rachas"
                  icon={<Icon name="wind" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                  value={nowHour.gustKmh != null ? `${nowHour.gustKmh} km/h` : '–'}
                />
                <Metric
                  label="Presión"
                  icon={<Icon name="chartBar" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                  value={nowHour.pressure != null ? `${Math.round(nowHour.pressure)} hPa` : '–'}
                  sub={pressureTrend ?? undefined}
                />
                {s.type === 'mar' && (
                  <Metric
                    label="Estado del mar"
                    icon={<Icon name="wave" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                    value={seaNow ? seaNow.name : nowHour.waveM != null ? `${nowHour.waveM.toFixed(1)} m` : '–'}
                    sub={
                      nowHour.waveM != null
                        ? `${nowHour.waveM.toFixed(1)} m · periodo ${nowHour.wavePeriod != null ? Math.round(nowHour.wavePeriod) : '–'}s`
                        : undefined
                    }
                  />
                )}
                {s.type === 'mar' && nowHour.swellM != null && (
                  <Metric
                    label="Mar de fondo"
                    icon={<Icon name="wave" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                    value={`${nowHour.swellM.toFixed(1)} m`}
                    sub={nowHour.swellPeriod != null ? `periodo ${Math.round(nowHour.swellPeriod)}s` : undefined}
                  />
                )}
                {s.type === 'mar' && nowHour.currentKmh != null && (
                  <Metric
                    label="Corriente"
                    icon={<Icon name="compass" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                    value={
                      <span className="inline-flex items-center gap-1.5">
                        {(nowHour.currentKmh / 1.852).toFixed(1)} kn <WindArrow deg={nowHour.currentDir} />
                      </span>
                    }
                  />
                )}
                {s.type === 'mar' && (
                  <Metric
                    label="Tª del mar"
                    icon={<Icon name="fish" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                    value={nowHour.seaTempC != null ? `${nowHour.seaTempC}°C` : '–'}
                  />
                )}
                <Metric
                  label="Temp. aire"
                  icon={<Icon name="thermometer" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                  value={nowHour.temp != null ? `${Math.round(nowHour.temp)}°C` : '–'}
                  sub={uvMaxToday >= 7 ? `UV máx ${Math.round(uvMaxToday)} · protégete` : undefined}
                />
                <Metric
                  label="Cielo"
                  icon={(() => {
                    const wi = weatherIcon(nowHour.code, nowHour.isDay)
                    return wi ? <Icon name={wi} className="w-3.5 h-3.5" strokeWidth={1.8} /> : null
                  })()}
                  value={nowHour.precipProb != null ? `${nowHour.precipProb}% lluvia` : '—'}
                  sub={nowHour.visibilityKm != null ? `visibilidad ${nowHour.visibilityKm} km` : undefined}
                />
                {risingNow !== null && (
                  <Metric
                    label="Marea"
                    icon={<Icon name="wave" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                    value={risingNow ? 'Subiendo ↑' : 'Bajando ↓'}
                    sub={
                      upcomingTides[0]
                        ? `${upcomingTides[0].type === 'alta' ? 'pleamar' : 'bajamar'} ${fmtTime(upcomingTides[0].time)}`
                        : undefined
                    }
                  />
                )}
                <Metric
                  label="Primera luz"
                  icon={<Icon name="sunrise" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                  value={fmtTime(d0.firstLight)}
                  sub={`última luz ${fmtTime(d0.lastLight)}`}
                />
              </div>
              {windRel && (
                <p className="text-[13px] text-ink/70 leading-relaxed border border-ink/[0.07] rounded-xl px-3.5 py-2.5 bg-paper">
                  <span className="font-bold text-ink">{windRel.label}.</span> {windRel.hint}
                  {modality.id !== 'tierra' && windRel.label.startsWith('Viento de mar') && (
                    <span className="text-ink/60">
                      {' '}
                      Ojo: en {modality.name.toLowerCase()} este mismo viento incomoda la navegación.
                    </span>
                  )}
                </p>
              )}

              {/* Live station read + public verification — streamed in so the
                  slower AEMET 2-step API never holds the whole dashboard. */}
              {station && (
                <Suspense fallback={<StationSkeleton km={station.km} />}>
                  <StationPanel promise={stationPromise} station={station} now={now} nowWindKmh={nowHour.windKmh} />
                </Suspense>
              )}

              {/* Transparent breakdown: why this score, factor by factor */}
              {(nowActivityFactors.length > 0 || nowConditionsFactors.length > 0) && (
                <details className="group border border-ink/[0.07] rounded-xl bg-paper px-4 py-3 [&_summary]:list-none">
                  <summary className="flex items-center justify-between gap-3 cursor-pointer text-sm font-bold text-ink">
                    ¿Por qué esta puntuación?
                    <span className="flex-shrink-0 text-accent transition-transform group-open:rotate-45 text-lg leading-none">
                      +
                    </span>
                  </summary>
                  <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-4 text-[13px]">
                    <div>
                      <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60 mb-1.5">
                        Actividad (base 40)
                      </p>
                      {nowActivityFactors.length === 0 && (
                        <p className="text-ink/60">Sin factores destacados a esta hora.</p>
                      )}
                      {nowActivityFactors.map((f) => (
                        <p key={f.label} className="flex justify-between gap-2 py-0.5">
                          <span className="text-ink/70">
                            {f.label}{' '}
                            <span className="text-ink/60">
                              ({f.kind === 'propio' ? 'cálculo PescaPlus' : 'dato físico'})
                            </span>
                          </span>
                          <span className={`font-bold tabular-nums ${f.pts >= 0 ? 'text-accent' : 'text-red-800'}`}>
                            {f.pts >= 0 ? '+' : ''}
                            {f.pts}
                          </span>
                        </p>
                      ))}
                    </div>
                    <div>
                      <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60 mb-1.5">
                        Condiciones · {modality.name} (base 90)
                      </p>
                      {nowConditionsFactors.length === 0 && (
                        <p className="text-ink/60">Sin penalizaciones: condiciones limpias.</p>
                      )}
                      {nowConditionsFactors.map((f) => (
                        <p key={f.label} className="flex justify-between gap-2 py-0.5">
                          <span className="text-ink/70">
                            {f.label} <span className="text-ink/60">(dato físico)</span>
                          </span>
                          <span className={`font-bold tabular-nums ${f.pts >= 0 ? 'text-accent' : 'text-red-800'}`}>
                            {f.pts >= 0 ? '+' : ''}
                            {f.pts}
                          </span>
                        </p>
                      ))}
                    </div>
                  </div>
                  <p className="mt-3 font-mono text-[10px] uppercase tracking-wide text-ink/60">
                    Datos físicos: Open-Meteo (modelo) · Solunar y ponderación: modelo propio de PescaPlus.
                  </p>
                </details>
              )}
              {bestToday.length > 0 && (
                <div className="pt-1">
                  <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink/60 mb-2">
                    Mejores horas hoy
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {bestToday.map((h) => (
                      <span
                        key={h.time}
                        className="inline-flex items-center gap-2 border border-ink/10 rounded-full px-3 py-1.5"
                      >
                        <span className="font-display text-lg text-ink">{h.hourLabel}</span>
                        <span
                          className="text-paper text-[11px] font-bold rounded px-1.5 py-0.5"
                          style={{ background: scoreHex(h.score) }}
                        >
                          {h.score}
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {monthClimate && (
                <div className="border border-ink/[0.07] rounded-xl bg-paper px-3.5 py-2.5 flex items-start gap-2.5">
                  <Icon name="chartBar" className="w-4 h-4 shrink-0 mt-0.5 text-ink/60" strokeWidth={1.7} />
                  <p className="text-[12.5px] text-ink/70 leading-relaxed">
                    <strong className="text-ink">Comparado con {MONTH_NAMES[currentMonth - 1]}</strong> (histórico{' '}
                    {CLIMATE_YEARS}): media de viento {Math.round(monthClimate.w)} km/h · {monthClimate.ok}% de días
                    pescables.
                    {climateWindDiff != null && Math.abs(climateWindDiff) >= 3 && (
                      <>
                        {' '}
                        Hoy sopla {Math.abs(climateWindDiff)} km/h {climateWindDiff > 0 ? 'más' : 'menos'} de lo
                        habitual para la época.
                      </>
                    )}
                  </p>
                </div>
              )}
              <SourceBadge
                source={s.type === 'mar' ? 'Open-Meteo (meteo + marino)' : 'Open-Meteo'}
                kind="previsto"
                fetchedAt={forecast.meta.fetchedAt}
                revalidateS={FORECAST_REVALIDATE_S}
                distanceKm={
                  s.type === 'mar' ? (forecast.meta.marineGridKm ?? forecast.meta.gridKm) : forecast.meta.gridKm
                }
              />
            </div>
          </div>
        ) : (
          <div className="border border-ink/10 rounded-2xl bg-paper p-6 text-sm text-ink/60">
            La previsión meteorológica no está disponible ahora mismo. Vuelve a intentarlo en unos minutos.
          </div>
        )}

        {/* Live wind/rain/wave map — animated, third-party (Windy), purely visual/orientative layer on top of our own scored forecast. */}
        <div id="mapa-vivo" className="space-y-3 scroll-mt-28 print:hidden">
          <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-3 flex items-center gap-2">
            <Icon name="wind" className="w-5 h-5" strokeWidth={1.7} /> Mapa en vivo
          </h2>
          <LiveWeatherMap lat={s.lat} lon={s.lon} spotName={s.name} isSea={s.type === 'mar'} />
          <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60">
            Mapa en vivo de un proveedor externo (Windy.com), independiente de nuestra puntuación · orientativo, no
            sustituye la previsión de arriba.
          </p>
        </div>

        {/* Qué buscar hoy — species intelligence from season + live conditions */}
        {speciesPicks.length > 0 && (
          <div
            id="especies"
            className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4 scroll-mt-28 print:hidden"
          >
            <div className="flex items-center justify-between gap-3 border-b border-ink/[0.07] pb-4">
              <h2 className="font-display uppercase text-2xl text-ink leading-none flex items-center gap-2">
                <Icon name="target" className="w-5 h-5" strokeWidth={1.8} /> Qué buscar hoy
              </h2>
              <Link
                href="/especies"
                className="text-[11px] font-semibold text-accent hover:underline whitespace-nowrap"
              >
                Todas las fichas →
              </Link>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {speciesPicks.map((p, i) => (
                <div
                  key={p.species.id}
                  className={`border rounded-xl p-4 flex flex-col gap-2.5 ${i === 0 ? 'border-accent/40 bg-accent/[0.04]' : 'border-ink/[0.07] bg-paper'}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-display uppercase text-xl text-ink leading-none inline-flex items-center gap-1.5">
                      {i === 0 && <Icon name="star" className="w-4 h-4 text-amber-500" />}
                      {p.species.name}
                    </p>
                    <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                      #{i + 1}
                    </span>
                  </div>
                  <p className="text-[13px] text-ink/65 leading-relaxed flex-1">
                    {p.reasons.length ? `${p.reasons.join(', ')}.` : 'Opción secundaria en estas condiciones.'}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={buildHref({ especie: p.species.id, modo })}
                      scroll={false}
                      className="inline-flex items-center text-[11px] font-semibold text-paper bg-ink hover:bg-accent px-3 py-1.5 rounded-lg transition-colors"
                    >
                      Puntuar para {p.species.name} →
                    </Link>
                    {isSpeciesZone(p.species.id, s.slug) ? (
                      <Link
                        href={`/pesca/${p.species.id}/${s.slug}`}
                        className="inline-flex items-center text-[11px] font-semibold text-ink border border-ink/10 px-3 py-1.5 rounded-lg hover:bg-ink hover:text-paper transition-colors"
                      >
                        Guía en {s.name}
                      </Link>
                    ) : (
                      <Link
                        href={`/especies/${p.species.id}`}
                        className="inline-flex items-center text-[11px] font-semibold text-ink border border-ink/10 px-3 py-1.5 rounded-lg hover:bg-ink hover:text-paper transition-colors"
                      >
                        Ficha
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60">
              Basado en temporada, Tª del agua medida, estado del mar y solunar de hoy · orientativo.
            </p>
          </div>
        )}

        {/* Lo que ninguna previsión sabe: qué está entrando de verdad aquí. */}
        <div className="print:hidden">
          <SpotCatchActivity
            activity={await getSpotActivity(s.slug)}
            spotName={s.name}
            lures={await getLureTips(s.slug, especie)}
          />
        </div>

        {/* 7-day hourly forecast with day selector */}
        {byDay.length > 0 && (
          <div id="prevision" className="space-y-3 scroll-mt-28 print:hidden">
            <h2 className="font-display uppercase text-2xl md:text-3xl leading-none border-b border-ink/[0.07] pb-3">
              Previsión hora a hora · 7 días
            </h2>
            <p className="text-[12px] text-ink/60">
              Elige el día. «Activ.» es la actividad prevista de los peces
              {species.id !== 'general' ? ` (adaptada a ${species.name})` : ''} y «Cond.» las condiciones para{' '}
              {modality.name.toLowerCase()}; verde = mejor. Desliza la tabla para ver todas las horas.
            </p>
            <DayTabs
              labels={byDay.map((g, i) => (
                <span key={g.dateISO} className="inline-flex items-center gap-1">
                  {i === bestDayIdx && <Icon name="star" className="w-3 h-3 text-amber-500" />}
                  {dayLabel(g.dateISO, i)}
                </span>
              ))}
            >
              {byDay.map((g) => {
                const sol = solByDate.get(g.dateISO)
                const win = bestWindow(g.hours)
                const gStart = g.hours[0].time
                const dayExtremes = tidesAll.filter(
                  (e) => e.time >= gStart - 8 * 3600000 && e.time < gStart + 32 * 3600000,
                )
                const coef = sol ? tideCoefficient(sol.moonPhase) : null
                const showTide = dayExtremes.length >= 2
                const tideHeights = showTide ? g.hours.map((h) => tideHeightAt(dayExtremes, h.time)) : undefined
                const outing = s.type === 'mar' && modality.id !== 'tierra' ? outAndBack(g.hours, modality) : null
                const navWins =
                  s.type === 'mar' && modality.id === 'tierra' ? navigationWindows(g.hours, getModality('barco')) : []
                const firstHigh = dayExtremes.find((e) => e.time >= gStart && e.type === 'alta')
                const verdict = dayVerdict({
                  hours: g.hours,
                  window: win,
                  tideNote:
                    showTide && firstHigh
                      ? `pleamar a las ${fmtTime(firstHigh.time)}${coef != null ? ` (coef ${coef})` : ''}`
                      : null,
                })
                return (
                  <div key={g.dateISO} className="space-y-5">
                    {verdict && (
                      <p className="text-[15px] text-ink/85 leading-relaxed border-l-4 border-accent bg-accent/[0.05] rounded-r-xl px-4 py-3">
                        <span className="font-bold inline-flex items-center gap-1.5">
                          <Icon name="clipboard" className="w-4 h-4" strokeWidth={1.8} />
                          Veredicto:
                        </span>{' '}
                        {verdict}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-3 py-2">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent">
                          Mejor ventana
                        </span>
                        {win ? (
                          <>
                            <span className="font-display text-lg text-ink">
                              {fmtWindowRange(win.start, win.end, gStart)}
                            </span>
                            <span
                              className="text-paper text-[11px] font-bold rounded px-1.5 py-0.5"
                              style={{ background: scoreHex(win.avg) }}
                            >
                              {win.avg}
                            </span>
                          </>
                        ) : (
                          <span className="text-sm text-ink/60">dato no disponible</span>
                        )}
                      </span>
                      {sol && (
                        <span
                          className="inline-flex items-center gap-2 rounded-xl border border-ink/10 px-3 py-2"
                          title="Cálculo astronómico propio de PescaPlus"
                        >
                          <FishRating value={sol.rating} />
                          <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                            solunar (calculado)
                          </span>
                        </span>
                      )}
                      {showTide && coef != null && (
                        <span
                          className="inline-flex items-center gap-2 rounded-xl border border-ink/10 px-3 py-2"
                          title="Estimado del ciclo lunar (viva/muerta), no es el coeficiente oficial de la estación"
                        >
                          <span className="font-display text-lg text-ink">{coef}</span>
                          <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                            coef estimado · {coefficientLabel(coef)}
                          </span>
                        </span>
                      )}
                      <Suspense fallback={null}>
                        <DayAgreementChip promise={agreementPromise} dateISO={g.dateISO} />
                      </Suspense>
                      {navWins.map((w, i) => (
                        <span
                          key={i}
                          className="inline-flex items-center gap-2 rounded-xl border border-ink/10 px-3 py-2"
                          title="Tramo con viento y olas aptos para embarcación menor"
                        >
                          <Icon name="boat" className="w-4 h-4" strokeWidth={1.8} />
                          <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                            Navegación
                          </span>
                          <span className="font-display text-lg text-ink">
                            {fmtWindowRange(w.start, w.end, gStart)}
                          </span>
                        </span>
                      ))}
                    </div>

                    {/* Salida y regreso — the return leg is where trouble happens */}
                    {s.type === 'mar' &&
                      modality.id !== 'tierra' &&
                      (outing ? (
                        <div className="border border-ink/10 rounded-2xl bg-paper p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
                          <span className="inline-flex items-center gap-2">
                            <Icon name={MOD_ICON[modality.id]} className="w-4 h-4" strokeWidth={1.8} />
                            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                              Salida
                            </span>
                            <span className="font-display text-xl text-ink">
                              {outing.departure <= gStart ? '00:00' : fmtTime(outing.departure)}
                            </span>
                          </span>
                          <span className="inline-flex items-center gap-2">
                            <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                              Regreso antes de
                            </span>
                            <span className="font-display text-xl text-ink">
                              {outing.returnBy >= gStart + 24 * 3600000 ? '24:00' : fmtTime(outing.returnBy)}
                            </span>
                          </span>
                          {outing.returnNote && (
                            <span className="text-[13px] text-ink/60">Motivo: {outing.returnNote}.</span>
                          )}
                        </div>
                      ) : (
                        <div className="border border-amber-600/40 bg-amber-500/[0.07] rounded-2xl p-4 text-sm font-semibold text-amber-900 inline-flex items-start gap-1.5">
                          <Icon name={MOD_ICON[modality.id]} className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.8} />
                          Sin ventana segura para {modality.name.toLowerCase()} este día (viento u olas por encima del
                          umbral). Considera pescar desde tierra.
                        </div>
                      ))}

                    <div className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-5 space-y-3">
                      <h3 className="font-display uppercase text-lg text-ink leading-none flex items-center gap-2">
                        <Icon name="chartUp" className="w-4 h-4" strokeWidth={1.8} /> Actividad de pesca del día
                      </h3>
                      <ActivityChart hours={g.hours} window={win} now={now} />
                      <p className="text-[11px] text-ink/60">
                        Curva de puntuación 0-100 · banda verde: mejor ventana · punto: pico del día.
                      </p>
                    </div>

                    <div className={`grid grid-cols-1 ${showTide ? 'lg:grid-cols-2' : ''} gap-6`}>
                      <div className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-5 space-y-3">
                        <h3 className="font-display uppercase text-lg text-ink leading-none flex items-center gap-2">
                          <Icon name="wind" className="w-4 h-4" strokeWidth={1.8} /> Viento (km/h)
                        </h3>
                        <WindChart
                          hours={g.hours}
                          sunrise={sol?.sunrise ?? null}
                          sunset={sol?.sunset ?? null}
                          periods={sol?.periods ?? []}
                          now={now}
                        />
                        <p className="text-[11px] text-ink/60">
                          Barras: viento medio · línea: rachas · franjas verdes: periodos solunares · sombreado: noche.
                        </p>
                        <SourceBadge
                          source="Open-Meteo"
                          kind="previsto"
                          fetchedAt={forecast.meta.fetchedAt}
                          revalidateS={FORECAST_REVALIDATE_S}
                          distanceKm={forecast.meta.gridKm}
                        />
                      </div>
                      {showTide && (
                        <div className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-5 space-y-3">
                          <h3 className="font-display uppercase text-lg text-ink leading-none flex items-center gap-2">
                            <Icon name="wave" className="w-4 h-4" strokeWidth={1.8} /> Marea
                          </h3>
                          <TideChart extremes={dayExtremes} dayStart={gStart} now={now} />
                          <p className="text-[11px] text-ink/60">{TIDE_DATUM_NOTE}</p>
                          <SourceBadge
                            source="WorldTides"
                            kind="predicción armónica"
                            fetchedAt={tides?.fetchedAt}
                            revalidateS={TIDES_REVALIDATE_S}
                            extra={
                              tides?.station
                                ? `estación ${tides.station}`
                                : 'validada automáticamente (alternancia y espaciado)'
                            }
                          />
                        </div>
                      )}
                    </div>
                    <HourlyTable hours={g.hours} hasMarine={forecast.hasMarine} tideHeights={tideHeights} />
                  </div>
                )
              })}
            </DayTabs>
          </div>
        )}

        {/* Gear for current conditions */}
        {gearTips.length > 0 && (
          <div
            id="equipo"
            className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4 scroll-mt-28 print:hidden"
          >
            <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-4 flex items-center gap-2">
              <Icon name="package" className="w-5 h-5" strokeWidth={1.7} /> Equipo para estas condiciones
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {gearTips.map((t) => (
                <div
                  key={t.text}
                  className="border border-ink/[0.07] rounded-xl bg-paper p-4 flex flex-col justify-between gap-3"
                >
                  <p className="text-sm text-ink/75 leading-relaxed">{t.text}</p>
                  <Link
                    href={t.href}
                    className="self-start inline-flex items-center gap-1.5 text-sm font-semibold text-paper bg-ink hover:bg-accent px-3.5 py-2 rounded-lg transition-colors"
                  >
                    {t.label} →
                  </Link>
                </div>
              ))}
            </div>

            {/*
              Hasta aquí se decía QUÉ hace falta y se mandaba al pescador a
              buscarlo por su cuenta. Estos son ya los aparejos concretos para
              estas condiciones y esta especie: el consejo y lo que lo resuelve,
              en el mismo sitio.
            */}
            {picks.length > 0 && (
              <div className="pt-2 space-y-3">
                <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                  De nuestra selección
                  {species.id !== 'general' ? ` para ${species.article} ${species.name.toLowerCase()}` : ''}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {picks.map(({ product, reason }) => (
                    <Link
                      key={product.id}
                      href={`/products/${product.id}`}
                      className="group border border-ink/[0.07] rounded-xl bg-paper overflow-hidden hover:border-accent/40 transition-colors flex flex-col"
                    >
                      <div className="relative aspect-square bg-ink/[0.05]">
                        <ProductImage
                          src={product.imageUrl}
                          alt={product.title}
                          sizes="(max-width: 640px) 100vw, 220px"
                          className="absolute inset-0 w-full h-full object-cover"
                        />
                      </div>
                      <div className="p-3 flex flex-col gap-1.5 flex-1">
                        <p className="font-mono text-[10px] uppercase tracking-widest text-accent">{reason}</p>
                        <p className="text-[13px] font-semibold text-ink leading-snug line-clamp-2 group-hover:text-accent transition-colors">
                          {product.title}
                        </p>
                        <p className="mt-auto text-sm font-bold text-ink">
                          {product.price.toFixed(2)} {product.currency}
                        </p>
                      </div>
                    </Link>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* "Modo capitán": todo lo de seguridad en un solo vistazo antes de zarpar. */}
        <div id="capitan" className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4 scroll-mt-28">
          <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-4 flex items-center gap-2">
            <Icon name="lifejacket" className="w-5 h-5" strokeWidth={1.7} /> Antes de zarpar
          </h2>
          {alerts.length > 0 && (
            <p
              className={`text-sm font-semibold rounded-xl border px-3.5 py-2.5 inline-flex items-start gap-2 w-full ${alerts.some((a) => a.level === 'peligro') ? 'border-red-700/40 bg-red-700/[0.07] text-red-900' : 'border-amber-600/40 bg-amber-500/[0.08] text-amber-900'}`}
            >
              <Icon
                name={alerts.some((a) => a.level === 'peligro') ? 'ban' : 'warning'}
                className="w-4 h-4 shrink-0 mt-0.5"
                strokeWidth={2}
              />
              Hay avisos activos para hoy (arriba en esta misma página) — revísalos antes de zarpar.
            </p>
          )}
          {todayOuting && (
            <div className="border border-ink/10 rounded-xl bg-paper p-4 flex flex-wrap items-center gap-x-6 gap-y-2">
              <span className="inline-flex items-center gap-2">
                <Icon name={MOD_ICON[modality.id]} className="w-4 h-4" strokeWidth={1.8} />
                <span className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                  Ventana de navegación segura hoy
                </span>
                <span className="font-display text-xl text-ink">
                  {fmtTime(todayOuting.departure)} – {fmtTime(todayOuting.returnBy)}
                </span>
              </span>
              {todayOuting.returnNote && (
                <span className="text-[13px] text-ink/60">Motivo: {todayOuting.returnNote}.</span>
              )}
            </div>
          )}
          <ul className="space-y-2 text-[14px] text-ink/80">
            {[
              'Chaleco salvavidas puesto, no solo a bordo.',
              'Avisa a alguien en tierra de dónde vas y cuándo vuelves.',
              `Licencia de pesca de ${s.region} en vigor.`,
              'Móvil cargado (y VHF si navegas) — última luz hoy a las ' + fmtTime(d0.lastLight) + '.',
            ].map((tip) => (
              <li key={tip} className="flex items-start gap-2.5">
                <span className="mt-0.5 w-4 h-4 border-2 border-ink/30 rounded flex-shrink-0" aria-hidden />
                <span>{tip}</span>
              </li>
            ))}
          </ul>
          <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60">
            Lista orientativa, no sustituye tu propio juicio ni la normativa de navegación vigente.
          </p>
        </div>

        {/* Tus propias capturas compartidas en esta zona — no confundir con
            SpotCatchActivity, que es el agregado de toda la comunidad. */}
        {userCatches && (
          <div className="border border-ink/[0.07] rounded-2xl bg-paper p-5 space-y-2 print:hidden">
            <p className="font-display uppercase text-lg leading-none inline-flex items-center gap-2">
              <Icon name="fish" className="w-4 h-4" strokeWidth={1.8} />
              Tus capturas en esta zona
            </p>
            <p className="text-sm text-ink/70">
              Has compartido <strong className="text-ink">{userCatches.count}</strong>{' '}
              {userCatches.count === 1 ? 'captura' : 'capturas'} aquí
              {userCatches.topSpeciesIds.length > 0 && (
                <> · {userCatches.topSpeciesIds.map((id) => getSpecies(id).name).join(', ')}</>
              )}{' '}
              · última el {fmtDateLong(userCatches.lastDateISO)}.
            </p>
            <Link
              href={`/diario?zona=${s.slug}`}
              className="text-sm font-semibold text-accent hover:underline inline-flex items-center gap-1"
            >
              Ver en tu diario →
            </Link>
          </div>
        )}

        {/* Private field notes — the section itself handles the logged-out state */}
        <div id="notas" className="scroll-mt-28 print:hidden">
          <SpotNotes spotSlug={s.slug} loggedIn={!!user} />
        </div>

        {/* Regulations — honest: official links, never invented bylaws */}
        {s.type === 'mar' && regulation && (
          <div
            id="normativa"
            className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4 scroll-mt-28 print:hidden"
          >
            <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-4 flex items-center gap-2">
              <Icon name="book" className="w-5 h-5" strokeWidth={1.7} /> ¿Puedo pescar aquí? Normativa en {s.region}
            </h2>
            <ul className="space-y-2 text-[14px] text-ink/80 leading-relaxed">
              <li className="flex gap-2">
                <span className="text-accent font-bold">1.</span>
                <span>
                  <strong>Licencia de pesca marítima recreativa de {s.region}</strong> en vigor (desde tierra y desde
                  embarcación son licencias distintas en la mayoría de comunidades). Trámites:{' '}
                  <a
                    href={regulation.licenseUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent underline"
                  >
                    {regulation.authority}
                  </a>
                  .
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-accent font-bold">2.</span>
                <span>
                  <strong>Tallas mínimas y cupos</strong>: los regula la normativa estatal y autonómica y cambian por
                  especie. Consulta la referencia oficial en el{' '}
                  <a
                    href={NATIONAL_SIZES_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-accent underline"
                  >
                    Ministerio (MAPA)
                  </a>{' '}
                  y la web de tu comunidad.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-accent font-bold">3.</span>
                <span>
                  <strong>Playas y puertos</strong>: en temporada de baño muchos municipios prohíben pescar en zonas
                  balizadas durante el horario de baño (bandos municipales). Confirma el bando del ayuntamiento antes de
                  ir.
                </span>
              </li>
              <li className="flex gap-2">
                <span className="text-accent font-bold">4.</span>
                <span>
                  <strong>Reservas marinas y zonas protegidas</strong> tienen restricciones propias o prohibición total.
                </span>
              </li>
            </ul>
            <p className="font-mono text-[10px] uppercase tracking-wide text-ink/60">
              Revisado: {REGULATIONS_REVIEWED} · Esta tarjeta es orientativa y no sustituye a la normativa oficial —
              confirma siempre en los enlaces.
            </p>
          </div>
        )}

        {/* Sun & moon */}
        <div id="sol-luna" className="grid grid-cols-1 lg:grid-cols-3 gap-6 scroll-mt-28 print:hidden">
          <div className="lg:col-span-2 border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4">
            <h2 className="font-display uppercase text-2xl text-ink leading-none border-b border-ink/[0.07] pb-4">
              Sol, luna y solunar
            </h2>
            <div>
              <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink/60 mb-2">
                Periodos de máxima actividad
              </p>
              <div className="space-y-2">
                {majors.map((p, i) => (
                  <div key={`ma${i}`} className="flex items-center gap-3">
                    <span className="inline-flex items-center justify-center bg-accent text-paper text-[10px] font-semibold st px-2 py-1 rounded-full w-16">
                      Mayor
                    </span>
                    <span className="font-display text-xl text-ink">
                      {fmtTime(p.start)} – {fmtTime(p.end)}
                    </span>
                  </div>
                ))}
                {minors.map((p, i) => (
                  <div key={`mi${i}`} className="flex items-center gap-3">
                    <span className="inline-flex items-center justify-center border border-ink/12 text-ink/60 text-[10px] font-semibold st px-2 py-1 rounded-full w-16">
                      Menor
                    </span>
                    <span className="font-display text-xl text-ink/80">
                      {fmtTime(p.start)} – {fmtTime(p.end)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
              <Metric
                label="Amanecer"
                icon={<Icon name="sunrise" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                value={fmtTime(d0.sunrise)}
              />
              <Metric
                label="Atardecer"
                icon={<Icon name="sunset" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                value={fmtTime(d0.sunset)}
              />
              <Metric
                label="Sale la luna"
                icon={<Icon name="moon" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                value={fmtTime(d0.moonrise)}
              />
              <Metric
                label="Se pone la luna"
                icon={<Icon name="moon" className="w-3.5 h-3.5" strokeWidth={1.8} />}
                value={fmtTime(d0.moonset)}
              />
            </div>
            <SourceBadge
              source="PescaPlus (astronomía propia)"
              kind="calculado"
              extra="precisión ±2 min en salidas y puestas"
            />
          </div>
          <div className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 flex flex-col items-center justify-center text-center gap-2">
            <Icon name="moon" className="w-14 h-14 text-ink" strokeWidth={1.3} />
            <p className="font-bold text-ink text-lg">{d0.moonPhaseName}</p>
            <p className="font-mono text-[11px] uppercase tracking-widest text-ink/60">
              {Math.round(d0.moonIllumination * 100)}% iluminada
            </p>
            <Link href="/calendario" className="mt-2 text-xs font-semibold text-accent hover:underline">
              Ver calendario →
            </Link>
          </div>
        </div>

        {/* 7-day outlook */}
        <div className="space-y-4 print:hidden">
          <h2 className="font-display uppercase text-2xl md:text-3xl leading-none border-b border-ink/[0.07] pb-3">
            Próximos 7 días
          </h2>
          {bestStreak && (
            <p className="inline-flex items-center gap-2 rounded-xl border border-accent/30 bg-accent/[0.06] px-3.5 py-2 text-sm">
              <Icon name="chartUp" className="w-4 h-4 text-accent shrink-0" strokeWidth={1.8} />
              <span className="text-ink/85">
                <strong className="text-ink">Racha de {bestStreak.end - bestStreak.start + 1} días buenos</strong>{' '}
                seguidos: {fmtDayLabel(days[bestStreak.start].date)} a {fmtDayLabel(days[bestStreak.end].date)}.
              </span>
            </p>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-7 gap-3">
            {days.map((d, di) => {
              const dmajors = d.periods.filter((p) => p.kind === 'mayor')
              const isBest = di === bestDayIdx
              const inStreak = bestStreak != null && di >= bestStreak.start && di <= bestStreak.end
              const coef = weekTides[di] ?? null
              return (
                <div
                  key={d.date}
                  className={`border rounded-xl p-3 space-y-2 text-center ${isBest ? 'border-accent bg-accent/[0.06]' : inStreak ? 'border-accent/40 bg-accent/[0.03]' : 'border-ink/[0.07] bg-paper'}`}
                >
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wide text-ink/60 capitalize inline-flex items-center justify-center gap-1">
                    {isBest && <Icon name="star" className="w-3 h-3 text-amber-500" />}
                    {fmtDayLabel(d.date)}
                  </p>
                  <FishRating value={d.rating} className="justify-center" />
                  <div className="font-mono text-[11px] text-ink/60 space-y-0.5">
                    {dmajors.map((p, i) => (
                      <div key={i}>{fmtTime(p.start)}</div>
                    ))}
                  </div>
                  {coef != null && (
                    <p className="font-mono text-[10px] text-ink/60">
                      Coef. {coef} · {coefficientLabel(coef)}
                    </p>
                  )}
                  {isBest && <p className="font-mono text-[9px] uppercase tracking-widest text-accent">Mejor día</p>}
                </div>
              )
            })}
          </div>
        </div>

        {/* Official AEMET coastal bulletin */}
        {aemet?.available && (
          <div
            id="aemet"
            className="border border-ink/10 rounded-2xl bg-paper shadow-hard p-6 space-y-4 scroll-mt-28 print:hidden"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/[0.07] pb-4">
              <h2 className="font-display uppercase text-2xl text-ink leading-none flex items-center gap-2">
                <Icon name="building" className="w-5 h-5" strokeWidth={1.7} /> El parte oficial de AEMET
              </h2>
              <span
                className={`text-[10px] font-semibold st px-2.5 py-1 rounded-full border inline-flex items-center gap-1 ${aemet.hasAviso ? 'border-red-700/40 text-red-800 bg-red-700/[0.06]' : 'border-accent/40 text-accent'}`}
              >
                {aemet.hasAviso ? (
                  <>
                    <Icon name="warning" className="w-3 h-3" strokeWidth={2.2} />
                    Con avisos
                  </>
                ) : (
                  <>
                    <Icon name="checkCircle" className="w-3 h-3" strokeWidth={2.2} />
                    Sin avisos
                  </>
                )}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-ink/[0.07] rounded-xl bg-paper p-4 space-y-1.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                  {aemet.subzonaNombre || 'Aguas costeras'}
                </p>
                <p className="text-[14px] text-ink/80 leading-relaxed">{aemet.subzonaTexto}</p>
              </div>
              <div className="border border-ink/[0.07] rounded-xl bg-paper p-4 space-y-1.5">
                <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-ink/60">
                  Situación general
                </p>
                <p className="text-[14px] text-ink/80 leading-relaxed">{aemet.situacion || '—'}</p>
              </div>
            </div>
            <SourceBadge
              source="AEMET (boletín marítimo costero oficial)"
              kind="previsto"
              fetchedAt={aemet.elaborado ? Date.parse(aemet.elaborado) : null}
              revalidateS={AEMET_REVALIDATE_S}
              extra="© AEMET"
            />
          </div>
        )}

        {/* Local editorial guide — the unique content layer of each zone */}
        {guide && (
          <div id="guia" className="border-t-2 border-ink pt-8 space-y-6 scroll-mt-28 print:hidden">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display uppercase text-3xl md:text-4xl leading-none text-ink">
                Pescar en {s.name}: la guía local
              </h2>
              <span className="font-mono text-[10px] uppercase tracking-widest text-ink/60">
                Guía orientativa · revisada{' '}
                {new Date(guide.generatedAt).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}
              </span>
            </div>
            <p className="text-[16px] text-ink/85 leading-relaxed max-w-3xl first-letter:font-display first-letter:text-5xl first-letter:float-left first-letter:mr-2 first-letter:leading-[0.85]">
              {guide.intro}
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="border border-ink/[0.07] rounded-2xl bg-paper p-5 space-y-2">
                <h3 className="font-display uppercase text-xl text-ink leading-none flex items-center gap-2">
                  <Icon name="fish" className="w-4 h-4" strokeWidth={1.8} /> Qué se pesca
                </h3>
                <p className="text-[14px] text-ink/75 leading-relaxed">{guide.species}</p>
              </div>
              <div className="border border-ink/[0.07] rounded-2xl bg-paper p-5 space-y-2">
                <h3 className="font-display uppercase text-xl text-ink leading-none flex items-center gap-2">
                  <Icon name="rod" className="w-4 h-4" strokeWidth={1.8} /> Cómo se pesca
                </h3>
                <p className="text-[14px] text-ink/75 leading-relaxed">{guide.techniques}</p>
              </div>
            </div>
            <div className="border-l-4 border-accent bg-accent/[0.05] rounded-r-2xl px-5 py-4">
              <h3 className="font-mono text-[10px] font-bold uppercase tracking-widest text-accent mb-1.5 inline-flex items-center gap-1">
                <Icon name="calendar" className="w-3 h-3" strokeWidth={2} />
                Cuándo ir
              </h3>
              <p className="text-[14px] text-ink/80 leading-relaxed">{guide.seasons}</p>
            </div>
            <div>
              <h3 className="font-display uppercase text-xl text-ink leading-none mb-3">Consejos de la zona</h3>
              <ul className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {guide.tips.map((t, i) => (
                  <li
                    key={i}
                    className="flex items-start gap-2.5 border border-ink/[0.07] rounded-xl bg-paper px-4 py-3 text-[13px] text-ink/75 leading-relaxed"
                  >
                    <span className="text-accent font-bold flex-shrink-0" aria-hidden>
                      {i + 1}.
                    </span>{' '}
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}

        {/* SEO copy + internal links */}
        <div className="border-t border-ink/[0.07] pt-8 space-y-3 text-[15px] text-ink/80 leading-relaxed print:hidden">
          <h2 className="font-display uppercase text-2xl text-ink">Cómo leer la previsión de pesca de {s.name}</h2>
          <p>
            La <strong>puntuación de pesca</strong> combina la teoría solunar (posición de la luna), el viento, la
            tendencia de la presión atmosférica{s.type === 'mar' ? ', el oleaje' : ''} y la luz del amanecer y el
            atardecer{s.type === 'mar' ? ', y puedes afinarla por especie' : ''}. Busca las horas en verde: suelen
            coincidir con periodos solunares y bajadas de presión con viento moderado que riza el agua.
          </p>
          <p>
            Prepárate con el equipo adecuado:{' '}
            <Link href="/categories/canas" className="text-accent underline">
              cañas
            </Link>
            ,{' '}
            <Link href="/categories/carretes" className="text-accent underline">
              carretes
            </Link>{' '}
            y{' '}
            <Link href="/categories/senuelos" className="text-accent underline">
              señuelos
            </Link>
            , revisa nuestras{' '}
            <Link href="/guias" className="text-accent underline">
              guías
            </Link>{' '}
            o pregunta a nuestro{' '}
            <Link href="/advice" className="text-accent underline">
              asesor
            </Link>
            .
          </p>
        </div>

        {/* "Voy hoy" — lightweight social signal, separate from a full quedada */}
        <div className="print:hidden">
          <WhosGoingToday spotSlug={s.slug} loggedIn={!!user} />
        </div>

        {/* Quedadas de pesca en esta zona — streamed so it never blocks the forecast */}
        <div className="print:hidden">
          <Suspense fallback={null}>
            <ZoneMeetups spotSlug={s.slug} spotName={s.name} />
          </Suspense>
        </div>

        {/* Window alerts by email */}
        <div className="print:hidden">
          <AlertSignup spotSlug={s.slug} spotName={s.name} isSea={s.type === 'mar'} />
        </div>

        {/* Nearby zones — true nearest by distance */}
        <div className="border-t border-ink/[0.07] pt-8 print:hidden">
          <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-ink/60 mb-3">Zonas cercanas</p>
          <div className="flex flex-wrap gap-2">
            {nearby.map((o) => (
              <Link
                key={o.slug}
                href={`/mejores-horas/${o.slug}`}
                className="px-3 py-1.5 text-sm font-semibold text-ink border border-ink/10 rounded-full hover:bg-ink hover:text-paper transition-colors"
              >
                {o.name} <span className="font-mono text-[10px] uppercase tracking-widest opacity-70">{o.region}</span>
              </Link>
            ))}
            <Link
              href="/mejores-horas"
              className="px-3 py-1.5 text-sm font-semibold text-accent border border-accent/30 rounded-full hover:bg-accent hover:text-paper transition-colors"
            >
              Ver mapa completo →
            </Link>
          </div>
        </div>
      </section>

      {/* La curva del día. Va tras las métricas porque «subiendo/bajando» dice el
       * estado pero no la FORMA: cuánto queda de subida, si el pico es plano o
       * brusco, y a qué hora coincide con el amanecer. */}
      {tidesAll.length > 0 && (
        <section className="max-w-5xl mx-auto px-4 sm:px-6 pb-8">
          <CurvaMarea extremes={tidesAll} ahora={now} smallRange={!!tides?.smallRange} />
        </section>
      )}
    </Layout>
  )
}
