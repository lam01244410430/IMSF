/**
 * Session store — Zustand client state (§8.7).
 * user + households[] + currentHouseholdId + isLoggedIn. Token nằm trong
 * Taro storage (services/auth.ts), KHÔNG nằm trong store này ngoài bản copy
 * in-memory là isLoggedIn.
 */
import { create } from 'zustand'
import {
  clearStoredHouseholdId,
  getStoredHouseholdId,
  isLoggedIn as hasStoredAccessToken,
  setStoredHouseholdId,
} from '../services/auth'
import type { AuthUser, HouseholdSummary } from '../services/auth'

interface SessionState {
  user: AuthUser | null
  households: HouseholdSummary[]
  currentHouseholdId: string | null
  isLoggedIn: boolean
  setSession: (user: AuthUser, households: HouseholdSummary[]) => void
  setCurrentHousehold: (id: string) => void
  addHousehold: (household: HouseholdSummary) => void
  removeHousehold: (id: string, fallbackHouseholds?: HouseholdSummary[]) => void
  clearSession: () => void
}

export const useSessionStore = create<SessionState>()((set) => ({
  user: null,
  households: [],
  // last-used household từ storage (nếu có) — khởi tạo khi app load.
  currentHouseholdId: getStoredHouseholdId(),
  isLoggedIn: hasStoredAccessToken(),
  setSession: (user, households) => {
    // Ưu tiên last-used từ storage chỉ khi nó thuộc user hiện tại; nếu không
    // thì household đầu tiên (§8.4). Không validate sẽ rò rỉ household giữa các tài khoản.
    const stored = getStoredHouseholdId()
    const storedIsMember = stored !== null && households.some((household) => household.id === stored)
    const current = storedIsMember ? stored : households[0]?.id ?? null
    if (stored && !storedIsMember) clearStoredHouseholdId()
    if (current) setStoredHouseholdId(current)
    set({ user, households, isLoggedIn: true, currentHouseholdId: current })
  },
  setCurrentHousehold: (id) => {
    setStoredHouseholdId(id)
    set({ currentHouseholdId: id })
  },
  addHousehold: (household) => {
    setStoredHouseholdId(household.id)
    set((state) => ({
      households: state.households.some((item) => item.id === household.id)
        ? state.households
        : [...state.households, household],
      currentHouseholdId: household.id,
    }))
  },
  removeHousehold: (id, fallbackHouseholds = []) => {
    set((state) => {
      const known = [...state.households, ...fallbackHouseholds]
      const households = known.filter((household, index) =>
        household.id !== id && known.findIndex((item) => item.id === household.id) === index)
      const currentHouseholdId = state.currentHouseholdId === id
        ? households[0]?.id ?? null
        : state.currentHouseholdId
      if (currentHouseholdId) setStoredHouseholdId(currentHouseholdId)
      else clearStoredHouseholdId()
      return { households, currentHouseholdId }
    })
  },
  clearSession: () => set({ user: null, households: [], isLoggedIn: false, currentHouseholdId: null }),
}))
