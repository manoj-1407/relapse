import { useEffect, useRef } from 'react'

interface Node {
  x: number
  y: number
  hx: number
  hy: number
  vx: number
  vy: number
  r: number
  hue: number
}

interface Palette {
  a: string
  b: string
  c: string
}

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement)
  return {
    a: cs.getPropertyValue('--brand-1').trim() || '#22d3ee',
    b: cs.getPropertyValue('--brand-2').trim() || '#818cf8',
    c: cs.getPropertyValue('--brand-3').trim() || '#e879f9',
  }
}

/**
 * A lightweight real-time physics field: nodes spring toward a home position,
 * get pulled toward the pointer, and link to nearby neighbours. All hand-rolled
 * on a canvas so there is no per-element DOM cost.
 */
export function PhysicsField({ className }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    // A low-end phone: few cores and little memory. The ambient field is pure
    // decoration, so on such devices we skip the animation entirely rather than
    // compete with the actual UI for the single-digit milliseconds that matter.
    const nav = navigator as Navigator & { deviceMemory?: number }
    const lowEnd = (nav.hardwareConcurrency ?? 8) <= 4 || (nav.deviceMemory ?? 8) <= 4
    if (reduce || lowEnd) return

    let palette = readPalette()
    let nodes: Node[] = []
    let w = 0
    let h = 0
    let dpr = 1
    let raf = 0
    let running = false
    const pointer = { x: -9999, y: -9999, active: false }

    const build = () => {
      const area = w * h
      const count = Math.max(28, Math.min(reduce ? 34 : 92, Math.round(area / 17000)))
      nodes = Array.from({ length: count }, () => {
        const x = Math.random() * w
        const y = Math.random() * h
        return {
          x,
          y,
          hx: x,
          hy: y,
          vx: (Math.random() - 0.5) * 0.22,
          vy: (Math.random() - 0.5) * 0.22,
          r: 0.9 + Math.random() * 1.9,
          hue: Math.random(),
        }
      })
    }

    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1)
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.floor(w * dpr)
      canvas.height = Math.floor(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      build()
    }

    /** Blend a/b/c by t in 0..1 and return an rgba string. */
    const blend = (t: number, alpha: number) => {
      if (t < 0.5) return mix(palette.a, palette.b, t * 2, alpha)
      return mix(palette.b, palette.c, (t - 0.5) * 2, alpha)
    }
    const mix = (from: string, to: string, t: number, alpha: number) => {
      const pa = parse(from)
      const pb = parse(to)
      return `rgba(${Math.round(pa[0] + (pb[0] - pa[0]) * t)},${Math.round(pa[1] + (pb[1] - pa[1]) * t)},${Math.round(pa[2] + (pb[2] - pa[2]) * t)},${alpha})`
    }
    const parse = (c: string): [number, number, number] => {
      const s = c.trim()
      if (s.startsWith('#')) {
        const hex = s.slice(1)
        const full = hex.length === 3 ? hex.split('').map((ch) => ch + ch).join('') : hex
        const n = parseInt(full.slice(0, 6), 16)
        return Number.isNaN(n) ? [129, 140, 248] : [(n >> 16) & 255, (n >> 8) & 255, n & 255]
      }
      const m = s.match(/(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)\D+(\d+(?:\.\d+)?)/)
      return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [129, 140, 248]
    }

    const LINK = 132
    const LINK2 = LINK * LINK

    const step = () => {
      ctx.clearRect(0, 0, w, h)

      for (const n of nodes) {
        // Spring back to home so the field keeps its shape.
        n.vx += (n.hx - n.x) * 0.00075
        n.vy += (n.hy - n.y) * 0.00075

        if (pointer.active) {
          const dx = pointer.x - n.x
          const dy = pointer.y - n.y
          const d2 = dx * dx + dy * dy
          const R = 190
          if (d2 < R * R && d2 > 1) {
            const d = Math.sqrt(d2)
            const force = (1 - d / R) * 0.055
            n.vx += (dx / d) * force
            n.vy += (dy / d) * force
          }
        }

        // Gentle wander.
        n.vx += (Math.random() - 0.5) * 0.012
        n.vy += (Math.random() - 0.5) * 0.012

        n.vx *= 0.965
        n.vy *= 0.965
        n.x += n.vx
        n.y += n.vy
      }

      // Links between nearby nodes.
      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i]!
        for (let j = i + 1; j < nodes.length; j++) {
          const b = nodes[j]!
          const dx = a.x - b.x
          const dy = a.y - b.y
          const d2 = dx * dx + dy * dy
          if (d2 < LINK2) {
            const alpha = (1 - Math.sqrt(d2) / LINK) * 0.3
            ctx.strokeStyle = blend((a.hue + b.hue) / 2, alpha)
            ctx.lineWidth = 1
            ctx.beginPath()
            ctx.moveTo(a.x, a.y)
            ctx.lineTo(b.x, b.y)
            ctx.stroke()
          }
        }
      }

      // Links from the pointer.
      if (pointer.active) {
        for (const n of nodes) {
          const dx = pointer.x - n.x
          const dy = pointer.y - n.y
          const d2 = dx * dx + dy * dy
          const R = 170
          if (d2 < R * R) {
            const alpha = (1 - Math.sqrt(d2) / R) * 0.4
            ctx.strokeStyle = blend(n.hue, alpha)
            ctx.lineWidth = 1.1
            ctx.beginPath()
            ctx.moveTo(pointer.x, pointer.y)
            ctx.lineTo(n.x, n.y)
            ctx.stroke()
          }
        }
      }

      // Nodes with a soft glow.
      for (const n of nodes) {
        const grad = ctx.createRadialGradient(n.x, n.y, 0, n.x, n.y, n.r * 6)
        grad.addColorStop(0, blend(n.hue, 0.9))
        grad.addColorStop(0.35, blend(n.hue, 0.28))
        grad.addColorStop(1, blend(n.hue, 0))
        ctx.fillStyle = grad
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.r * 6, 0, Math.PI * 2)
        ctx.fill()

        ctx.fillStyle = blend(n.hue, 0.85)
        ctx.beginPath()
        ctx.arc(n.x, n.y, n.r, 0, Math.PI * 2)
        ctx.fill()
      }

      raf = requestAnimationFrame(step)
    }

    const start = () => {
      if (running) return
      running = true
      raf = requestAnimationFrame(step)
    }
    const stop = () => {
      running = false
      cancelAnimationFrame(raf)
      raf = 0
    }

    const onMove = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect()
      pointer.x = e.clientX - r.left
      pointer.y = e.clientY - r.top
      pointer.active = true
    }
    const onLeave = () => {
      pointer.active = false
    }
    // Stop burning frames while the tab is in the background; resume on return.
    const onVisibility = () => {
      if (document.hidden) stop()
      else start()
    }

    resize()
    start()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('pointerleave', onLeave)
    document.addEventListener('visibilitychange', onVisibility)

    const themeObserver = new MutationObserver(() => {
      palette = readPalette()
    })
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    return () => {
      stop()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      themeObserver.disconnect()
    }
  }, [])

  return <canvas ref={ref} aria-hidden className={className} />
}
