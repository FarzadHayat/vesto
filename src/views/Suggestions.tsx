import { useMemo } from 'react'
import { lookKey, looksWith } from '../../shared/looks.ts'
import { recommendOutfits } from '../../shared/stylist.ts'
import { WEATHERS } from '../../shared/types.ts'
import type { Garment } from '../../shared/types.ts'
import { OutfitOnPeg } from '../components/OutfitOnPeg.tsx'
import { SlidingRow } from '../components/SlidingRow.tsx'
import { Switch } from '../components/Switch.tsx'
import { describeLook, WEATHER_LABELS } from '../lib/labels.ts'
import { glide } from '../lib/motion.ts'
import { byDate } from '../lib/trips.ts'
import { useVestoStore } from '../store.ts'
import { useLooks } from './useLooks.ts'

const WEATHER_OPTIONS = WEATHERS.map((value) => ({ value, label: WEATHER_LABELS[value] }))

/** Looks to wear, all with the anchor in them when there is one. */
export function Suggestions({ anchor }: { anchor?: Garment }) {
  const garments = useVestoStore((s) => s.garments)
  const trips = useVestoStore((s) => s.collections)
  const occasions = useVestoStore((s) => s.settings.occasions)
  const occasion = useVestoStore((s) => s.recOccasion)
  const weather = useVestoStore((s) => s.recWeather)
  const trip = useVestoStore((s) => s.collections.find((t) => t.id === s.recTripId) ?? null)
  const setOccasion = useVestoStore((s) => s.setRecOccasion)
  const setWeather = useVestoStore((s) => s.setRecWeather)
  const setTripId = useVestoStore((s) => s.setRecTripId)
  const setMeasurementsOpen = useVestoStore((s) => s.setMeasurementsOpen)
  const setTab = useVestoStore((s) => s.setTab)
  const wear = useVestoStore((s) => s.wear)
  const seeOnMe = useVestoStore((s) => s.seeOnMe)
  const requestRender = useVestoStore((s) => s.requestRender)
  const { byId, photos, jobs } = useLooks()

  const ideas = useMemo(() => {
    const bag = trip && new Set(trip.items.map((i) => i.garmentId))
    const query = { occasion, weather, limit: 6 }
    const looks = anchor ? looksWith(anchor, garments, query, bag, occasions) : recommendOutfits(garments, query, bag, occasions)
    return looks.map((rec) => ({
      ...rec,
      key: lookKey(rec.items),
      name: describeLook(rec.items, byId),
    }))
  }, [anchor, garments, occasions, occasion, weather, trip, byId])
  const missing = ideas.filter((i) => !photos.has(i.key) && !jobs.has(i.key))

  const seeAll = async () => {
    for (const idea of missing) {
      if (!(await requestRender(idea.items, { name: idea.name, occasion, weather }))) return
    }
  }

  return (
    <section className="bay" aria-labelledby="ideas">
      <div className="shelf">
        <h2 id="ideas" className="shelf-plate">{anchor ? 'With your clothes, for' : 'Dress me for'}</h2>
        {missing.length > 1 && <button type="button" className="btn btn-small" onClick={() => void seeAll()}>See all {missing.length} on me</button>}
      </div>
      <div className="filters">
        <div className="plates" role="group" aria-label="Occasion">
          {occasions.map(({ id, label }) => (
            <button key={id} type="button" className="plate" aria-pressed={occasion === id} onClick={() => setOccasion(id)}>{label}</button>
          ))}
        </div>
        <div className="row">
          <Switch label="Weather" options={WEATHER_OPTIONS} value={weather} onChange={setWeather} />
          {trips.length > 0 && (
            <select className="select source-select" aria-label="Choose from" value={trip?.id ?? ''} onChange={(e) => setTripId(e.target.value || null)}>
              <option value="">All clothes</option>
              {byDate(trips).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          )}
          <button type="button" className="btn" onClick={() => setMeasurementsOpen(true)}>My measurements</button>
        </div>
      </div>
      {ideas.length === 0 ? (
        <p className="note">{trip ? `Nothing on ${trip.name} pairs up for this. Try all clothes, or bring more.` : 'Nothing pairs up for this. Try another occasion or weather.'}</p>
      ) : (
        <SlidingRow className="ideas" label="suggestions">
          {ideas.map((idea) => {
            const photo = photos.get(idea.key)
            const job = jobs.get(idea.key)
            const making = job && job.status !== 'failed'
            const layer = byId.get(idea.items.find((i) => i.slot === 'layer')?.garmentId ?? '')
            return (
              <li key={idea.key}>
                <article className="photo-print">
                  <div className={`photo-image ${making ? 'developing' : ''}`}>
                    {photo ? <img src={photo.renderUrl!} alt={`You wearing ${idea.name}`} loading="lazy" /> : <OutfitOnPeg items={idea.items} byId={byId} />}
                  </div>
                  <h3>{idea.name}</h3>
                  {layer && <p>With the {layer.name}.</p>}
                  <div className="row">
                    {photo || making ? (
                      <button
                        type="button"
                        className="btn"
                        aria-label={`${photo ? 'Show in mirror' : 'Being made'}: ${idea.name}`}
                        onClick={() => {
                          wear(idea.items)
                          setTab('tryon')
                          window.scrollTo({ top: 0, behavior: glide() })
                        }}
                      >
                        {photo ? 'Show in mirror' : 'Being made'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        aria-label={`See it on me: ${idea.name}`}
                        onClick={() => void seeOnMe(idea.items, { name: idea.name, occasion, weather })}
                      >
                        See it on me
                      </button>
                    )}
                  </div>
                </article>
              </li>
            )
          })}
        </SlidingRow>
      )}
    </section>
  )
}
