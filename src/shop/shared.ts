import { firstLink } from '../../shared/links.ts'
import { useVestoStore } from '../store.ts'
import { useShop } from './useShop.ts'

/** Where public/sw.js leaves what another app shared with Vesto. The names must match the ones there. */
const SHELF = 'vesto-shared'

/** Picks up a link or picture that was just shared from another app on the phone. */
export async function takeShared() {
  if (!new URLSearchParams(location.search).has('shared')) return
  history.replaceState(null, '', '/')
  useVestoStore.getState().setTab('shop')
  try {
    const shelf = await caches.open(SHELF)
    const [picture, words] = await Promise.all([shelf.match('/shared/picture'), shelf.match('/shared/words')])
    await caches.delete(SHELF)
    if (picture) {
      const blob = await picture.blob()
      return useShop.getState().takePhoto(new File([blob], 'shared', { type: blob.type }))
    }
    const link = firstLink((await words?.text()) ?? '')
    if (link) return await useShop.getState().lookUp(link)
  } catch {
    // Falls through to the same message
  }
  useVestoStore.getState().notify('Nothing to try on was shared. Share a link or a picture.')
}
