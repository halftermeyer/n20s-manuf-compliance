import { useEffect, useRef, useState } from 'react'
import { runComplianceCheck, listScopes, type ComplianceResult, type Regime, type PfasDef, type ComplianceViolation, type ScopeOption } from '../lib/queries.ts'
import { REGIME_COLOR } from '../lib/theme.ts'

interface Props { onInspect: (substanceId: string, name: string) => void }

const REGIME_HERO: Record<Regime, { kicker: string; title: string; body: string }> = {
  RoHS: {
    kicker: 'The trivial baseline',
    title: 'RoHS is a named list and a number.',
    body: 'Ten banned substances, a 1000 ppm threshold. A plain Cypher query could answer this — and that is exactly the point. Watch where a list stops being enough.',
  },
  REACH: {
    kicker: 'A list that moves under you',
    title: 'The SVHC list updates twice a year. Your BOM does not.',
    body: 'When ECHA adds a substance, compliance flips retroactively across every product already in production. The regulation is data — so applying the update should be one axiom, not a code release.',
  },
  PFAS: {
    kicker: 'Not a list — a definition',
    title: '“PFAS” means different things in different jurisdictions.',
    body: 'PFAS is a structural class, not an enumerated list. OECD says any perfluorinated moiety; some state laws exclude fluoropolymers. Same parts, same query — the definition you project decides the verdict.',
  },
}

export default function ComplianceTab({ onInspect }: Props) {
  const [regime, setRegime] = useState<Regime>('REACH')
  const [scope, setScope] = useState<string>('PRD_EU')
  const [scopes, setScopes] = useState<ScopeOption[]>([])
  const [svhcApplied, setSvhcApplied] = useState(false)
  const [pfasDef, setPfasDef] = useState<PfasDef>('oecd')
  const [result, setResult] = useState<ComplianceResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [flip, setFlip] = useState(false)
  const prevVerdict = useRef<string | null>(null)

  useEffect(() => { listScopes().then(setScopes) }, [])

  async function runCheck() {
    setLoading(true)
    try {
      const r = await runComplianceCheck({ regime, pfasDef, includeSvhcAxiom: svhcApplied, scope })
      if (prevVerdict.current && prevVerdict.current !== r.verdict) { setFlip(true); setTimeout(() => setFlip(false), 800) }
      prevVerdict.current = r.verdict
      setResult(r)
    } finally { setLoading(false) }
  }

  // Auto-run live whenever the regime, scope, or a killer-moment control changes.
  useEffect(() => { prevVerdict.current = null; runCheck() /* eslint-disable-line */ }, [regime, scope])
  useEffect(() => { if (regime === 'REACH') runCheck() /* eslint-disable-line */ }, [svhcApplied])
  useEffect(() => { if (regime === 'PFAS') runCheck() /* eslint-disable-line */ }, [pfasDef])

  const hero = REGIME_HERO[regime]
  const accent = REGIME_COLOR[regime]

  return (
    <div className="tabpane">
      {/* Business-problem opener (the sales argument) */}
      <div className="hero" style={{ background: `linear-gradient(120deg, #10233c 0%, ${accent}22 100%)` }}>
        <div>
          <div className="kicker" style={{ color: accent }}>{hero.kicker}</div>
          <h2>{hero.title}</h2>
          <p>{hero.body}</p>
        </div>
        <div className="hero-art faint" style={{ textAlign: 'right', color: '#8fb0d6' }}>
          <div style={{ fontSize: 11 }}>one graph · three regulations</div>
          <div style={{ fontSize: 34, fontWeight: 800, color: '#eaf1f9' }}>RoHS · REACH · PFAS</div>
        </div>
      </div>

      {/* Regime + scope selectors */}
      <div className="row" style={{ marginBottom: 16 }}>
        <div className="segmented">
          {(['RoHS', 'REACH', 'PFAS'] as Regime[]).map((r) => (
            <button key={r} className={regime === r ? 'active' : ''} onClick={() => setRegime(r)}>{r}</button>
          ))}
        </div>
        <span className="eyebrow" style={{ marginLeft: 8 }}>scope with Cypher</span>
        <select value={scope} onChange={(e) => setScope(e.target.value)} disabled={loading}>
          {scopes.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
        </select>
        <span className="grow" />
        <button className="btn" onClick={runCheck} disabled={loading}>{loading ? <><span className="spinner" /> running…</> : '↻ Re-run check'}</button>
      </div>

      <div className="grid cols-2">
        {/* LEFT: verdict + killer-moment control */}
        <div className="panel">
          <div className="panel-head"><h3>Verdict</h3><span className="grow" /><span className="pill reg">{result?.regName || regime}</span></div>
          <div className="panel-pad">
            {!result && <div className="muted"><span className="spinner" /> running the check…</div>}
            {result && (
              <>
                <div className={`verdict lg ${result.verdict === 'PASS' ? 'pass' : 'fail'} ${flip ? 'flip' : ''}`}>
                  <span className="dot" /> {result.verdict === 'PASS' ? 'COMPLIANT' : 'NON-COMPLIANT'}
                  {result.verdict === 'FAIL' && <span style={{ fontWeight: 600, fontSize: 13 }}>· {result.violations.length} substance{result.violations.length === 1 ? '' : 's'}</span>}
                </div>

                {/* KILLER #1 — the flip beat (REACH) */}
                {regime === 'REACH' && (
                  <div style={{ marginTop: 16 }}>
                    <div className="eyebrow">Killer moment · apply the regulation update</div>
                    <p className="small muted" style={{ margin: '6px 0 10px' }}>
                      ECHA adds <b>PFBS</b> to the SVHC Candidate List. Apply it as <b>one axiom</b> — no code, no new query, the same check re-runs.
                    </p>
                    <button className={`btn ${svhcApplied ? 'danger' : 'primary'}`} onClick={() => setSvhcApplied((v) => !v)} disabled={loading}>
                      {svhcApplied ? '↩ Revert SVHC 2026 update' : '＋ Apply new SVHC axiom (2026 update)'}
                    </button>
                    {svhcApplied && <span className="pill" style={{ marginLeft: 10, background: '#fdeaea', color: '#e11900', borderColor: '#f2b8b8' }}>axiom applied · verdict flipped</span>}
                  </div>
                )}

                {/* KILLER #2 — the definition swap (PFAS) */}
                {regime === 'PFAS' && (
                  <div style={{ marginTop: 16 }}>
                    <div className="eyebrow">Killer moment · swap the definition</div>
                    <p className="small muted" style={{ margin: '6px 0 10px' }}>Same substances, same SHACL shape. Only the projected class definition changes.</p>
                    <select value={pfasDef} onChange={(e) => setPfasDef(e.target.value as PfasDef)} disabled={loading}>
                      <option value="oecd">OECD 2021 — any perfluorinated moiety (broad)</option>
                      <option value="state">State law — non-polymeric only (narrow, excludes fluoropolymers)</option>
                    </select>
                    <div className="small mono" style={{ marginTop: 8, color: accent }}>
                      {pfasDef === 'oecd'
                        ? 'reg:PFAS ≡ (hasPerfluorinatedMoiety value true)'
                        : 'reg:PFAS ≡ (hasPerfluorinatedMoiety value true) ⊓ (isPolymer value false)'}
                    </div>
                  </div>
                )}

                {regime === 'RoHS' && (
                  <p className="small muted" style={{ marginTop: 14 }}>
                    RoHS membership is a hand-maintained list; the check is a threshold compare. No reasoning required — the contrast with REACH and PFAS is the whole story.
                  </p>
                )}

                <div className="small faint mono" style={{ marginTop: 16, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  <span style={{ color: 'var(--teal)' }}>scoped {result.substancesProjected} substances of {result.catalogTotal} in the graph</span> · reasoning profile <b>{result.profile}</b> · graph <code>{result.graphName}</code> · projected → reasoned → dropped
                </div>
              </>
            )}
          </div>
        </div>

        {/* RIGHT: the three cargo shapes loaded */}
        <div className="panel">
          <div className="panel-head"><h3>Cargo projected into the check</h3></div>
          <div className="panel-pad">
            <p className="small muted" style={{ marginTop: 0 }}>Every regulation is loaded as data — three shapes over one graph:</p>
            <div className="tag-list" style={{ marginBottom: 12 }}>
              {result?.cargoLoaded.map((c) => <span className="pill cas" key={c}>{c}</span>)}
            </div>
            <table className="tbl">
              <tbody>
                <tr><td><b>:Template</b></td><td className="muted">projects each :Substance (features + ppm) into RDF</td></tr>
                <tr><td><b>:Ontology</b></td><td className="muted">the class definitions & list memberships (the regulation)</td></tr>
                <tr><td><b>:SHACLRules</b></td><td className="muted">the threshold / presence constraint that produces the verdict</td></tr>
                <tr><td><b>owl:sameAs</b></td><td className="muted">supplier trade name ↔ CAS identity alignment</td></tr>
              </tbody>
            </table>
            {result?.explain && result.explain.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div className="eyebrow">Why (from n20s.graph.explain — also in Query Audit)</div>
                <div className="small mono" style={{ marginTop: 6 }}>
                  {result.explain.map((s, i) => (
                    <div key={i} style={{ color: s.kind === 'asserted' ? '#b9791a' : '#00857b' }}>
                      [{s.kind}] {short(s.subject)} {short(s.predicate)} {short(String(s.object))}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Violations + killer #3 traceability */}
      {result && result.violations.length > 0 && (
        <div className="panel" style={{ marginTop: 16 }}>
          <div className="panel-head"><h3>Violations → customer commitments breached</h3><span className="grow" /><span className="small faint">click a row to trace</span></div>
          <div className="panel-pad">
            {result.violations.map((v) => <ViolationRow key={v.substanceId} v={v} onInspect={onInspect} />)}
          </div>
        </div>
      )}
    </div>
  )
}

function ViolationRow({ v, onInspect }: { v: ComplianceViolation; onInspect: (id: string, name: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div style={{ borderBottom: '1px solid var(--line)', padding: '10px 0' }}>
      <div className="row" style={{ cursor: 'pointer' }} onClick={() => setOpen((o) => !o)}>
        <span style={{ fontWeight: 800 }}>{open ? '▾' : '▸'} {v.substanceName}</span>
        {v.cas && <span className="pill cas">CAS {v.cas}</span>}
        <span className="pill">{Math.round(v.ppm).toLocaleString()} ppm</span>
        {v.resolvedVia && <span className="pill feat" title="identity resolved by reasoning">↔ {v.resolvedVia}</span>}
        <span className="grow" />
        <span className="small muted">{v.parts.map((p) => p.name).join(', ')}</span>
      </div>
      {open && (
        <div style={{ marginTop: 10 }}>
          {v.customerRequests.length === 0 && <div className="small muted">No linked customer commitment.</div>}
          {v.customerRequests.map((cr) => (
            <div className="commitment" key={cr.id}>
              <span className="cr-id">{cr.id}</span> — {cr.description}
              <div className="chain">{v.substanceName} → {v.materials.map((m) => m.name).join(', ')} → {v.parts.map((p) => p.name).join(', ')} → {cr.id}</div>
            </div>
          ))}
          <button className="btn sm" onClick={() => onInspect(v.substanceId, v.substanceName)}>Inspect regulatory blast radius →</button>
        </div>
      )}
    </div>
  )
}

const short = (iri: string) => (iri || '').split(/[#/]/).pop() || iri
