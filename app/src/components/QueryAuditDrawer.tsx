import { useEffect, useState } from 'react'
import { getGroupedLog, getQueryLog, clearQueryLog, onQueryLogChange, type QueryGroup, type QueryLogEntry } from '../lib/neo4j.ts'

export default function QueryAuditDrawer() {
  const [open, setOpen] = useState(false)
  const [groups, setGroups] = useState<QueryGroup[]>([])
  const [count, setCount] = useState(0)

  useEffect(() => {
    const update = () => { setGroups([...getGroupedLog()]); setCount(getQueryLog().length) }
    update()
    return onQueryLogChange(update)
  }, [])

  const totalMs = groups.reduce((s, g) => s + g.totalMs, 0)

  return (
    <>
      <button className="audit-fab" onClick={() => setOpen((o) => !o)} title="Query Audit — every Cypher & reasoning call">
        ⌘ Query Audit <span className="cnt">{count}</span>
      </button>
      <div className={`audit-drawer ${open ? 'open' : ''}`}>
        <div className="audit-head">
          <h3>Query Audit</h3>
          <span className="sum">{count} calls · {totalMs}ms</span>
          <span className="grow" />
          <button className="btn sm ghost" onClick={() => clearQueryLog()}>Clear</button>
          <button className="audit-x" onClick={() => setOpen(false)}>×</button>
        </div>
        <div className="audit-body">
          {groups.length === 0 && <div style={{ color: '#7d8a98', padding: 12, fontSize: 13 }}>No queries yet. Every Cypher statement and n20s reasoning call the app makes lands here — replayable in Neo4j Browser.</div>}
          {groups.map((g, i) => <GroupView key={i} group={g} defaultOpen={i === 0} />)}
        </div>
      </div>
    </>
  )
}

function GroupView({ group, defaultOpen }: { group: QueryGroup; defaultOpen: boolean }) {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <div className="audit-group">
      <div className="g-head" onClick={() => setOpen((o) => !o)}>
        <span className="g-label">{open ? '▾' : '▸'} {group.label}</span>
        <span className="g-meta">{group.entries.length} · {group.totalMs}ms{group.hasError ? ' · error' : ''}</span>
      </div>
      {open && group.entries.map((e) => <EntryView key={e.id} entry={e} />)}
    </div>
  )
}

function EntryView({ entry }: { entry: QueryLogEntry }) {
  const isExplain = entry.tag === 'explain' && entry.results && entry.results.length > 0
  return (
    <div className="audit-entry">
      <div className="e-meta">
        <span className={entry.ms > 120 ? 'slow' : ''}>{entry.ms}ms</span>
        <span>{entry.rows} rows</span>
        {entry.tag && <span style={{ color: '#6ea8ff' }}>{entry.tag}</span>}
        {entry.error && <span className="err">error</span>}
      </div>
      <pre>{entry.cypher}</pre>
      {Object.keys(entry.params || {}).length > 0 && (
        <div className="params">params: {JSON.stringify(entry.params, (_, v) => (typeof v === 'string' && v.length > 120 ? v.slice(0, 117) + '…' : v))}</div>
      )}
      {entry.error && <div className="params" style={{ color: '#ff6b6b' }}>{entry.error}</div>}
      {isExplain && <AxiomTrail steps={entry.results!} />}
    </div>
  )
}

function AxiomTrail({ steps }: { steps: any[] }) {
  const short = (iri: string) => (iri || '').split(/[#/]/).pop() || iri
  return (
    <div className="axiom-trail">
      <div className="at-title">◆ Derivation / axiom trail</div>
      {steps.map((s, i) => (
        <div className="at-step" key={i}>
          <span className={`kind-${s.kind}`}>[{s.kind}]</span> {short(s.subject)} {short(s.predicate)} {short(String(s.object))}
        </div>
      ))}
    </div>
  )
}
