import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import {
  api,
  clearTokens,
  getAccessToken,
  getCsrfToken,
  onSessionExpired,
  refreshSession,
  setAccessToken,
  setCsrfToken,
} from './api'
import { clearDrafts } from './draft'
import { useQueryClient } from '@tanstack/react-query'
import { getGoogleIdentityToken } from './googleAuth'

export type UserProfile = {
  display_name: string | null
  timezone: string
  age_confirmed: boolean
  dob_year: number | null
}

export type UserPreferences = {
  notification_email: boolean
  theme: string
  memory_enabled: boolean
  mic_consent: boolean
  camera_consent: boolean
}

export type UserRead = {
  id: string
  email: string
  is_active: boolean
  is_verified: boolean
  mfa_enabled: boolean
  created_at: string
  profile: UserProfile
  preferences: UserPreferences
}

type AuthState = {
  user: UserRead | null
  loading: boolean
  login: (email: string, password: string, mfaCode?: string) => Promise<void>
  loginWithGoogle: () => Promise<void>
  register: (email: string, password: string, displayName?: string, dobYear?: number) => Promise<void>
  logout: () => Promise<void>
  logoutAll: () => Promise<void>
  changePassword: (current: string, next: string) => Promise<void>
  refreshMe: () => Promise<void>
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserRead | null>(null)
  const [loading, setLoading] = useState(true)
  const queryClient = useQueryClient()
  const userId = user?.id

  // Cached journals and chats belong to one person; drop them when they leave.
  useEffect(() => {
    if (userId) return () => queryClient.clear()
  }, [userId, queryClient])

  const refreshMe = useCallback(async () => {
    if (!getAccessToken()) {
      setUser(null)
      return
    }
    try {
      const r = await api.get<UserRead>('/users/me')
      setUser(r.data)
    } catch {
      setUser(null)
    }
  }, [])

  useEffect(() => {
    ;(async () => {
      if (!getAccessToken() && getCsrfToken()) await refreshSession()
      await refreshMe()
      setLoading(false)
    })()
  }, [refreshMe])

  // Without this, an expired session left the app on screen with every request
  // failing until the person reloaded.
  useEffect(() => {
    onSessionExpired(() => setUser(null))
    return () => onSessionExpired(() => {})
  }, [])

  const login = useCallback(
    async (email: string, password: string, mfaCode?: string) => {
      const r = await api.post('/auth/browser/login', { email, password, mfa_code: mfaCode || undefined })
      setAccessToken(r.data.access_token)
      setCsrfToken(r.data.csrf_token)
      await refreshMe()
    },
    [refreshMe],
  )

  const register = useCallback(
    async (email: string, password: string, displayName?: string, dobYear?: number) => {
      await api.post('/auth/register', {
        email,
        password,
        display_name: displayName,
        age_confirmed: true,
        dob_year: dobYear,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      })
      await login(email, password)
    },
    [login],
  )

  const loginWithGoogle = useCallback(async () => {
    const idToken = await getGoogleIdentityToken()
    const r = await api.post('/auth/browser/google', { id_token: idToken })
    setAccessToken(r.data.access_token)
    setCsrfToken(r.data.csrf_token)
    await refreshMe()
  }, [refreshMe])

  useEffect(() => {
    const theme = user?.preferences?.theme || 'system'
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = theme === 'dark' || (theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
    }
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [user?.preferences?.theme])

  const logout = useCallback(async () => {
    try {
      await api.post('/auth/browser/logout')
    } catch {
      // Already signed out, account deleted, or offline: still sign out here.
    }
    clearTokens()
    clearDrafts()
    setUser(null)
  }, [])

  const logoutAll = useCallback(async () => {
    try {
      await api.post('/auth/logout-all')
      await api.post('/auth/browser/logout')
    } catch {
      // Even if the call fails (already invalidated, etc.), still clear locally.
    }
    clearTokens()
    clearDrafts()
    setUser(null)
  }, [])

  const changePassword = useCallback(
    async (current: string, next: string) => {
      const r = await api.post('/auth/browser/change-password', {
        current_password: current,
        new_password: next,
      })
      setAccessToken(r.data.access_token)
      setCsrfToken(r.data.csrf_token)
      await refreshMe()
    },
    [refreshMe],
  )

  const value = useMemo(
    () => ({
      user,
      loading,
      login,
      loginWithGoogle,
      register,
      logout,
      logoutAll,
      changePassword,
      refreshMe,
    }),
    [
      user,
      loading,
      login,
      loginWithGoogle,
      register,
      logout,
      logoutAll,
      changePassword,
      refreshMe,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within AuthProvider')
  return ctx
}
