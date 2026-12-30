import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api, clearApiCache } from './api'
import type { Catalog, RuntimeConfig, ScenarioMeta } from './types'

/** The operator session as reported by `/api/auth/session`. */
export interface AuthSession {
  configured: boolean
  authenticated: boolean
  email: string | null
  publicDemo?: boolean
}

interface AppState {
  config: RuntimeConfig | null
  catalog: Catalog | null
  scenarios: ScenarioMeta[]
  loading: boolean
  error: string | null
  refresh: () => void
  /** Shared auth state so every sign-in/sign-out surface stays in sync. */
  session: AuthSession | null
  signIn: (email: string, password: string) => Promise<void>
  signOut: () => Promise<void>
  refreshAuth: () => void
}

const AppContext = createContext<AppState>({
  config: null,
  catalog: null,
  scenarios: [],
  loading: true,
  error: null,
  refresh: () => {},
  session: null,
  signIn: async () => {},
  signOut: async () => {},
  refreshAuth: () => {},
})

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<RuntimeConfig | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [scenarios, setScenarios] = useState<ScenarioMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [session, setSession] = useState<AuthSession | null>(null)
  const [nonce, setNonce] = useState(0)
  const [authNonce, setAuthNonce] = useState(0)

  useEffect(() => {
    let alive = true
    setLoading(true)
    Promise.all([api.config(), api.catalog(), api.scenarios()])
      .then(([c, cat, sc]) => {
        if (!alive) return
        setConfig(c)
        setCatalog(cat)
        setScenarios(sc)
        setError(null)
      })
      .catch((e: unknown) => {
        if (alive) setError(e instanceof Error ? e.message : String(e))
      })
      .finally(() => {
        if (alive) setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [nonce])

  useEffect(() => {
    let alive = true
    api
      .authSession()
      .then((s) => {
        if (alive) setSession(s)
      })
      .catch(() => {
        if (alive) setSession({ configured: false, authenticated: false, email: null })
      })
    return () => {
      alive = false
    }
  }, [authNonce])

  useEffect(() => {
    const onExpired = () => {
      clearApiCache()
      setAuthNonce((n) => n + 1)
    }
    window.addEventListener('relapse:auth-expired', onExpired)
    return () => window.removeEventListener('relapse:auth-expired', onExpired)
  }, [])

  const refresh = useCallback(() => { clearApiCache(); setNonce((n) => n + 1) }, [])
  const refreshAuth = useCallback(() => { clearApiCache(); setAuthNonce((n) => n + 1) }, [])

  const signIn = useCallback(async (email: string, password: string) => {
    const result = await api.login(email, password)
    clearApiCache()
    setSession({ configured: true, authenticated: true, email: result.email })
  }, [])

  const signOut = useCallback(async () => {
    await api.logout()
    clearApiCache()
    setSession((current) => ({ configured: current?.configured ?? true, authenticated: false, email: null }))
  }, [])

  const value = useMemo<AppState>(
    () => ({ config, catalog, scenarios, loading, error, refresh, session, signIn, signOut, refreshAuth }),
    [config, catalog, scenarios, loading, error, refresh, session, signIn, signOut, refreshAuth],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export const useApp = () => useContext(AppContext)
