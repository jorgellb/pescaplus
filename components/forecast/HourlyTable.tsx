import type { HourPoint } from '@/lib/marine-forecast'
import { scoreHex, windHex, waveHex, weatherIcon } from '@/lib/forecast-format'
import { fmtDayLabel } from '@/lib/solunar-format'
import Icon from '@/components/icons/Icon'

function WindArrow({ deg }: { deg: number | null }) {
  if (deg == null) return <span className="text-ink/60">–</span>
  return (
    <svg
      width="11"
      height="11"
      viewBox="0 0 24 24"
      fill="currentColor"
      style={{ transform: `rotate(${deg + 180}deg)` }}
      className="inline-block"
    >
      <path d="M12 2l5 10h-3.2v10h-3.6V12H7z" />
    </svg>
  )
}

const LABEL =
  'sticky left-0 z-10 bg-paper text-left font-mono text-[10px] font-bold uppercase tracking-wide text-ink/60 px-2 py-1 whitespace-nowrap border-r border-ink/[0.07]'
const CELL = 'text-center px-1 py-1 text-[11px] tabular-nums border-l border-ink/[0.06]'

export default function HourlyTable({
  hours,
  hasMarine,
  tideHeights,
}: {
  hours: HourPoint[]
  hasMarine: boolean
  /** Tide height (m) aligned with `hours`, when a tide provider is configured. */
  tideHeights?: (number | null)[]
}) {
  if (hours.length === 0) return null
  const hasTide = !!tideHeights && tideHeights.some((v) => v != null)

  // Group by day for the header.
  const groups: { date: string; span: number }[] = []
  for (const h of hours) {
    const last = groups[groups.length - 1]
    if (last && last.date === h.dateISO) last.span += 1
    else groups.push({ date: h.dateISO, span: 1 })
  }

  const colBg = (h: HourPoint) =>
    h.isNow ? 'bg-accent/[0.08]' : h.solunar ? 'bg-accent/[0.04]' : !h.isDay ? 'bg-ink/[0.03]' : ''

  return (
    <div className="border border-ink/[0.07] rounded-xl overflow-hidden">
      <div className="overflow-x-auto">
        <table className="border-collapse w-max">
          <thead>
            <tr>
              <th className={`${LABEL} align-bottom`}></th>
              {groups.map((g) => (
                <th
                  key={g.date}
                  colSpan={g.span}
                  className="text-left font-display uppercase text-sm text-ink px-2 py-1.5 border-l border-ink/[0.07] whitespace-nowrap capitalize"
                >
                  {fmtDayLabel(g.date)}
                </th>
              ))}
            </tr>
            <tr>
              <th className={LABEL}>Hora</th>
              {hours.map((h, i) => (
                <th key={i} className={`${CELL} font-mono text-[10px] text-ink/60 font-bold ${colBg(h)}`}>
                  {h.hourLabel.slice(0, 2)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {/* Sky */}
            <tr>
              <td className={LABEL}>Cielo</td>
              {hours.map((h, i) => {
                const icon = weatherIcon(h.code, h.isDay)
                return (
                  <td key={i} className={`${CELL} ${colBg(h)}`}>
                    {icon && <Icon name={icon} className="w-4 h-4 inline-block" strokeWidth={1.8} />}
                  </td>
                )
              })}
            </tr>
            {/* Fish activity */}
            <tr>
              <td className={LABEL} title="Actividad prevista de los peces (solunar, luz, presión, especie)">
                Activ.
              </td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} ${colBg(h)}`}>
                  <span
                    className="inline-block min-w-[22px] rounded text-paper font-bold text-[11px] px-1 py-0.5"
                    style={{ background: scoreHex(h.activity) }}
                  >
                    {h.activity}
                  </span>
                </td>
              ))}
            </tr>
            {/* Modality conditions */}
            <tr>
              <td className={LABEL} title="Condiciones para tu modalidad (viento, rachas, olas)">
                Cond.
              </td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} ${colBg(h)}`}>
                  <span
                    className="inline-block min-w-[22px] rounded text-paper font-bold text-[11px] px-1 py-0.5"
                    style={{ background: scoreHex(h.conditions) }}
                  >
                    {h.conditions}
                  </span>
                </td>
              ))}
            </tr>
            {/* Wind */}
            <tr>
              <td className={LABEL}>Viento</td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} font-bold ${colBg(h)}`} style={{ color: windHex(h.windKmh) }}>
                  {h.windKmh ?? '–'}
                </td>
              ))}
            </tr>
            {/* Gusts */}
            <tr>
              <td className={LABEL}>Rachas</td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} text-ink/60 ${colBg(h)}`}>
                  {h.gustKmh ?? '–'}
                </td>
              ))}
            </tr>
            {/* Direction */}
            <tr>
              <td className={LABEL}>Dir.</td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} text-ink/70 ${colBg(h)}`} title={h.windDirLabel ?? ''}>
                  <WindArrow deg={h.windDir} />
                </td>
              ))}
            </tr>
            {hasMarine && (
              <>
                {/* Waves */}
                <tr>
                  <td className={LABEL}>Olas m</td>
                  {hours.map((h, i) => (
                    <td key={i} className={`${CELL} font-bold ${colBg(h)}`} style={{ color: waveHex(h.waveM) }}>
                      {h.waveM != null ? h.waveM.toFixed(1) : '–'}
                    </td>
                  ))}
                </tr>
                {/* Period */}
                <tr>
                  <td className={LABEL}>Periodo s</td>
                  {hours.map((h, i) => (
                    <td key={i} className={`${CELL} text-ink/60 ${colBg(h)}`}>
                      {h.wavePeriod != null ? Math.round(h.wavePeriod) : '–'}
                    </td>
                  ))}
                </tr>
                {/* Wave direction */}
                <tr>
                  <td className={LABEL}>Dir. olas</td>
                  {hours.map((h, i) => (
                    <td key={i} className={`${CELL} text-ink/60 ${colBg(h)}`}>
                      <WindArrow deg={h.waveDir} />
                    </td>
                  ))}
                </tr>
              </>
            )}
            {hasTide && tideHeights && (
              <tr>
                <td className={LABEL}>Marea m</td>
                {hours.map((h, i) => (
                  <td key={i} className={`${CELL} text-ink/70 ${colBg(h)}`}>
                    {tideHeights[i] != null ? tideHeights[i]!.toFixed(1) : '–'}
                  </td>
                ))}
              </tr>
            )}
            {/* Temp */}
            <tr>
              <td className={LABEL}>Temp °C</td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} text-ink/70 ${colBg(h)}`}>
                  {h.temp != null ? Math.round(h.temp) : '–'}
                </td>
              ))}
            </tr>
            {/* UV */}
            <tr>
              <td className={LABEL}>UV</td>
              {hours.map((h, i) => (
                <td
                  key={i}
                  className={`${CELL} ${colBg(h)} ${h.uv != null && h.uv >= 8 ? 'text-ink font-bold' : 'text-ink/60'}`}
                >
                  {h.uv != null ? Math.round(h.uv) : '–'}
                </td>
              ))}
            </tr>
            {/* Precip */}
            <tr>
              <td className={LABEL}>Lluvia %</td>
              {hours.map((h, i) => (
                <td
                  key={i}
                  className={`${CELL} ${colBg(h)} ${h.precipProb != null && h.precipProb >= 50 ? 'text-ink font-bold' : 'text-ink/60'}`}
                >
                  {h.precipProb ?? '–'}
                </td>
              ))}
            </tr>
            {/* Pressure */}
            <tr>
              <td className={LABEL}>Presión</td>
              {hours.map((h, i) => (
                <td key={i} className={`${CELL} text-ink/60 text-[10px] ${colBg(h)}`}>
                  {h.pressure != null ? Math.round(h.pressure) : '–'}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}
