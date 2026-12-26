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
    let og = document.querySelector('meta[property="og:title"]')
    if (!og) {
      og = document.createElement('meta')
      og.setAttribute('property', 'og:title')
      document.head.appendChild(og)
    }
    og.setAttribute('content', document.title)
  }, [title, description])
}
