import { useState } from 'react'
import { Sheet } from '../components/Sheet.tsx'
import { Switch } from '../components/Switch.tsx'
import { AddByHand } from './AddByHand.tsx'
import { AddFromPhotos } from './AddFromPhotos.tsx'
import { useSetup } from './useSetup.ts'

type Way = 'photos' | 'hand'

export function AddClothesSheet() {
  const open = useSetup((s) => s.addOpen)
  const close = useSetup((s) => s.closeAdd)
  if (!open) return null
  return (
    <Sheet label="Add clothes" variant="center" onClose={close}>
      <AddClothes onClose={close} />
    </Sheet>
  )
}

function AddClothes({ onClose }: { onClose: () => void }) {
  const [way, setWay] = useState<Way>('photos')
  return (
    <>
      <div className="sheet-head">
        <h2>Add clothes</h2>
        <button type="button" className="btn" onClick={onClose}>Close</button>
      </div>
      <div className="add-ways">
        <Switch
          label="How to add clothes"
          options={[{ value: 'photos', label: 'From photos' }, { value: 'hand', label: 'By hand' }]}
          value={way}
          onChange={setWay}
        />
      </div>
      {/* Both stay, so switching does not lose what was typed */}
      <div hidden={way !== 'photos'}><AddFromPhotos /></div>
      <div hidden={way !== 'hand'}><AddByHand /></div>
    </>
  )
}
