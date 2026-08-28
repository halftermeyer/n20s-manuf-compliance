import { useEffect, useState } from 'react'
import { getKpis, fullBomGraph, listCustomerRequests, customerRequestGraph, type Kpis } from '../lib/queries.ts'
import type { GraphData } from '../lib/neo4j.ts'
import GraphView from './GraphView.tsx'

export default function PanopticonTab() {
  const [kpis, setKpis] = useState<Kpis | null>(null)
  const [crs, setCrs] = useState<{ id: string; description: string }[]>([])
  const [scope, setScope] = useState<string>('__all__')
  const [graph, setGraph] = useState<GraphData | null>(null)

  useEffect(() => { getKpis().then(setKpis); listCustomerRequests().then(setCrs) }, [])
  useEffect(() => {
    (scope === '__all__' ? fullBomGraph() : customerRequestGraph(scope)).then(setGraph)
  }, [scope])

  return (
    <div className="tabpane">
      <div className="hero" style={{ background: 'linear-gradient(120deg,#0a1a2f 0%,#123a63 100%)' }}>
        <div>
          <div className="kicker">The Neo4j you already know</div>
          <h2>The body-in-white, end to end — as one connected graph.</h2>
          <p>Customer request → requirement → design → part → material → substance, plus the engineering BOM. Pure Cypher traversal. This is the foundation the compliance reasoning stands on.</p>
        </div>
      </div>

      {kpis && (
        <div className="kpis" style={{ marginBottom: 16 }}>
          <div className="kpi"><div className="k-val">{kpis.parts}</div><div className="k-label">Parts</div></div>
          <div className="kpi"><div className="k-val">{kpis.assemblies}</div><div className="k-label">Assemblies</div></div>
          <div className="kpi"><div className="k-val">{kpis.materials}</div><div className="k-label">Materials</div></div>
          <div className="kpi"><div className="k-val">{kpis.substances}</div><div className="k-label">BOM substances</div></div>
          <div className="kpi"><div className="k-val">{kpis.catalog}</div><div className="k-label">Reference catalog</div></div>
          <div className="kpi"><div className="k-val">{kpis.customerRequests}</div><div className="k-label">Customer requests</div></div>
          <div className="kpi alert"><div className="k-val">{kpis.failedTests}</div><div className="k-label">Failed tests</div></div>
        </div>
      )}

      <div className="row" style={{ marginBottom: 12 }}>
        <span className="eyebrow">Scope</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="__all__">Whole platform BOM</option>
          {crs.map((c) => <option key={c.id} value={c.id}>{c.id} — {c.description.slice(0, 60)}</option>)}
        </select>
      </div>

      <div className="panel">
        <div className="panel-head"><h3>{scope === '__all__' ? 'Platform traceability graph' : `Lineage for ${scope}`}</h3></div>
        {graph && <GraphView data={graph} height={560} />}
      </div>
    </div>
  )
}
