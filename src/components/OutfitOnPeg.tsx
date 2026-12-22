import type { Garment, OutfitItemRef } from '../../shared/types.ts'
import { frontThumb } from '../lib/labels.ts'
import { Hung } from './Hung.tsx'

interface Props {
  items: OutfitItemRef[]
  byId: Map<string, Garment>
}

/** A full look on one hook: the top on a hanger with the bottoms showing below its hem, or a dress alone. */
export function OutfitOnPeg({ items, byId }: Props) {
  const piece = (slot: OutfitItemRef['slot']) => byId.get(items.find((i) => i.slot === slot)?.garmentId ?? '')
  const top = piece('dress') ?? piece('top') ?? piece('layer')
  const bottom = piece('bottom')
  return (
    <span className="peg-outfit">
      {bottom && <Hung className="peg-bottom" src={frontThumb(bottom.photos)} alt={bottom.name} kind={top ? 'flat' : 'clips'} />}
      {top && <Hung className="peg-top" src={frontThumb(top.photos)} alt={top.name} kind="hanger" />}
    </span>
  )
}
