import { useEffect, useState } from 'react'
import { runComplianceCheck, listScopes, type ComplianceResult, type ScopeOption } from '../lib/queries.ts'

// Each scenario is a proposed regulatory state, expressed purely as which cargo is projected.
interface Scenario { key: string; label: string; note: string; run: (scope: string) => Promise<ComplianceResult> }
const SCENARIOS: Scenario[] = [
  { key: 'reach_now', label: 'REACH SVHC — current list', note: 'today’s candidate list', run: (scope) => runComplianceCheck({ regime: 'REACH', scope }) },
  { key: 'reach_2026', label: 'REACH SVHC — + 2026 addition (PFBS)', note: 'one new axiom applied', run: (scope) => runComplianceCheck({ regime: 'REACH', includeSvhcAxiom: true, scope }) },
  { key: 'pfas_oecd', label: 'PFAS — OECD 2021 (broad)', note: 'any perfluorinated moiety', run: (scope) => runComplianceCheck({ regime: 'PFAS', pfasDef: 'oecd', scope }) },
  { key: 'pfas_state', label: 'PFAS — state law (narrow)', note: 'non-polymeric only', run: (scope) => runComplianceCheck({ regime: 'PFAS', pfasDef: 'state', scope }) },
]

type Cell = { result: ComplianceResult }

export default function WhatIfTab() {
  const [programs, setPrograms] = useState<ScopeOption[]>([])
  const [grid, setGrid] = useState<Record<string, Cell>>({})
  const [running, setRunning] = useState(true)
  const [sel, setSel] = useState<{ scenario: string; program: string } | null>(null)

  useEffect(() => {
    (async () => {
      const scopes = (await listScopes()).filter((s) => s.id !== 'all')
      setPrograms(scopes)
      const next: Record<string, Cell> = {}
      for (const sc of SCENARIOS) {
        for (const p of scopes) {
          const result = await sc.run(p.id)
          next[`${sc.key}|${p.id}`] = { result }
          setGrid({ ...next })
        }
      }
      setRunning(false)
    })()
  }, [])

  const selResult = sel ? grid[`${sel.scenario}|${sel.program}`]?.result : null

  return (
    <div className="tabpane">
      <div className="hero" style={{ background: 'linear-gradient(120deg,#10233c 0%,#1a3a2f 100%)' }}>
        <div>
          <div className="kicker" style={{ color: '#8fd6c6' }}>Regulatory what-if</div>
          <h2>Before the regulation changes, know which programs it breaks.</h2>
          <p>Each row is a proposed regulatory state — a new SVHC entry, a stricter PFAS definition — expressed only as which cargo gets projected. Every cell is a live check scoped to that program. Same graph, same data; the matrix is computed in front of you.</p>
        </div>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h3>Compliance under proposed regulatory changes</h3><span className="grow" />
          {running ? <span className="small muted"><span className="spinner" /> computing matrix…</span> : <span className="small faint">click a cell to see what breaks</span>}
        </div>
        <div className="panel-pad" style={{ overflowX: 'auto' }}>
          <table className="tbl">
            <thead>
              <tr>
                <th>Regulatory scenario</th>
                {programs.map((p) => <th key={p.id} style={{ textAlign: 'center' }}>{p.label.replace('X1 Body-in-White — ', '')}</th>)}
              </tr>
            </thead>
            <tbody>
              {SCENARIOS.map((sc) => (
                <tr key={sc.key}>
                  <td><b>{sc.label}</b><div className="small faint">{sc.note}</div></td>
                  {programs.map((p) => {
                    const cell = grid[`${sc.key}|${p.id}`]
                    const r = cell?.result
                    const isSel = sel?.scenario === sc.key && sel?.program === p.id
                    return (
                      <td key={p.id} style={{ textAlign: 'center', cursor: r ? 'pointer' : 'default', outline: isSel ? '2px solid var(--blue)' : 'none' }}
                        onClick={() => r && setSel({ scenario: sc.key, program: p.id })}>
                        {!r ? <span className="spinner" /> : (
                          <span className={`verdict ${r.verdict === 'PASS' ? 'pass' : 'fail'}`} style={{ fontSize: 12, padding: '4px 10px' }}>
                            <span className="dot" />{r.verdict === 'PASS' ? 'PASS' : `FAIL · ${r.violations.length}`}
                          </span>
                        )}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selResult && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head">
            <h3>{SCENARIOS.find((s) => s.key === sel!.scenario)?.label} · {programs.find((p) => p.id === sel!.program)?.label}</h3>
          </div>
          <div className="panel-pad">
            {selResult.verdict === 'PASS' && <div className="verdict pass"><span className="dot" />Compliant — nothing breaks under this scenario.</div>}
            {selResult.verdict === 'FAIL' && (
              <>
                <div className="small muted" style={{ marginBottom: 10 }}>{selResult.violations.length} substance(s) restricted; customer commitments breached:</div>
                {selResult.violations.map((v) => (
                  <div key={v.substanceId} style={{ marginBottom: 12 }}>
                    <div className="row"><b>{v.substanceName}</b>{v.cas && <span className="pill cas">CAS {v.cas}</span>}<span className="pill">{Math.round(v.ppm).toLocaleString()} ppm</span></div>
                    {v.customerRequests.map((cr) => (
                      <div className="commitment" key={cr.id}><span className="cr-id">{cr.id}</span> — {cr.description}</div>
                    ))}
                  </div>
                ))}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
