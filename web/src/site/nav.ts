export interface NavLink {
  label: string
  to: string
}

export const isExternal = (to: string): boolean => /^https?:\/\//.test(to)

export const GITHUB_URL = 'https://github.com/manoj-1407/relapse'

/** Primary navigation shown in the content-page header. */
export const PRIMARY_NAV: NavLink[] = [
  { label: 'Product', to: '/product' },
  { label: 'Why Relapse', to: '/compare' },
  { label: 'How it works', to: '/how-it-works' },
  { label: 'Live proof', to: '/demo' },
  { label: 'Trust', to: '/trust' },
  { label: 'Benchmark', to: '/benchmark' },
  { label: 'Replay', to: '/replay' },
  { label: 'Architecture', to: '/architecture' },
  { label: 'Use cases', to: '/use-cases' },
  { label: 'Docs', to: '/docs' },
]

/** Grouped links rendered in the shared footer. */
export const FOOTER_GROUPS: { title: string; links: NavLink[] }[] = [
  {
    title: 'Product',
    links: [
      { label: 'Overview', to: '/product' },
      { label: 'Why Relapse', to: '/compare' },
      { label: 'How it works', to: '/how-it-works' },
      { label: 'Agent Guard', to: '/guard' },
      { label: 'Live proof', to: '/demo' },
      { label: 'Architecture', to: '/architecture' },
      { label: 'Integrations', to: '/integrations' },
      { label: 'Use cases', to: '/use-cases' },
      { label: 'Replay your history', to: '/replay' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Roadmap', to: '/roadmap' },
      { label: 'Changelog', to: '/changelog' },
    ],
  },
  {
    title: 'Trust',
    links: [
      { label: 'Evidence model', to: '/trust' },
      { label: 'RepeatBench', to: '/benchmark' },
      { label: 'Security', to: '/security' },
      { label: 'Impact', to: '/impact' },
      { label: 'System status', to: '/status' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Documentation', to: '/docs' },
      { label: 'API explorer', to: '/docs/api' },
      { label: 'Developers', to: '/developers' },
      { label: 'Glossary', to: '/glossary' },
      { label: 'FAQ', to: '/faq' },
      { label: 'Insights', to: '/blog' },
      { label: 'Judge Q&A', to: `${GITHUB_URL}/blob/main/docs/JUDGE_QA.md` },
      { label: 'Source code', to: GITHUB_URL },
      { label: 'Hindsight docs', to: 'https://hindsight.vectorize.io' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'About', to: '/about' },
      { label: 'Contact', to: '/contact' },
      { label: 'Sign in', to: '/login' },
      { label: 'Get access', to: '/signup' },
      { label: 'Privacy', to: '/privacy' },
      { label: 'Terms', to: '/terms' },
    ],
  },
]
