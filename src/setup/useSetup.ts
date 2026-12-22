import { create } from 'zustand'

export type SettingsSection = 'you' | 'ai' | 'occasions'

interface SetupState {
  settingsOpen: boolean
  /** The part of the settings to start at, or null for the top. */
  settingsSection: SettingsSection | null
  openSettings: (section?: SettingsSection) => void
  closeSettings: () => void
  addOpen: boolean
  openAdd: () => void
  closeAdd: () => void
}

export const useSetup = create<SetupState>((set) => ({
  settingsOpen: false,
  settingsSection: null,
  openSettings: (section) => set({ settingsOpen: true, settingsSection: section ?? null }),
  closeSettings: () => set({ settingsOpen: false }),
  addOpen: false,
  openAdd: () => set({ addOpen: true }),
  closeAdd: () => set({ addOpen: false }),
}))
