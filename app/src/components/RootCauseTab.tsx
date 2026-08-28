import { useEffect, useState } from 'react'
import { listTests, rootCauseGraph, rootCauseSummary, type FailingTest, type RootCauseSummary } from '../lib/queries.ts'
import type { GraphData } from '../lib/neo4j.ts'
import GraphView from './GraphView.tsx'

export default function RootCauseTab() {
  const [tests, setTests] = useState<FailingTest[]>([])
  const [sel, setSel] = useState<string>('')
  const [graph, setGraph] = useState<GraphData | null>(null)
  const [summary, setSummary] = useState<RootCauseSummary | null>(null)

  useEffect(() => {
    listTests().then((t) => {
      setTests(t)
      const failed = t.find((x) => x.status === 'Failed') || t[0]
      if (failed) setSel(failed.id)
    })
  }, [])
  useEffect(() => {
    if (!sel) return
    rootCauseGraph(sel).then(setGraph)
    rootCauseSummary(sel).then(setSummary)
  }, [sel])

  return (
    <div className="tabpane">
      <div className="hero" style={{ background: 'linear-gradient(120deg,#0a1a2f 0%,#0f3d34 100%)' }}>
        <div>
          <div className="kicker">The Neo4j you already know</div>
          <h2>A test fails. What does it reach, upstream?</h2>
          <p>From a failing test, walk back through the parts it validates, the materials and substances they are made of, and the designs, requirements and customers depending on them. Pure Cypher — where traversal shines.</p>
        </div>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <span className="eyebrow">Test case</span>
        <select value={sel} onChange={(e) => setSel(e.target.value)}>
          {tests.map((t) => <option key={t.id} value={t.id}>{t.status === 'Failed' ? '● ' : ''}{t.id} — {t.name} ({t.status})</option>)}
        </select>
      </div>

      {summary && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-pad">
            <div className="row">
              <span className={`verdict ${summary.status === 'Failed' ? 'fail' : summary.status === 'Passed' ? 'pass' : 'warn'}`}><span className="dot" />{summary.status}</span>
              <b>{summary.test}</b> <span className="muted">validates</span> <b>{summary.target}</b>
            </div>
            {summary.substances.filter(Boolean).length > 0 && (
              <div className="small" style={{ marginTop: 8 }}><span className="eyebrow">Substances reached</span> {summary.substances.filter(Boolean).join(', ')}</div>
            )}
            {summary.customerRequests.filter(Boolean).length > 0 && (
              <div className="small" style={{ marginTop: 6 }}><span className="eyebrow">Customer requests upstream</span> {summary.customerRequests.filter(Boolean).join(' · ')}</div>
            )}
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-head"><h3>Upstream subgraph</h3></div>
        {graph && <GraphView data={graph} highlightIds={sel ? [sel] : []} />}
      </div>
    </div>
  )
}
