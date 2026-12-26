import type { ReactNode } from 'react'
import { SiteFooter } from './SiteFooter'
import { SiteHeader } from './SiteHeader'
import { usePageMeta } from './usePageMeta'

/**
 * Shared page chrome for every content page: sticky header, main slot, footer.
 * Lives in its own module so page components can be split across files without
 * a circular import back into the routes table.
 */
export function MarketingPage({ title, description, children }: { title: string; description: string; children: ReactNode }) {
  usePageMeta(title, description)
  return (
    <div className="relative min-h-screen">
      <SiteHeader />
      <main>{children}</main>
      <SiteFooter />
    </div>
  )
}
