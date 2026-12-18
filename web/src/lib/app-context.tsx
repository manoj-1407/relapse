import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { api } from './api'
import type { Catalog, RuntimeConfig, ScenarioMeta } from './types'

interface AppState {
  config: RuntimeConfig | null
  catalog: Catalog | null
  scenarios: ScenarioMeta[]
  loading: boolean
  error: string | null
  refresh: () => void
}

const AppContext = createContext<AppState>({
  config: null,
  catalog: null,
  scenarios: [],
  loading: true,
  error: null,
  refresh: () => {},
})

export function AppProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<RuntimeConfig | null>(null)
  const [catalog, setCatalog] = useState<Catalog | null>(null)
  const [scenarios, setScenarios] = useState<ScenarioMeta[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [nonce, setNonce] = useState(0)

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

  const refresh = useCallback(() => setNonce((n) => n + 1), [])

  const value = useMemo<AppState>(
    () => ({ config, catalog, scenarios, loading, error, refresh }),
    [config, catalog, scenarios, loading, error, refresh],
  )

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export const useApp = () => useContext(AppContext)
