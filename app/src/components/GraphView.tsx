import { useMemo, useState } from 'react'
import type { GraphData } from '../lib/neo4j.ts'
import { metaFor, statusColor } from '../lib/theme.ts'

interface Props { data: GraphData; height?: number; highlightIds?: string[]; emptyHint?: string }

const NODE_R = 22
const PAD_X = 80
const MIN_SPACING = 130
const TOP = 54
const BAND = 118

export default function GraphView({ data, height = 540, highlightIds = [], emptyHint = 'No graph to display.' }: Props) {
  const [tip, setTip] = useState<{ x: number; y: number; node: GraphData['nodes'][0] } | null>(null)
  const hi = new Set(highlightIds)

  const { positioned, width, tiers } = useMemo(() => {
    const tierMap = new Map<number, GraphData['nodes']>()
    for (const n of data.nodes) {
      const t = metaFor(n.label).tier
      if (!tierMap.has(t)) tierMap.set(t, [])
      tierMap.get(t)!.push(n)
    }
    const orderedTiers = [...tierMap.keys()].sort((a, b) => a - b)
    const maxRow = Math.max(1, ...[...tierMap.values()].map((v) => v.length))
    const width = Math.max(720, PAD_X * 2 + (maxRow - 1) * MIN_SPACING)
    const pos = new Map<string, { x: number; y: number }>()
    orderedTiers.forEach((t, ti) => {
      const members = tierMap.get(t)!.slice().sort((a, b) => a.caption.localeCompare(b.caption))
      const y = TOP + ti * BAND
      members.forEach((n, i) => {
        const x = members.length === 1 ? width / 2 : PAD_X + (i * (width - PAD_X * 2)) / (members.length - 1)
        pos.set(n.id, { x, y })
      })
    })
    return { positioned: pos, width, tiers: orderedTiers.map((t) => ({ tier: t, y: TOP + orderedTiers.indexOf(t) * BAND, label: tierMap.get(t)![0].label })) }
  }, [data])

  if (!data.nodes.length) return <div className="graph-empty">{emptyHint}</div>

  const svgH = Math.max(height, TOP + tiers.length * BAND + 40)
  const legendLabels = [...new Set(data.nodes.map((n) => n.label))]

  return (
    <div className="graph-wrap">
      <div className="graph-legend">
        {legendLabels.map((l) => (
          <span className="lg" key={l}><span className="sw" style={{ background: metaFor(l).color }} />{l}</span>
        ))}
      </div>
      <div style={{ overflow: 'auto', maxHeight: svgH + 20 }}>
        <svg width={width} height={svgH} style={{ display: 'block' }}>
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0,0 L10,5 L0,10 z" fill="#9aa7b4" />
            </marker>
          </defs>
          {/* edges */}
          {data.rels.map((r) => {
            const a = positioned.get(r.source), b = positioned.get(r.target)
            if (!a || !b) return null
            const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1
            const x1 = a.x + (dx / len) * (NODE_R + 2), y1 = a.y + (dy / len) * (NODE_R + 2)
            const x2 = b.x - (dx / len) * (NODE_R + 6), y2 = b.y - (dy / len) * (NODE_R + 6)
            const mx = (x1 + x2) / 2, my = (y1 + y2) / 2
            return (
              <g key={r.id}>
                <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="#c3ccd5" strokeWidth={1.4} markerEnd="url(#arrow)" />
                <text x={mx} y={my - 3} textAnchor="middle" fontSize={9.5} fill="#8a94a0" style={{ fontFamily: 'JetBrains Mono, monospace' }}>{r.type}</text>
              </g>
            )
          })}
          {/* nodes */}
          {data.nodes.map((n) => {
            const p = positioned.get(n.id)
            if (!p) return null
            const meta = metaFor(n.label)
            const ring = statusColor(n.props.status)
            const highlighted = hi.has(n.id) || hi.has(n.props.id)
            return (
              <g key={n.id} transform={`translate(${p.x},${p.y})`}
                onMouseEnter={(e) => setTip({ x: e.clientX, y: e.clientY, node: n })}
                onMouseMove={(e) => setTip({ x: e.clientX, y: e.clientY, node: n })}
                onMouseLeave={() => setTip(null)} style={{ cursor: 'pointer' }}>
                {highlighted && <circle r={NODE_R + 6} fill="none" stroke="#e11900" strokeWidth={2.5} strokeDasharray="4 3" />}
                {ring && <circle r={NODE_R + 2.5} fill="none" stroke={ring} strokeWidth={3} />}
                <circle r={NODE_R} fill={meta.color} />
                <text textAnchor="middle" dy={-1} fontSize={10} fontWeight={800} fill="#fff">{meta.abbrev}</text>
                <text textAnchor="middle" dy={NODE_R + 13} fontSize={10.5} fill="#33404d">{trunc(n.caption, 18)}</text>
              </g>
            )
          })}
        </svg>
      </div>
      {tip && (
        <div className="node-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}>
          <div className="nt-title">{tip.node.label} · {tip.node.caption}</div>
          {Object.entries(tip.node.props).filter(([k]) => !k.startsWith('_')).slice(0, 8).map(([k, v]) => (
            <div className="nt-row" key={k}>{k}: {String(v)}</div>
          ))}
        </div>
      )}
    </div>
  )
}

function trunc(s: string, n: number) { return s.length > n ? s.slice(0, n - 1) + '…' : s }
