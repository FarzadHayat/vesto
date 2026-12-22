import { useVestoStore } from '../store.ts'
import { saveSettings } from './saveSettings.ts'

const STEP_KEY = 'vesto:setup-step'

export function recallStep(): string | null {
  try {
    return localStorage.getItem(STEP_KEY)
  } catch {
    return null
  }
}

/** Private windows may not keep it. The setup then starts from what is already there. */
export function rememberStep(step: string | null) {
  try {
    if (step) localStorage.setItem(STEP_KEY, step)
    else localStorage.removeItem(STEP_KEY)
  } catch {
    // Only costs the place after a reload
  }
}

/** Ends the first run: it was finished, skipped, or the first clothes are in. */
export async function finishSetup() {
  if (useVestoStore.getState().settings.setupDone) return
  if (await saveSettings({ setupDone: true })) rememberStep(null)
}
