import { useEffect } from 'react'

const SITE = 'Relapse'

/**
 * Per-route document metadata. Keeps the browser tab, the meta description
 * and the Open Graph title in sync with the active page — the minimum a
 * production marketing site needs so deep links are shareable.
 */
export function usePageMeta(title: string, description?: string): void {
  useEffect(() => {
    document.title = title.includes(SITE) ? title : `${title} · ${SITE}`
    if (description) {
      let tag = document.querySelector('meta[name="description"]')
      if (!tag) {
        tag = document.createElement('meta')
        tag.setAttribute('name', 'description')
        document.head.appendChild(tag)
      }
      tag.setAttribute('content', description)
    }
    const setMeta = (selector: string, attr: 'property' | 'name', key: string, content: string): void => {
      let tag = document.querySelector(selector)
      if (!tag) {
        tag = document.createElement('meta')
        tag.setAttribute(attr, key)
        document.head.appendChild(tag)
      }
      tag.setAttribute('content', content)
    }
    setMeta('meta[property="og:title"]', 'property', 'og:title', document.title)
    setMeta('meta[name="twitter:title"]', 'name', 'twitter:title', document.title)
    if (description) {
      setMeta('meta[property="og:description"]', 'property', 'og:description', description)
      setMeta('meta[name="twitter:description"]', 'name', 'twitter:description', description)
    }
  }, [title, description])
}
