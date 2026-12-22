import { useEffect, useMemo } from 'react'
import type { ReactNode } from 'react'
import { pendingDecisions } from '../shared/audit.ts'
import { GarmentDrawer } from './components/GarmentDrawer.tsx'
import { MeasurementsCard } from './components/MeasurementsCard.tsx'
import { Toast } from './components/Toast.tsx'
import { Wordmark } from './components/Wordmark.tsx'
import { AddClothesSheet } from './setup/AddClothesSheet.tsx'
import { SettingsSheet } from './setup/SettingsSheet.tsx'
import { SetupFlow } from './setup/SetupFlow.tsx'
import { useSetup } from './setup/useSetup.ts'
import { takeShared } from './shop/shared.ts'
import { ShopView } from './shop/ShopView.tsx'
import { useVestoStore } from './store.ts'
import type { NavTab } from './store.ts'
import { LibraryView } from './views/LibraryView.tsx'
import { TrimView } from './views/TrimView.tsx'
import { TripsView } from './views/TripsView.tsx'
import { TryOnView } from './views/TryOnView.tsx'

const icon = (paths: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
)

const NAV: Array<{ id: NavTab; label: string; title: string; icon: ReactNode }> = [
  {
    id: 'tryon',
    label: 'Try on',
    title: 'Mirror',
    icon: icon(<><rect x="7" y="3" width="10" height="15" rx="5" /><path d="M5 21l2-6M19 21l-2-6M10 9l3-3" /></>),
  },
  {
    id: 'shop',
    label: 'Shop',
    title: 'Fitting room',
    icon: icon(<><path d="M5 8.500h14l1 11.500H4zM8.500 11V7a3.500 3.500 0 0 1 7 0v4" /></>),
  },
  {
    id: 'library',
    label: 'Library',
    title: 'Wardrobe',
    icon: icon(<path d="M12 9V7.6c0-.8 1.6-1.2 1.6-2.7a1.7 1.7 0 0 0-3.4 0M12 9l8.6 6.2c1 .8.5 2.3-.8 2.3H4.2c-1.3 0-1.8-1.5-.8-2.300z" />),
  },
  {
    id: 'trips',
    label: 'Trips',
    title: 'Suitcase',
    icon: icon(<><rect x="3" y="7.5" width="18" height="12.5" rx="2" /><path d="M9 7.500V5.500A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.500v2M7.5 7.500V20M16.5 7.500V20" /></>),
  },
  {
    id: 'trim',
    label: 'Trim',
    title: 'Clear-out',
    icon: icon(<><path d="M4 9.500h16V20H4zM4 9.500L6.5 5h11L20 9.500M12 5v4.5" /></>),
  },
]

const GEAR = icon(<><circle cx="12" cy="12" r="3.2" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2" /><circle cx="12" cy="12" r="6.4" /></>)

export function App() {
  const loaded = useVestoStore((s) => s.loaded)
  const error = useVestoStore((s) => s.error)
  const tab = useVestoStore((s) => s.tab)
  const setTab = useVestoStore((s) => s.setTab)
  const search = useVestoStore((s) => s.search)
  const setSearch = useVestoStore((s) => s.setSearch)
  const openAdd = useSetup((s) => s.openAdd)
  const openSettings = useSetup((s) => s.openSettings)
  const setupDone = useVestoStore((s) => s.settings.setupDone)
  const garments = useVestoStore((s) => s.garments)
  const audit = useVestoStore((s) => s.audit)
  const toDecide = useMemo(() => (audit ? pendingDecisions(garments, audit).length : 0), [garments, audit])
  const making = useVestoStore((s) => s.renderJobs.filter((j) => j.status !== 'failed').length)
  const loadCatalog = useVestoStore((s) => s.loadCatalog)

  useEffect(() => {
    void loadCatalog()
    void takeShared()
  }, [loadCatalog])

  useEffect(() => {
    window.scrollTo(0, 0)
  }, [tab])

  const current = NAV.find((n) => n.id === tab) ?? NAV[0]
  const empty = loaded && garments.length === 0
  const settingUp = empty && !setupDone
  // Trips and the fitting room have something to do without clothes, and a find can be tried on by itself
  const bare = tab === 'tryon' ? empty : (tab === 'library' || tab === 'trim') && !garments.some((g) => g.owned)
  const pieces = audit?.totalPieces ?? garments.length

  return (
    <div className="shell">
      <nav className="chest" aria-label="Main">
        <div className="neck-label">
          <Wordmark />
          <span className="neck-label-size">{loaded ? `${pieces} ${pieces === 1 ? 'piece' : 'pieces'}` : 'Wardrobe'}</span>
        </div>
        {NAV.map((n) => (
          <button
            key={n.id}
            type="button"
            className="drawer-front"
            disabled={settingUp}
            aria-current={tab === n.id && !settingUp ? 'page' : undefined}
            onClick={() => setTab(n.id)}
          >
            <span className="card-holder">
              {n.icon}
              <span>{n.label}</span>
            </span>
            {n.id === 'tryon' && making > 0 && (
              <span className="count-sticker">
                {making}
                <span className="sr-only"> being made</span>
              </span>
            )}
            {n.id === 'trim' && toDecide > 0 && (
              <span className="count-sticker">
                {toDecide}
                <span className="sr-only"> to decide</span>
              </span>
            )}
            <span className="knob" aria-hidden="true" />
          </button>
        ))}
        <span className="chest-base" aria-hidden="true" />
      </nav>

      <div className="cabinet">
        <header className="cornice">
          <h1 className="nameplate">{settingUp ? 'Welcome' : current.title}</h1>
          {tab === 'library' && !bare && (
            <input
              type="search"
              className="search-input"
              placeholder="Search clothes"
              aria-label="Search wardrobe"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          )}
          {!settingUp && tab !== 'shop' && <button type="button" className="btn btn-primary" onClick={() => openAdd()}>Add item</button>}
          <button type="button" className="gear" aria-label="Settings" title="Settings" onClick={() => openSettings()}>{GEAR}</button>
        </header>

        <main className="lining" tabIndex={-1}>
          {error ? (
            <div className="note" role="alert">
              <p>{error}</p>
              <button type="button" className="btn" onClick={() => void loadCatalog()}>Try again</button>
            </div>
          ) : !loaded ? (
            <p className="on-lining" role="status">Opening the wardrobe…</p>
          ) : settingUp ? (
            <SetupFlow />
          ) : bare ? (
            <div className="note">
              <h2>The wardrobe is empty</h2>
              <p>Take a photo of a few pieces you wear a lot. Two tops and one bottom are enough for a first outfit.</p>
              <button type="button" className="btn btn-primary" onClick={() => openAdd()}>Add clothes</button>
            </div>
          ) : (
            <>
              {tab === 'library' && <LibraryView />}
              {tab === 'tryon' && <TryOnView />}
              {tab === 'shop' && <ShopView />}
              {tab === 'trips' && <TripsView />}
              {tab === 'trim' && <TrimView />}
            </>
          )}
        </main>
      </div>

      <GarmentDrawer />
      <AddClothesSheet />
      <SettingsSheet />
      <MeasurementsCard />
      <Toast />
    </div>
  )
}
