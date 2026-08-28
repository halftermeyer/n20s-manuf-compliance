import { useEffect, useState } from 'react'
import { DATABASE } from './lib/neo4j.ts'
import { N20S_MODE } from './lib/reasoning.ts'
import { bootstrapDatabase, isSeeded, type BootstrapStep } from './lib/bootstrap.ts'
import QueryAuditDrawer from './components/QueryAuditDrawer.tsx'
import ComplianceTab from './components/ComplianceTab.tsx'
import RegulatoryBlastRadiusTab from './components/RegulatoryBlastRadiusTab.tsx'
import WhatIfTab from './components/WhatIfTab.tsx'
import PanopticonTab from './components/PanopticonTab.tsx'
import RootCauseTab from './components/RootCauseTab.tsx'
import ChatTab from './components/ChatTab.tsx'

type TabId = 'compliance' | 'blast' | 'whatif' | 'panopticon' | 'rootcause' | 'assistant'

export default function App() {
  const [tab, setTab] = useState<TabId>('compliance')
  const [blastTarget, setBlastTarget] = useState<{ substanceId: string; name: string } | null>(null)
  const [seeded, setSeeded] = useState<boolean | null>(null)
  const [setupOpen, setSetupOpen] = useState(false)
  const [steps, setSteps] = useState<BootstrapStep[]>([])
  const [loading, setLoading] = useState(false)
  const [connErr, setConnErr] = useState<string | null>(null)

  useEffect(() => {
    isSeeded().then((s) => { setSeeded(s); if (!s) setSetupOpen(true) }).catch((e) => { setConnErr(e?.message || String(e)); setSetupOpen(true) })
  }, [])

  async function load() {
    setLoading(true); setSteps([]); setConnErr(null)
    try {
      await bootstrapDatabase((s) => setSteps((prev) => {
        const i = prev.findIndex((p) => p.label === s.label)
        if (i >= 0) { const n = [...prev]; n[i] = s; return n }
        return [...prev, s]
      }))
      setSeeded(true)
      setTimeout(() => setSetupOpen(false), 500)
    } catch (e: any) { setConnErr(e?.message || String(e)) } finally { setLoading(false) }
  }

  const inspect = (substanceId: string, name: string) => { setBlastTarget({ substanceId, name }); setTab('blast') }

  const TABS: { id: TabId; label: string; tag?: string }[] = [
    { id: 'compliance', label: 'Compliance', tag: 'reasoning' },
    { id: 'blast', label: 'Regulatory Blast Radius', tag: 'reasoning' },
    { id: 'whatif', label: 'Regulatory What-If', tag: 'reasoning' },
    { id: 'panopticon', label: 'Panopticon', tag: 'cypher' },
    { id: 'rootcause', label: 'Root Cause', tag: 'cypher' },
    { id: 'assistant', label: 'Assistant', tag: 'guardrail' },
  ]

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand-mark" />
        <div>
          <div className="title">Manufacturing Compliance — Regulations as Data</div>
          <div className="subtitle">Neo4j · n20s reasoning · body-in-white · db: {DATABASE}</div>
        </div>
        <span className="spacer" />
        <span className={`header-chip mode-${N20S_MODE}`}>n20s: {N20S_MODE} mode</span>
        <button className="btn ghost sm" onClick={() => { setSteps([]); setSetupOpen(true) }}>Setup / Reset data</button>
      </header>

      <nav className="tabbar">
        {TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.label}{t.tag && <span className="tag">{t.tag}</span>}
          </button>
        ))}
      </nav>

      <main>
        {seeded && tab === 'compliance' && <ComplianceTab onInspect={inspect} />}
        {seeded && tab === 'blast' && <RegulatoryBlastRadiusTab target={blastTarget} />}
        {seeded && tab === 'whatif' && <WhatIfTab />}
        {seeded && tab === 'panopticon' && <PanopticonTab />}
        {seeded && tab === 'rootcause' && <RootCauseTab />}
        {seeded && tab === 'assistant' && <ChatTab />}
        {!seeded && !setupOpen && <div className="tabpane"><div className="banner info">Database not loaded. Open <b>Setup / Reset data</b> to bootstrap.</div></div>}
      </main>

      {setupOpen && (
        <div className="setup-overlay">
          <div className="setup-card">
            <h2>{seeded ? 'Reset demo data' : 'Bootstrap the demo'}</h2>
            <p className="muted">
              Ingestion runs from inside the app — no external seed script. This clears database <b>{DATABASE}</b>, creates the body-in-white BOM with substance-level chemistry, and loads the regulatory cargo (RoHS / REACH / PFAS ontologies, SHACL shapes, projection template, owl:sameAs alignment). Every statement appears in the Query Audit drawer.
            </p>
            {connErr && <div className="banner err">Connection / query error: {connErr}<br /><span className="small">Check app/.env (VITE_NEO4J_*) and that Neo4j with n20s + APOC is running.</span></div>}
            {steps.length > 0 && (
              <div className="setup-steps">
                {steps.map((s) => (
                  <div key={s.label} className={s.status === 'ok' ? 'ok' : s.status === 'run' ? 'run' : ''}>
                    {s.status === 'ok' ? '✓' : s.status === 'run' ? '…' : '✗'} {s.label}{s.detail ? ` — ${s.detail}` : ''}
                  </div>
                ))}
              </div>
            )}
            <div className="row" style={{ marginTop: 16 }}>
              <button className="btn primary" onClick={load} disabled={loading}>{loading ? <><span className="spinner" /> loading…</> : (seeded ? 'Reset & reload' : 'Load demo data')}</button>
              {seeded && <button className="btn" onClick={() => setSetupOpen(false)} disabled={loading}>Close</button>}
            </div>
          </div>
        </div>
      )}

      <QueryAuditDrawer />
    </div>
  )
}
