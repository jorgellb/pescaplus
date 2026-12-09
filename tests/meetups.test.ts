import { describe, it, expect, beforeEach } from 'vitest'
import {
  validateMeetup,
  createMeetup,
  listMeetupsBySpot,
  getMeetupByToken,
  getMeetup,
  joinMeetup,
  cancelMeetup,
  costInfo,
  removeRsvp,
} from '@/lib/meetups-store'

// No DATABASE_URL in the test env → the store uses its in-memory backend, which
// exercises the same logic (validation, capacity, auto-confirm, token auth).
const g = globalThis as unknown as { __pescaplusMeetups?: unknown[]; __pescaplusRsvps?: unknown[] }
beforeEach(() => {
  g.__pescaplusMeetups = []
  g.__pescaplusRsvps = []
})

const base = {
  hostName: 'Jorge',
  hostContact: 'wa.me/34600000000',
  spotSlug: 'cadiz',
  dateISO: '2026-08-01',
  timeStart: '07:00',
  modality: 'kayak' as const,
  targetSpecies: 'lubina',
  level: 'medio',
  maxPlaces: 4,
  minToConfirm: 2,
}

describe('meetups store — quedadas CRUD (memory path)', () => {
  it('rejects invalid input', () => {
    expect(validateMeetup({ ...base, hostName: '' })).toMatch(/anfitri/i)
    expect(validateMeetup({ ...base, dateISO: 'nope' })).toMatch(/fecha/i)
    expect(validateMeetup({ ...base, timeStart: '7am' })).toMatch(/hora/i)
    expect(validateMeetup(base)).toBeNull()
  })

  it('creates a meetup that starts open with a private token', async () => {
    const m = await createMeetup(base)
    expect(m.status).toBe('open')
    expect(m.placesTaken).toBe(0)
    expect(m.manageToken).toMatch(/^mt_/)
    const list = await listMeetupsBySpot('cadiz', '2026-07-01')
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe(m.id)
  })

  it('auto-confirms once the minimum places are reached', async () => {
    const m = await createMeetup(base)
    let r = await joinMeetup(m.id, { name: 'Ana' })
    expect(r.meetup.placesTaken).toBe(1)
    expect(r.meetup.status).toBe('open')
    expect(r.waitlisted).toBe(false)
    r = await joinMeetup(m.id, { name: 'Luis' })
    expect(r.meetup.placesTaken).toBe(2)
    expect(r.meetup.status).toBe('confirmed') // reached minToConfirm=2
  })

  it('sends overflow to the waiting list and auto-promotes when a spot frees', async () => {
    const m = await createMeetup({ ...base, maxPlaces: 3, minToConfirm: 1 })
    const a = await joinMeetup(m.id, { name: 'Ana', places: 2 })
    expect(a.waitlisted).toBe(false)
    // Only 1 spot left → a party of 2 goes to the waitlist, not rejected.
    const p = await joinMeetup(m.id, { name: 'Pepe', places: 2 })
    expect(p.waitlisted).toBe(true)
    expect(p.meetup.placesTaken).toBe(2) // still just Ana's party in
    expect(p.meetup.waitlist).toHaveLength(1)
    // Host removes Ana → the spot frees and Pepe (2) now fits → auto-promoted.
    const anaRsvpId = p.meetup.rsvps.find((x) => x.name === 'Ana')!.id
    const after = await removeRsvp(m.id, anaRsvpId, m.manageToken)
    expect(after!.placesTaken).toBe(2) // Pepe promoted
    expect(after!.waitlist).toHaveLength(0)
    expect(after!.rsvps.some((x) => x.name === 'Pepe')).toBe(true)
  })

  it('only the holder of the management token can cancel', async () => {
    const m = await createMeetup(base)
    expect(await getMeetupByToken(m.id, 'wrong')).toBeNull()
    expect(await getMeetupByToken(m.id, m.manageToken)).not.toBeNull()
    expect(await cancelMeetup(m.id, 'wrong')).toBe(false)
    expect(await cancelMeetup(m.id, m.manageToken)).toBe(true)
    // Cancelled meetups drop out of the zone listing.
    expect(await listMeetupsBySpot('cadiz', '2026-07-01')).toHaveLength(0)
  })

  it('splits shared cost dynamically — cheaper per head as the group grows', async () => {
    // Total 60 €, boat for 5 attendees (6 aboard with the host).
    const m = await createMeetup({
      ...base,
      modality: 'barco',
      maxPlaces: 5,
      minToConfirm: 2,
      costMode: 'reparto',
      totalCost: 60,
    })
    // Just the host aboard → 60/1.
    let c = costInfo(m)
    expect(c.mode).toBe('reparto')
    expect(c.perPersonNow).toBe(60)
    expect(c.perPersonFull).toBe(10) // 60 / 6 aboard when full
    // Two join → 3 aboard → 20 €.
    await joinMeetup(m.id, { name: 'Ana' })
    const after = await joinMeetup(m.id, { name: 'Luis' })
    c = costInfo(after.meetup)
    expect(c.perPersonNow).toBe(20)
  })

  it('a "llamada" (open call) accepts a loose time slot and defaults to gratis', async () => {
    // A quedada needs HH:MM; a llamada accepts a franja label.
    expect(validateMeetup({ ...base, kind: 'quedada', timeStart: 'Mañana' })).toMatch(/hora/i)
    expect(validateMeetup({ ...base, kind: 'llamada', timeStart: 'Mañana' })).toBeNull()
    expect(validateMeetup({ ...base, kind: 'llamada', timeStart: '' })).toMatch(/franja/i)

    const m = await createMeetup({
      ...base,
      kind: 'llamada',
      timeStart: 'Flexible',
      costMode: 'reparto',
      totalCost: 50,
    })
    expect(m.kind).toBe('llamada')
    expect(m.timeStart).toBe('Flexible')
    // an open call carries no cost regardless of what was sent
    expect(costInfo(m).mode).toBe('gratis')
    // people can still express interest and it confirms at the threshold
    await joinMeetup(m.id, { name: 'Ana' })
    const after = await joinMeetup(m.id, { name: 'Luis' })
    expect(after.meetup.status).toBe('confirmed')
  })

  it('cost mode falls back to gratis when the amount is missing', async () => {
    const m = await createMeetup({ ...base, costMode: 'reparto' }) // no totalCost
    expect(costInfo(m).mode).toBe('gratis')
    expect(costInfo(m).label).toBe('Gratis')
  })

  it('lists only upcoming meetups for the zone, soonest first', async () => {
    await createMeetup({ ...base, dateISO: '2026-08-10', timeStart: '08:00' })
    await createMeetup({ ...base, dateISO: '2026-08-02', timeStart: '06:00' })
    await createMeetup({ ...base, dateISO: '2026-05-01' }) // past relative to the "from" date
    const list = await listMeetupsBySpot('cadiz', '2026-07-15')
    expect(list.map((m) => m.dateISO)).toEqual(['2026-08-02', '2026-08-10'])
  })
})

describe('quedadas — ficha detallada (catálogo compartido con chárters)', () => {
  it('guarda solo ids válidos de técnicas, especies y qué llevar', async () => {
    const m = await createMeetup({
      hostName: 'Ana',
      hostContact: 'ana@x.es',
      spotSlug: 'tarifa',
      dateISO: '2030-09-09',
      timeStart: '07:00',
      modality: 'barco',
      maxPlaces: 4,
      techniques: ['spinning', 'jigging', 'inventada'],
      species: ['lubina', 'dragon'],
      bring: ['canas', 'licencia', 'ovni'],
    })
    expect(m.techniques).toEqual(['spinning', 'jigging'])
    expect(m.species).toEqual(['lubina'])
    expect(m.bring).toEqual(['canas', 'licencia'])

    // Y se leen igual al recuperarla.
    const again = await getMeetup(m.id)
    expect(again!.techniques).toEqual(['spinning', 'jigging'])
  })

  it('una quedada sin esos campos sigue siendo válida (listas vacías)', async () => {
    const m = await createMeetup({
      hostName: 'Ana',
      hostContact: 'ana@x.es',
      spotSlug: 'tarifa',
      dateISO: '2030-09-09',
      timeStart: '07:00',
      modality: 'tierra',
      maxPlaces: 2,
    })
    expect(m.techniques).toEqual([])
    expect(m.bring).toEqual([])
  })
})
