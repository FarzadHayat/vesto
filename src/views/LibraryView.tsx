import { useMemo } from 'react'
import { Hung } from '../components/Hung.tsx'
import { hangKind, needsReview } from '../lib/hanging.ts'
import { CATEGORY_LABELS, COLOR_SWATCHES, CONDITION_LABELS, frontThumb, hexDistance } from '../lib/labels.ts'
import { useSetup } from '../setup/useSetup.ts'
import { useVestoStore } from '../store.ts'
import type { Category, Garment } from '../../shared/types.ts'

const ORDER: Category[] = [
  'tops',
  'dresses',
  'bottoms',
  'outerwear',
  'activewear',
  'swimwear',
  'underwear',
  'towels',
  'footwear',
  'accessories',
]

const IN_DRAWERS = new Set<Category>(['underwear', 'footwear', 'accessories'])

function Piece({ g }: { g: Garment }) {
  const selectGarment = useVestoStore((s) => s.selectGarment)
  const details = [g.brand, g.size && `Size ${g.size}`, g.dimensionsCm].filter(Boolean).join(', ') || g.colorName
  return (
    <li>
      <button type="button" className="piece" onClick={() => selectGarment(g.id)}>
        <Hung src={frontThumb(g.photos)} alt="" kind={hangKind(g)} />
        <span className="tag">
          <span className="tag-name">{g.name}</span>
          <span className="tag-sub">{details}</span>
          {(g.quantity > 1 || needsReview(g)) && (
            <span className="tag-marks">
              {g.quantity > 1 && <span className="mark">×{g.quantity}</span>}
              {needsReview(g) && <span className="mark mark-worn">{CONDITION_LABELS[g.condition]}</span>}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}

export function LibraryView() {
  const all = useVestoStore((s) => s.garments)
  const garments = useMemo(() => all.filter((g) => g.owned), [all])
  const search = useVestoStore((s) => s.search)
  const setSearch = useVestoStore((s) => s.setSearch)
  const categoryFilter = useVestoStore((s) => s.categoryFilter)
  const colorFilter = useVestoStore((s) => s.colorFilter)
  const setCategoryFilter = useVestoStore((s) => s.setCategoryFilter)
  const setColorFilter = useVestoStore((s) => s.setColorFilter)
  const openAdd = useSetup((s) => s.openAdd)

  const counts = useMemo(() => {
    const map = new Map<Category, number>()
    for (const g of garments) map.set(g.category, (map.get(g.category) ?? 0) + 1)
    return map
  }, [garments])

  const bays = useMemo(() => {
    const q = search.trim().toLowerCase()
    const matches = garments.filter((g) => {
      if (categoryFilter !== 'all' && g.category !== categoryFilter) return false
      if (colorFilter && hexDistance(g.colorHex, colorFilter) > 95) return false
      if (!q) return true
      return [g.name, g.brand, g.colorName, g.subcategory, g.fabric, g.size, g.notes].join(' ').toLowerCase().includes(q)
    })
    return ORDER.map((category) => ({
      category,
      items: matches
        .filter((g) => g.category === category)
        .sort((a, b) => hangKind(a).localeCompare(hangKind(b)) || a.subcategory.localeCompare(b.subcategory)),
    })).filter((bay) => bay.items.length > 0)
  }, [garments, search, categoryFilter, colorFilter])

  return (
    <>
      <div className="filters">
        <div className="plates" role="group" aria-label="Filter by type">
          <button type="button" className="plate" aria-pressed={categoryFilter === 'all'} onClick={() => setCategoryFilter('all')}>
            All {garments.length}
          </button>
          {ORDER.filter((c) => counts.has(c)).map((c) => (
            <button key={c} type="button" className="plate" aria-pressed={categoryFilter === c} onClick={() => setCategoryFilter(c)}>
              {CATEGORY_LABELS[c]} {counts.get(c)}
            </button>
          ))}
        </div>
        <div className="buttons-row" role="group" aria-label="Filter by color">
          {COLOR_SWATCHES.map((sw) => (
            <button
              key={sw.hex}
              type="button"
              className="shirt-button"
              title={sw.label}
              aria-label={sw.label}
              aria-pressed={colorFilter === sw.hex}
              onClick={() => setColorFilter(colorFilter === sw.hex ? null : sw.hex)}
            >
              <span style={{ backgroundColor: sw.hex }} />
            </button>
          ))}
        </div>
      </div>

      {bays.length === 0 ? (
        <div className="note">
          <p>Nothing on the rail matches.</p>
          <div className="row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setCategoryFilter('all')
                setColorFilter(null)
                setSearch('')
              }}
            >
              Clear filters
            </button>
            <button type="button" className="btn" onClick={() => openAdd()}>Add item</button>
          </div>
        </div>
      ) : (
        bays.map(({ category, items }) => (
          <section key={category} className="bay" aria-labelledby={`bay-${category}`}>
            <div className="shelf">
              <h2 id={`bay-${category}`} className="shelf-plate">{CATEGORY_LABELS[category]}</h2>
            </div>
            {IN_DRAWERS.has(category) ? (
              <div className="open-drawer">
                <ul className="compartments">{items.map((g) => <Piece key={g.id} g={g} />)}</ul>
                <span className="cup-pull" aria-hidden="true" />
              </div>
            ) : (
              <ul className={`rail rail-${category}`}>{items.map((g) => <Piece key={g.id} g={g} />)}</ul>
            )}
          </section>
        ))
      )}
    </>
  )
}
