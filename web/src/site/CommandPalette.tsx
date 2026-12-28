import { useEffect, useMemo, useRef, useState } from 'react'
import { CornerDownLeft, GitBranch, LayoutDashboard, Moon, Search, TerminalSquare } from 'lucide-react'
import { cn } from '../lib/format'
import { navigate, usePathname } from '../lib/hooks'
import { theme } from '../lib/theme'
import { GITHUB_URL } from './nav'
import { ROUTES } from './pages'
import { PALETTE_EVENT } from './palette-bus'

interface Item {
  id: string
  label: string
  hint?: string
  group: string
  icon: React.ReactNode
  run: () => void
}

const go = (to: string) => () => {
  if (/^https?:\/\//.test(to)) window.open(to, '_blank', 'noreferrer')
  else navigate(to)
}

/**
 * Site-wide command palette. Ctrl/Cmd+K opens it, arrows move, Enter runs the
 * highlighted item. It is mounted once at the app shell so it works on every
 * page, including the operator console.
 */
export function CommandPalette() {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const path = usePathname()

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setOpen((value) => !value)
      } else if (event.key === 'Escape') {
        setOpen(false)
      }
    }
    const onOpen = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener(PALETTE_EVENT, onOpen)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener(PALETTE_EVENT, onOpen)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setIndex(0)
    const id = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(id)
  }, [open])

  const items = useMemo<Item[]>(() => {
    const nav: Item[] = [
      { id: '/', label: 'Home', group: 'Go to', icon: <LayoutDashboard size={15} />, run: go('/') },
      { id: '/console', label: 'Operator console', hint: 'Incident lab, memory graph, integrity lab', group: 'Go to', icon: <LayoutDashboard size={15} />, run: go('/console') },
      { id: GITHUB_URL, label: 'Source on GitHub', group: 'External', icon: <GitBranch size={15} />, run: go(GITHUB_URL) },
      { id: 'theme', label: 'Toggle theme', group: 'Action', icon: <Moon size={15} />, run: () => theme.toggle() },
    ]
    const pages: Item[] = ROUTES.map((route) => ({
      id: route.path,
      label: route.title,
      hint: route.description,
      group: 'Pages',
      icon: <LayoutDashboard size={15} />,
      run: go(route.path),
    }))
    // On the operator console, surface its sections in the same palette so
    // there is exactly one search surface everywhere.
    const consoleItems: Item[] = path.startsWith('/console')
      ? [
          { id: 'c-incidents', label: 'Incident lab', hint: 'Compare the two agent decisions', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console') },
          { id: 'c-guard', label: 'Agent Guard', hint: 'Guard a proposed action before it runs', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/guard') },
          { id: 'c-memory', label: 'Memory explorer', hint: 'Retained outcomes and the memory graph', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/memory') },
          { id: 'c-integrity', label: 'Integrity lab', hint: 'Attack the memory and watch it refuse', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/integrity') },
          { id: 'c-hindsight', label: 'Hindsight surface', hint: 'Observations, directives and runbooks', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/hindsight') },
          { id: 'c-coding', label: 'Coding agent', hint: 'A guarded coding agent demo', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/coding') },
          { id: 'c-settings', label: 'Settings', hint: 'Runtime, policy and approvals', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/settings') },
          { id: 'c-method', label: 'How it works', hint: 'The evidence-to-constraint method', group: 'Console', icon: <TerminalSquare size={15} />, run: go('/console/method') },
        ]
      : []
    // De-duplicate by id: a page reachable from more than one list (e.g. the
    // console and a content page) must appear once — duplicate ids would also
    // collide as React keys.
    const seen = new Set<string>()
    return [...nav, ...consoleItems, ...pages].filter((item) => {
      if (seen.has(item.id)) return false
      seen.add(item.id)
      return true
    })
  }, [path])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter((item) => `${item.label} ${item.hint ?? ''} ${item.group}`.toLowerCase().includes(q))
  }, [items, query])

  useEffect(() => {
    setIndex(0)
  }, [query])

  const commit = (item: Item | undefined) => {
    if (!item) return
    item.run()
    setOpen(false)
  }

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setIndex((i) => Math.min(i + 1, filtered.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setIndex((i) => Math.max(i - 1, 0))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      commit(filtered[index])
    }
  }

  if (!open) return null

  let lastGroup = ''

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center px-4 pt-[14vh]" role="dialog" aria-modal="true" aria-label="Command palette">
      <button type="button" aria-label="Close command palette" className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-sm" onClick={() => setOpen(false)} />
      <div className="glass-2 noise relative w-full max-w-[560px] overflow-hidden rounded-2xl border border-[var(--stroke-2)] shadow-[var(--shadow-lg)]">
        <div className="flex items-center gap-3 border-b border-[var(--stroke)] px-4 py-3">
          <Search size={16} className="text-faint" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages and actions…"
            className="w-full bg-transparent text-[14px] text-[var(--fg)] outline-none placeholder:text-faint"
          />
          <kbd className="num rounded-md border border-[var(--stroke)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10px] text-faint">esc</kbd>
        </div>
        <div className="max-h-[52vh] overflow-y-auto p-2">
          {filtered.length === 0 && <div className="px-3 py-6 text-center text-[13px] text-faint">No matches.</div>}
          {filtered.map((item, i) => {
            const header = item.group !== lastGroup ? item.group : ''
            lastGroup = item.group
            return (
              <div key={item.id}>
                {header && <div className="px-3 pb-1 pt-3 text-[10px] font-bold uppercase tracking-[.16em] text-faint">{header}</div>}
                <button
                  type="button"
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => commit(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-[10px] px-3 py-2.5 text-left transition-colors',
                    i === index ? 'bg-[var(--panel-2)]' : 'hover:bg-[var(--panel-2)]',
                  )}
                >
                  <span className="text-[var(--brand-2)]">{item.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] font-medium">{item.label}</span>
                    {item.hint && <span className="block truncate text-[11.5px] text-faint">{item.hint}</span>}
                  </span>
                  {i === index && <CornerDownLeft size={14} className="shrink-0 text-faint" />}
                </button>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
