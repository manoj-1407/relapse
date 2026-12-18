import { useEffect, useMemo, useRef, useState } from 'react'
import { forceCenter, forceCollide, forceLink, forceManyBody, forceSimulation, type SimulationLinkDatum, type SimulationNodeDatum } from 'd3-force'
import { Network } from 'lucide-react'
import type { Graph } from '../../lib/types'
import { Panel } from '../ui/Primitives'

const W = 900
const H = 540

interface GNode extends SimulationNodeDatum {
  id: string
  label: string
  type: 'service' | 'signature' | 'action'
  weight: number
  good: number
  bad: number
}

interface GLink extends SimulationLinkDatum<GNode> {
  outcome: 'worked' | 'failed'
  count: number
}

const TYPE_COLOR: Record<GNode['type'], string> = {
  service: 'var(--brand-1)',
  signature: 'var(--warn)',
  action: 'var(--brand-3)',
}

export function MemoryGraph({ graph }: { graph: Graph }) {
  const [nodes, setNodes] = useState<GNode[]>([])
  const [links, setLinks] = useState<GLink[]>([])
  const [hover, setHover] = useState<string | null>(null)
  const simRef = useRef<ReturnType<typeof forceSimulation<GNode>> | null>(null)

  useEffect(() => {
    simRef.current?.stop()
    if (!graph.nodes.length) {
      setNodes([])
      setLinks([])
      return
    }

    const ns: GNode[] = graph.nodes.map((n) => ({ ...n }))
    const ls: GLink[] = graph.links.map((l) => ({
      source: l.source,
      target: l.target,
      outcome: l.outcome,
      count: l.count,
    }))

    const sim = forceSimulation<GNode>(ns)
      .force('charge', forceManyBody<GNode>().strength(-190))
      .force('link', forceLink<GNode, GLink>(ls).id((d) => d.id).distance(84).strength(0.5))
      .force('center', forceCenter(W / 2, H / 2))
      .force('collide', forceCollide<GNode>().radius(24))
      .alphaDecay(0.022)

    sim.on('tick', () => {
      setNodes([...ns])
      setLinks([...ls])
    })
    simRef.current = sim

    return () => {
      sim.stop()
    }
  }, [graph])

  const neighbours = useMemo(() => {
    if (!hover) return null
    const set = new Set<string>([hover])
    for (const l of links) {
      const s = typeof l.source === 'object' ? l.source.id : String(l.source)
      const t = typeof l.target === 'object' ? l.target.id : String(l.target)
      if (s === hover) set.add(t)
      if (t === hover) set.add(s)
    }
    return set
  }, [hover, links])

  const radius = (n: GNode) => Math.min(16, 4.5 + Math.sqrt(n.weight) * 2.4)

  const empty = !graph.nodes.length

  return (
    <Panel
      title="Memory graph"
      subtitle="Services → failure signatures → remediation actions, built from every retained outcome."
      icon={<Network size={15} />}
      actions={
        <div className="hidden items-center gap-3 text-[11px] text-dim sm:flex">
          <LegendDot color={TYPE_COLOR.service} label="service" />
          <LegendDot color={TYPE_COLOR.signature} label="signature" />
          <LegendDot color={TYPE_COLOR.action} label="action" />
          <LegendDot color="var(--ok)" label="worked" />
          <LegendDot color="var(--bad)" label="failed" />
        </div>
      }
      bodyClassName="px-3 pb-3 pt-0"
    >
      {empty ? (
        <div className="grid h-[420px] place-items-center text-center">
          <div>
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-full border border-dashed border-[var(--stroke-2)] text-[var(--fg-3)]">
              <Network size={20} />
            </div>
            <p className="text-[13px] font-medium">No memories yet</p>
            <p className="mt-1 max-w-[34ch] text-[12px] text-dim">
              Fire an incident or run a scenario. Every outcome the agent records shows up here.
            </p>
          </div>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-[520px] w-full" onMouseLeave={() => setHover(null)}>
            <defs>
              <filter id="node-glow" x="-60%" y="-60%" width="220%" height="220%">
                <feGaussianBlur stdDeviation="4" result="b" />
                <feMerge>
                  <feMergeNode in="b" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* links */}
            <g>
              {links.map((l, i) => {
                const s = l.source as GNode
                const t = l.target as GNode
                if (typeof s === 'string' || typeof t === 'string') return null
                const dim = neighbours ? !(neighbours.has(s.id) && neighbours.has(t.id)) : false
                const color = l.outcome === 'worked' ? 'var(--ok)' : 'var(--bad)'
                return (
                  <line
                    key={i}
                    x1={s.x}
                    y1={s.y}
                    x2={t.x}
                    y2={t.y}
                    stroke={color}
                    strokeWidth={Math.min(3.4, 0.9 + l.count * 0.55)}
                    strokeOpacity={dim ? 0.07 : 0.42}
                    strokeLinecap="round"
                  />
                )
              })}
            </g>

            {/* nodes */}
            <g>
              {nodes.map((n) => {
                const dim = neighbours ? !neighbours.has(n.id) : false
                const r = radius(n)
                const ratio = n.good + n.bad > 0 ? n.good / (n.good + n.bad) : 0.5
                const fill =
                  n.type === 'action'
                    ? ratio > 0.66
                      ? 'var(--ok)'
                      : ratio < 0.34
                        ? 'var(--bad)'
                        : 'var(--warn)'
                    : TYPE_COLOR[n.type]
                const showLabel = n.weight >= 2 || hover === n.id
                return (
                  <g
                    key={n.id}
                    transform={`translate(${n.x ?? 0},${n.y ?? 0})`}
                    opacity={dim ? 0.18 : 1}
                    onMouseEnter={() => setHover(n.id)}
                    style={{ cursor: 'pointer', transition: 'opacity .2s' }}
                  >
                    <circle r={r + 7} fill={fill} opacity={hover === n.id ? 0.22 : 0.1} />
                    <circle r={r} fill={fill} filter="url(#node-glow)" />
                    {showLabel && (
                      <text
                        x={0}
                        y={r + 13}
                        textAnchor="middle"
                        fontSize={10.5}
                        fontWeight={600}
                        fill="var(--fg-2)"
                        style={{ pointerEvents: 'none', fontFamily: 'var(--font-mono)' }}
                      >
                        {n.label.length > 22 ? `${n.label.slice(0, 21)}…` : n.label}
                      </text>
                    )}
                  </g>
                )
              })}
            </g>
          </svg>

          {hover && (
            <div className="pointer-events-none absolute bottom-3 left-3 rounded-xl border border-[var(--stroke-2)] bg-[var(--bg-2)] px-3 py-2 text-[11.5px] shadow-lg">
              {(() => {
                const n = nodes.find((x) => x.id === hover)
                if (!n) return null
                return (
                  <>
                    <div className="num font-semibold">{n.label}</div>
                    <div className="text-dim">
                      {n.type} · {n.weight} outcome{n.weight === 1 ? '' : 's'}
                      {n.type === 'action' && ` · ${n.good}✓ ${n.bad}✗`}
                    </div>
                  </>
                )
              })()}
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <i className="h-2 w-2 rounded-full" style={{ background: color }} />
      {label}
    </span>
  )
}
