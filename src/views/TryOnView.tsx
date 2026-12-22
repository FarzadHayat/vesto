import { useEffect, useMemo, useRef } from 'react'
import { lookKey } from '../../shared/looks.ts'
import { isLegwear } from '../../shared/sizing.ts'
import type { Garment } from '../../shared/types.ts'
import { Hung } from '../components/Hung.tsx'
import { OutfitOnPeg } from '../components/OutfitOnPeg.tsx'
import { SlidingRow } from '../components/SlidingRow.tsx'
import { describeLook, frontThumb } from '../lib/labels.ts'
import { glide } from '../lib/motion.ts'
import { usePhotoHint } from '../setup/usePhotoHint.ts'
import { useVestoStore } from '../store.ts'
import { AddToTrip } from './AddToTrip.tsx'
import { Suggestions } from './Suggestions.tsx'
import { useLooks } from './useLooks.ts'

export function TryOnView() {
  return (
    <div className="dressing-room">
      <Mirror />
      <div className="rails-side">
        <Photos />
        <Suggestions />
        <Rails />
      </div>
      <DressBar />
    </div>
  )
}

function useCurrentLook() {
  const items = useVestoStore((s) => s.look)
  const looks = useLooks()
  const key = lookKey(items)
  const photo = looks.photos.get(key) ?? null
  const job = looks.jobs.get(key) ?? null
  return { items, photo, job, byId: looks.byId, name: photo?.name ?? job?.name ?? describeLook(items, looks.byId) }
}

function Mirror() {
  const { items, photo, job, byId, name } = useCurrentLook()
  const seeOnMe = useVestoStore((s) => s.seeOnMe)
  const cancelRender = useVestoStore((s) => s.cancelRender)
  const toggleTucked = useVestoStore((s) => s.toggleTucked)
  const deleteOutfit = useVestoStore((s) => s.deleteOutfit)
  const top = items.find((i) => i.slot === 'top')
  const making = job !== null && job.status !== 'failed'
  const hint = usePhotoHint()
  const owned = items.map((i) => i.garmentId).filter((id) => byId.get(id)?.owned)

  return (
    <section className="mirror-side" aria-label="Mirror">
      <div className="mirror">
        <div className="glass" aria-busy={making}>
          {photo ? (
            <img src={photo.renderUrl!} alt={`You wearing ${photo.name}`} />
          ) : items.length > 0 ? (
            <OutfitOnPeg items={items} byId={byId} />
          ) : (
            <p>Pick a suggestion, or choose your own pieces.</p>
          )}
          {making && (
            <div className="steam">
              <strong role="status">{job.status === 'waiting' ? 'Next in line' : 'Getting you dressed'}</strong>
              <span>{job.status === 'waiting' ? 'Another photo is being made first.' : `${job.elapsedSeconds} seconds. Usually about a minute.`}</span>
              <span>You can leave. It keeps going and will be waiting here.</span>
            </div>
          )}
        </div>
      </div>

      <div className="mirror-ledge">
        <h2>{name}</h2>
        {job?.status === 'failed' && <p role="alert">{job.message}</p>}
        {items.length > 0 && !photo && !job && <p>{hint}</p>}
        <div className="row">
          {!photo && !making && (
            <button type="button" className={`btn btn-primary ${job ? '' : 'ledge-main'}`} disabled={items.length === 0} onClick={() => void seeOnMe(items)}>
              {job ? 'Try again' : 'See it on me'}
            </button>
          )}
          {photo && !making && <button type="button" className="btn" onClick={() => void seeOnMe(items, { force: true })}>New photo</button>}
          {job && job.status !== 'rendering' && (
            <button type="button" className="btn" onClick={() => void cancelRender(job.id)}>{job.status === 'waiting' ? 'Cancel' : 'Dismiss'}</button>
          )}
          {top && <button type="button" className="btn" onClick={toggleTucked}>{top.tucked ? 'Untuck shirt' : 'Tuck shirt in'}</button>}
          {owned.length > 0 && !making && <AddToTrip garmentIds={owned} />}
          {photo && !making && <button type="button" className="btn btn-danger" onClick={() => void deleteOutfit(photo.id)}>Remove photo</button>}
        </div>
      </div>
    </section>
  )
}

/** Under 1180px the rails sit below the mirror, so the main action follows along at the bottom of the screen. */
function DressBar() {
  const { items, photo, job, name } = useCurrentLook()
  const seeOnMe = useVestoStore((s) => s.seeOnMe)
  if (items.length === 0 || photo || job) return null
  return (
    <div className="dress-bar">
      <span>{name}</span>
      <button type="button" className="btn btn-primary" onClick={() => void seeOnMe(items)}>See it on me</button>
    </div>
  )
}

function Photos() {
  const outfits = useVestoStore((s) => s.outfits)
  const jobs = useVestoStore((s) => s.renderJobs)
  const look = useVestoStore((s) => s.look)
  const wear = useVestoStore((s) => s.wear)
  const { byId } = useLooks()
  const current = lookKey(look)
  const redone = new Set(jobs.map((j) => lookKey(j.items)))
  const finished = outfits.filter((o) => !redone.has(lookKey(o.items)))
  if (jobs.length + finished.length === 0) return null

  return (
    <section className="bay" aria-labelledby="photos">
      <div className="shelf">
        <h2 id="photos" className="shelf-plate">Photos of you</h2>
      </div>
      <SlidingRow className="snapshots" label="photos">
        {jobs.map((j) => (
          <li key={j.id}>
            <button type="button" className="snapshot" aria-pressed={lookKey(j.items) === current} onClick={() => wear(j.items)}>
              <span className={`snapshot-image ${j.status === 'failed' ? '' : 'developing'}`}><OutfitOnPeg items={j.items} byId={byId} /></span>
              <strong>{j.status === 'failed' ? 'Did not work' : j.status === 'waiting' ? 'Next in line' : 'Being made'}</strong>
              <span>{j.name}</span>
            </button>
          </li>
        ))}
        {finished.map((o) => (
          <li key={o.id}>
            <button type="button" className="snapshot" aria-pressed={lookKey(o.items) === current} onClick={() => wear(o.items)}>
              <span className="snapshot-image">
                {o.renderUrl ? <img src={o.renderUrl} alt="" loading="lazy" /> : <OutfitOnPeg items={o.items} byId={byId} />}
              </span>
              <span>{o.name}</span>
            </button>
          </li>
        ))}
      </SlidingRow>
    </section>
  )
}

function Rails() {
  const all = useVestoStore((s) => s.garments)
  // Things from the fitting room hang in front
  const garments = useMemo(() => [...all.filter((g) => !g.owned), ...all.filter((g) => g.owned)], [all])
  const look = useVestoStore((s) => s.look)
  const setPiece = useVestoStore((s) => s.setPiece)
  const worn = (slot: string) => look.find((i) => i.slot === slot)?.garmentId ?? null

  const rails = useMemo(
    () => [
      {
        slot: 'top' as const,
        label: 'Top',
        plural: 'tops',
        items: [...garments.filter((g) => g.category === 'tops'), ...garments.filter((g) => g.category === 'activewear' && !isLegwear(g))],
      },
      { slot: 'bottom' as const, label: 'Bottom', plural: 'bottoms', items: garments.filter(isLegwear) },
      { slot: 'dress' as const, label: 'Dress', plural: 'dresses', items: garments.filter((g) => g.category === 'dresses') },
      { slot: 'layer' as const, label: 'Layer', plural: 'layers', items: garments.filter((g) => g.category === 'outerwear') },
    ].filter((rail) => rail.items.length > 0),
    [garments],
  )

  // Slide each rail so the piece being worn is in view
  const ref = useRef<HTMLDivElement>(null)
  const opened = useRef(false)
  useEffect(() => {
    ref.current?.querySelectorAll<HTMLElement>('.piece-small[aria-pressed="true"]').forEach((piece) => {
      const rail = piece.closest<HTMLElement>('.sliding-rail')
      if (!rail) return
      const offset = piece.getBoundingClientRect().left - rail.getBoundingClientRect().left
      if (offset < 0 || offset + piece.offsetWidth > rail.clientWidth) {
        rail.scrollBy({ left: offset - (rail.clientWidth - piece.offsetWidth) / 2, behavior: opened.current ? glide() : 'auto' })
      }
    })
    opened.current = true
  }, [look])

  if (rails.length === 0) return null
  return (
    <div className="own-pick" ref={ref}>
      <h2 className="on-lining">Or pick your own</h2>
      {rails.map(({ slot, label, plural, items }) => (
        <section key={slot} className="bay" aria-labelledby={`rail-${slot}`}>
          <div className="shelf">
            <h3 id={`rail-${slot}`} className="shelf-plate">{label}</h3>
            {worn(slot) && <button type="button" className="btn btn-small" onClick={() => setPiece(slot, null)}>Take off {label.toLowerCase()}</button>}
          </div>
          <SlidingRow className="sliding-rail" label={plural}>
            {items.map((g: Garment) => (
              <li key={g.id}>
                <button
                  type="button"
                  className="piece piece-small"
                  aria-pressed={worn(slot) === g.id}
                  title={g.name}
                  onClick={() => setPiece(slot, worn(slot) === g.id ? null : g.id)}
                >
                  <Hung src={frontThumb(g.photos)} alt="" kind={slot === 'bottom' ? 'clips' : 'hanger'} />
                  <span className="tag">
                    <span className="tag-name">{g.name}</span>
                    {!g.owned && <span className="tag-sub">Not bought</span>}
                  </span>
                </button>
              </li>
            ))}
          </SlidingRow>
        </section>
      ))}
    </div>
  )
}
