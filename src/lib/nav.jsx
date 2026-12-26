import { createContext, useCallback, useContext, useMemo, useState } from 'react'

const NavContext = createContext(null)

export const TABS = ['home', 'plans', 'policies', 'claims', 'profile']

/**
 * Lightweight mobile navigation:
 *  - `tab`  → the active bottom-navigation section
 *  - `stack` → screens pushed on top of the tab (full-screen, hides the nav bar)
 */
export function NavProvider({ children }) {
  const [tab, setTab] = useState('home')
  const [stack, setStack] = useState([])

  const push = useCallback((name, params = {}) => {
    setStack((s) => [...s, { name, params, key: `${name}-${Date.now()}-${s.length}` }])
  }, [])

  const replace = useCallback((name, params = {}) => {
    setStack((s) => [...s.slice(0, -1), { name, params, key: `${name}-${Date.now()}` }])
  }, [])

  const back = useCallback(() => {
    setStack((s) => s.slice(0, -1))
  }, [])

  const popTo = useCallback((count) => {
    setStack((s) => s.slice(0, Math.max(0, count)))
  }, [])

  const reset = useCallback(() => setStack([]), [])

  const goTab = useCallback((next) => {
    setStack([])
    setTab(next)
  }, [])

  const value = useMemo(
    () => ({ tab, stack, push, replace, back, popTo, reset, goTab }),
    [tab, stack, push, replace, back, popTo, reset, goTab],
  )

  return <NavContext.Provider value={value}>{children}</NavContext.Provider>
}

export function useNav() {
  const ctx = useContext(NavContext)
  if (!ctx) throw new Error('useNav must be used inside <NavProvider>')
  return ctx
}
