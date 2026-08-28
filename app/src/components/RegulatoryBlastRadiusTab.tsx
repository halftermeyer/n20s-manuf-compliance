import { useEffect, useState } from 'react'
import { runComplianceCheck, regulatoryBlastGraph, regulatoryBlastSummary, type ComplianceViolation, type BlastSummary } from '../lib/queries.ts'
import type { GraphData } from '../lib/neo4j.ts'
import GraphView from './GraphView.tsx'

interface Props { target: { substanceId: string; name: string } | null }

export default function RegulatoryBlastRadiusTab({ target }: Props) {
  const [violations, setViolations] = useState<ComplianceViolation[]>([])
  const [sel, setSel] = useState<string | null>(null)
  const [graph, setGraph] = useState<GraphData | null>(null)
  const [summary, setSummary] = useState<BlastSummary | null>(null)
  const [loading, setLoading] = useState(false)

  // Seed the blast list from the live PFAS verdict — this tab reflects compliance output.
  useEffect(() => {
    (async () => {
      const r = await runComplianceCheck({ regime: 'PFAS', pfasDef: 'oecd' })
      setViolations(r.violations)
      const pick = target?.substanceId && r.violations.some((v) => v.substanceId === target.substanceId) ? target.substanceId : r.violations[0]?.substanceId
      if (pick) setSel(pick)
    })()
  }, [target])

  useEffect(() => {
    if (!sel) return
    setLoading(true)
    Promise.all([regulatoryBlastGraph(sel), regulatoryBlastSummary(sel)])
      .then(([g, s]) => { setGraph(g); setSummary(s) })
      .finally(() => setLoading(false))
  }, [sel])

  const selViol = violations.find((v) => v.substanceId === sel)

  return (
    <div className="tabpane">
      <div className="hero" style={{ background: 'linear-gradient(120deg,#10233c 0%,#3a1030 100%)' }}>
        <div>
          <div className="kicker" style={{ color: '#ff7ab8' }}>One reclassification, whole-portfolio exposure</div>
          <h2>When a substance is reclassified, what actually ships is at risk?</h2>
          <p>A verdict is only the headline. The blast radius is every part, assembly, program and customer commitment downstream of the flagged chemistry — computed by traversal from the compliance verdict itself.</p>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 16 }}>
        <span className="eyebrow">Flagged substance (from live PFAS verdict)</span>
        <select value={sel || ''} onChange={(e) => setSel(e.target.value)}>
          {violations.length === 0 && <option>— none —</option>}
          {violations.map((v) => <option key={v.substanceId} value={v.substanceId}>{v.substanceName} ({Math.round(v.ppm).toLocaleString()} ppm)</option>)}
        </select>
        {loading && <span className="spinner" />}
      </div>

      {summary && (
        <div className="kpis" style={{ marginBottom: 16 }}>
          <div className="kpi alert"><div className="k-val">{summary.parts}</div><div className="k-label">Parts</div></div>
          <div className="kpi"><div className="k-val">{summary.assemblies}</div><div className="k-label">Assemblies</div></div>
          <div className="kpi"><div className="k-val">{summary.materials}</div><div className="k-label">Materials</div></div>
          <div className="kpi"><div className="k-val">{summary.designs}</div><div className="k-label">Designs</div></div>
          <div className="kpi"><div className="k-val">{summary.requirements}</div><div className="k-label">Requirements</div></div>
          <div className="kpi alert"><div className="k-val">{summary.customerRequests}</div><div className="k-label">Customer commitments</div></div>
        </div>
      )}

      {selViol && selViol.customerRequests.length > 0 && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head"><h3>Customer commitments at risk</h3></div>
          <div className="panel-pad">
            {selViol.customerRequests.map((cr) => (
              <div className="commitment" key={cr.id}><span className="cr-id">{cr.id}</span> — {cr.description}</div>
            ))}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-head"><h3>Impact subgraph</h3><span className="grow" /><span className="small faint">traversal — apoc / Cypher</span></div>
        {graph && <GraphView data={graph} highlightIds={sel ? [sel] : []} emptyHint="Select a flagged substance." />}
      </div>
    </div>
  )
}
