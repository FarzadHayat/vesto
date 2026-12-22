import { useMemo, useState } from 'react'
import { pendingDecisions } from '../../shared/audit.ts'
import { Hung } from '../components/Hung.tsx'
import { Switch } from '../components/Switch.tsx'
import { hangKind } from '../lib/hanging.ts'
import { CONDITION_LABELS, frontThumb, TRIAGE_LABELS } from '../lib/labels.ts'
import { useVestoStore } from '../store.ts'
import type { Garment, TriageStatus } from '../../shared/types.ts'

type Pile = 'undecided' | 'wear' | 'dups' | 'orphans' | 'sizes' | 'cleared'

const DONE: Partial<Record<TriageStatus, string>> = { keep: 'Keeping', donate: 'To donate:', toss: 'To toss:' }

/** The decided piece is about to leave the list, so hand keyboard focus to the next one. */
function focusNextPiece() {
  const li = document.activeElement?.closest('li')
  const next = li?.nextElementSibling ?? li?.previousElementSibling
  const target = next?.querySelector<HTMLElement>('.switch button') ?? document.querySelector<HTMLElement>('.plate[aria-pressed="true"]')
  target?.focus({ preventScroll: true })
}

const CHOICES = (['keep', 'donate', 'toss'] as TriageStatus[]).map((value) => ({ value, label: TRIAGE_LABELS[value] }))

const describe = (g: Garment) => [g.brand, g.size && `Size ${g.size}`, CONDITION_LABELS[g.condition]].filter(Boolean).join(', ')

function AuditPiece({ g, reason, best = false, leaves = false }: { g: Garment; reason: string; best?: boolean; leaves?: boolean }) {
  const setTriage = useVestoStore((s) => s.setTriage)
  const selectGarment = useVestoStore((s) => s.selectGarment)
  const notify = useVestoStore((s) => s.notify)
  const undecided = g.triageStatus === 'undecided'

  const decide = (choice: TriageStatus) => {
    const next = g.triageStatus === choice ? 'undecided' : choice
    if (leaves) {
      focusNextPiece()
      notify(`${DONE[next]} ${g.name}`)
    }
    void setTriage(g.id, next)
  }
  return (
    <li>
      <button type="button" className="piece" onClick={() => selectGarment(g.id)}>
        <Hung src={frontThumb(g.photos)} alt="" kind={hangKind(g) === 'flat' ? 'clips' : hangKind(g)} />
        <span className="tag">
          <span className="tag-name">{g.name}</span>
          <span className="tag-sub">{reason}</span>
          {(best || (undecided && !leaves)) && (
            <span className="tag-marks">
              {best && <span className="mark">Best of these</span>}
              {undecided && !leaves && <span className="mark mark-worn">Not decided</span>}
            </span>
          )}
        </span>
      </button>
      <Switch
        label={`What to do with ${g.name}`}
        options={CHOICES}
        value={g.triageStatus}
        onChange={decide}
      />
    </li>
  )
}

function Carton({ name, items, onOpen }: { name: string; items: Garment[]; onOpen: () => void }) {
  const pieces = items.reduce((sum, g) => sum + g.quantity, 0)
  return (
    <button type="button" className="carton" onClick={onOpen}>
      <span className="carton-contents" aria-hidden="true">
        {items.slice(-4).map((g) => <img key={g.id} src={frontThumb(g.photos)} alt="" />)}
      </span>
      <span className="carton-front">
        <strong>{name}</strong>
        <span>{pieces === 0 ? 'Empty' : `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}`}</span>
      </span>
    </button>
  )
}

export function TrimView() {
  const audit = useVestoStore((s) => s.audit)
  const garments = useVestoStore((s) => s.garments)
  const [pile, setPile] = useState<Pile>('undecided')

  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments])
  const pending = useMemo(() => (audit ? pendingDecisions(garments, audit) : []), [garments, audit])
  if (!audit) return null

  const donate = garments.filter((g) => g.triageStatus === 'donate')
  const toss = garments.filter((g) => g.triageStatus === 'toss')
  const cleared = [...donate, ...toss]

  const piles: Array<{ id: Pile; label: string; count: number; empty: string }> = [
    { id: 'undecided', label: 'To decide', count: pending.length, empty: 'All decided. Every piece is a keep, donate or toss.' },
    { id: 'wear', label: 'Looking worn', count: audit.wearCandidates.length, empty: 'Nothing looks worn.' },
    { id: 'dups', label: 'Duplicates', count: audit.duplicateGroups.length, empty: 'No duplicates.' },
    { id: 'orphans', label: 'Hard to pair', count: audit.orphans.length, empty: 'Every top and bottom pairs with several pieces.' },
    { id: 'sizes', label: 'Wrong size', count: audit.sizeOutliers.length, empty: 'Every tagged size suits your measurements.' },
    { id: 'cleared', label: 'In the boxes', count: cleared.length, empty: 'Both boxes are empty. Mark a piece Donate or Toss to put it in one.' },
  ]
  const current = piles.find((p) => p.id === pile) ?? piles[0]
  const findings = pile === 'wear' ? audit.wearCandidates : pile === 'orphans' ? audit.orphans : pile === 'sizes' ? audit.sizeOutliers : []
  const single = pile === 'cleared' ? cleared.map((g) => ({ garmentId: g.id, reason: `Going to ${TRIAGE_LABELS[g.triageStatus].toLowerCase()}` })) : findings

  return (
    <>
      <div className="clear-out">
        <Carton name="Donate" items={donate} onOpen={() => setPile('cleared')} />
        <Carton name="Toss" items={toss} onOpen={() => setPile('cleared')} />
        <p className="note">
          You own {audit.totalPieces} pieces. {audit.markedClearPieces === 0
            ? 'Nothing is in the boxes yet.'
            : `The boxes hold ${audit.markedClearPieces}, which makes the wardrobe ${audit.reductionPercent}% lighter.`}
        </p>
      </div>

      <div className="filters">
        <div className="plates" role="group" aria-label="What to check">
          {piles.map((p) => (
            <button key={p.id} type="button" className="plate" aria-pressed={pile === p.id} onClick={() => setPile(p.id)}>
              {p.label} {p.count}
            </button>
          ))}
        </div>
      </div>

      {current.count === 0 && <p className="note">{current.empty}</p>}

      {pile === 'undecided' &&
        [
          { title: 'Worth a look', items: pending.filter((p) => p.reasons.length > 0) },
          { title: 'Nothing wrong, just not decided', items: pending.filter((p) => p.reasons.length === 0) },
        ]
          .filter((group) => group.items.length > 0)
          .map(({ title, items }) => (
            <section key={title} className="bay" aria-label={title}>
              <div className="shelf">
                <h2 className="shelf-plate">{title}</h2>
              </div>
              <ul className="rail rail-mixed">
                {items.map(({ garmentId, reasons }) => {
                  const g = byId.get(garmentId)
                  return g ? <AuditPiece key={g.id} g={g} reason={reasons.join(' ') || describe(g)} leaves /> : null
                })}
              </ul>
            </section>
          ))}

      {pile === 'dups'
        ? audit.duplicateGroups.map((grp) => (
            <section key={grp.id} className="bay" aria-label={grp.label}>
              <div className="shelf">
                <h2 className="shelf-plate">{grp.label}</h2>
                <p>{grp.reason}</p>
              </div>
              <ul className="rail rail-mixed">
                {grp.garmentIds.map((id) => {
                  const g = byId.get(id)
                  if (!g) return null
                  return <AuditPiece key={id} g={g} reason={describe(g)} best={id === grp.keepSuggestionId} />
                })}
              </ul>
            </section>
          ))
        : pile !== 'undecided' && current.count > 0 && (
            <section className="bay" aria-label={current.label}>
              <div className="shelf" />
              <ul className="rail rail-mixed">
                {single.map((f) => {
                  const g = byId.get(f.garmentId)
                  return g ? <AuditPiece key={g.id} g={g} reason={f.reason} /> : null
                })}
              </ul>
            </section>
          )}
    </>
  )
}
