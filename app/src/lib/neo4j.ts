// ============================================================
// Driver singleton + JS conversion + the global Query Audit Log
// (a module-level observable singleton — no Context/Redux).
// Every query in the app flows through runQuery/runGraph, which
// time it, convert Neo4j types to plain JS, and record it in the
// audit log grouped by the current withGroup(...) label.
// ============================================================
import neo4j, { type Driver, type Session } from 'neo4j-driver'

const URI = import.meta.env.VITE_NEO4J_URI || 'bolt://127.0.0.1:7687'
const USER = import.meta.env.VITE_NEO4J_USER || 'neo4j'
const PASSWORD = import.meta.env.VITE_NEO4J_PASSWORD || ''
export const DATABASE = import.meta.env.VITE_NEO4J_DATABASE || 'neo4j'

let _driver: Driver | null = null
export function getDriver(): Driver {
  if (!_driver) {
    _driver = neo4j.driver(URI, neo4j.auth.basic(USER, PASSWORD), {
      disableLosslessIntegers: false,
    })
  }
  return _driver
}

// ---------- Neo4j -> plain JS (duck-typed, driver 5/6 safe) ----------
function isInt(v: any): boolean {
  return v != null && typeof v === 'object' && typeof v.toNumber === 'function' && 'low' in v && 'high' in v
}
function isNode(v: any): boolean { return v && typeof v === 'object' && 'labels' in v && 'identity' in v && 'properties' in v }
function isRel(v: any): boolean { return v && typeof v === 'object' && 'type' in v && 'start' in v && 'end' in v && 'properties' in v }
function isPath(v: any): boolean { return v && typeof v === 'object' && 'segments' in v && 'start' in v && 'end' in v }

export function toJS(v: any): any {
  if (v == null) return v
  if (isInt(v)) return (v as any).toNumber()
  if (Array.isArray(v)) return v.map(toJS)
  if (isNode(v)) {
    const props: Record<string, any> = {}
    for (const k of Object.keys(v.properties)) props[k] = toJS(v.properties[k])
    // Use elementId (string) — legacy identity.toNumber() loses precision on 2026-era
    // 64-bit ids and collapses distinct nodes/rels together.
    return { _id: v.elementId ?? String(v.identity), _labels: v.labels as string[], ...props }
  }
  if (isRel(v)) {
    const props: Record<string, any> = {}
    for (const k of Object.keys(v.properties)) props[k] = toJS(v.properties[k])
    return { _id: v.elementId ?? String(v.identity), _type: v.type, _start: v.startNodeElementId ?? String(v.start), _end: v.endNodeElementId ?? String(v.end), ...props }
  }
  if (isPath(v)) {
    const nodes = [toJS(v.start)]
    const rels: any[] = []
    for (const seg of v.segments) { rels.push(toJS(seg.relationship)); nodes.push(toJS(seg.end)) }
    return { _path: true, nodes, rels } // collect() walks these via generic recursion
  }
  if (typeof v === 'object') {
    const o: Record<string, any> = {}
    for (const k of Object.keys(v)) o[k] = toJS(v[k])
    return o
  }
  return v
}

// ---------- Graph extraction for GraphView ----------
export interface GNode { id: string; label: string; caption: string; props: Record<string, any> }
export interface GRel { id: string; source: string; target: string; type: string; props: Record<string, any> }
export interface GraphData { nodes: GNode[]; rels: GRel[] }

function captionFor(props: Record<string, any>): string {
  return String(props.name ?? props.trade_name ?? props.description ?? props.title ?? props.id ?? props._id ?? '')
}

function collect(v: any, nodes: Map<string, GNode>, rels: Map<string, GRel>) {
  if (v == null) return
  if (Array.isArray(v)) { v.forEach((x) => collect(x, nodes, rels)); return }
  if (v && typeof v === 'object') {
    if ('_labels' in v) {
      // Key by the internal element id so relationship _start/_end (also internal ids)
      // resolve to node positions in GraphView. Business id stays in props.id for
      // captions and highlighting.
      const props: Record<string, any> = {}
      for (const k of Object.keys(v)) if (k !== '_labels') props[k] = v[k]
      nodes.set(String(v._id), { id: String(v._id), label: v._labels[0] || 'Node', caption: captionFor(v), props })
      return
    }
    if ('_type' in v) {
      rels.set(String(v._id), { id: String(v._id), source: String(v._start), target: String(v._end), type: v._type, props: v })
      return
    }
    for (const k of Object.keys(v)) collect(v[k], nodes, rels)
  }
}

// ---------- Query Audit Log ----------
export interface QueryLogEntry {
  id: number
  group?: string
  cypher: string
  params: Record<string, unknown>
  ms: number
  rows: number
  results?: any[]
  error?: string
  tag?: 'explain' | 'reasoning' | 'bootstrap'
  ts: number
}
export interface QueryGroup {
  label: string
  entries: QueryLogEntry[]
  totalMs: number
  totalRows: number
  hasError: boolean
}

let _log: QueryLogEntry[] = []
let _seq = 0
let _tick = 0 // wall-clock-free monotonic timestamp (Date.now is fine in the browser)
let _group: string | null = null
const _listeners = new Set<() => void>()

export function onQueryLogChange(fn: () => void): () => void { _listeners.add(fn); return () => { _listeners.delete(fn) } }
function _notify() { _listeners.forEach((fn) => fn()) }
export function getQueryLog(): QueryLogEntry[] { return _log }
export function clearQueryLog() { _log = []; _notify() }

export function beginGroup(label: string) { _group = label }
export function endGroup() { _group = null }
export async function withGroup<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const prev = _group
  _group = label
  try { return await fn() } finally { _group = prev }
}

function record(entry: Omit<QueryLogEntry, 'id' | 'ts'>) {
  _log = [{ ...entry, id: ++_seq, ts: ++_tick }, ..._log].slice(0, 400)
  _notify()
}

// ---------- Grouped view (coalesce consecutive same-group entries) ----------
export function getGroupedLog(): QueryGroup[] {
  const groups: QueryGroup[] = []
  // _log is newest-first; walk oldest-first to keep chronological order within groups.
  for (let i = _log.length - 1; i >= 0; i--) {
    const e = _log[i]
    const label = e.group || 'ad hoc'
    const last = groups[groups.length - 1]
    if (last && last.label === label) {
      last.entries.push(e); last.totalMs += e.ms; last.totalRows += e.rows; last.hasError ||= !!e.error
    } else {
      groups.push({ label, entries: [e], totalMs: e.ms, totalRows: e.rows, hasError: !!e.error })
    }
  }
  return groups.reverse() // newest group first
}

// ---------- The choke point ----------
export async function runQuery<T = Record<string, any>>(
  cypher: string,
  params: Record<string, unknown> = {},
  opts: { tag?: QueryLogEntry['tag'] } = {},
): Promise<T[]> {
  const session: Session = getDriver().session({ database: DATABASE })
  const start = performance.now()
  try {
    const res = await session.run(cypher, params)
    const rows = res.records.map((r) => {
      const o: Record<string, any> = {}
      r.keys.forEach((k) => { o[k as string] = toJS(r.get(k)) })
      return o as T
    })
    record({ group: _group ?? undefined, cypher: cypher.trim(), params, ms: Math.round(performance.now() - start), rows: rows.length, results: rows.slice(0, 25), tag: opts.tag })
    return rows
  } catch (e: any) {
    record({ group: _group ?? undefined, cypher: cypher.trim(), params, ms: Math.round(performance.now() - start), rows: 0, error: e?.message || String(e), tag: opts.tag })
    throw e
  } finally {
    await session.close()
  }
}

export async function runGraph(cypher: string, params: Record<string, unknown> = {}): Promise<GraphData> {
  const rows = await runQuery(cypher, params)
  const nodes = new Map<string, GNode>()
  const rels = new Map<string, GRel>()
  rows.forEach((r) => collect(r, nodes, rels))
  const present = nodes
  const relList = [...rels.values()].filter((r) => present.has(r.source) && present.has(r.target))
  return { nodes: [...nodes.values()], rels: relList }
}

// Run several statements in sequence, each logged (used by the in-app bootstrap).
export async function runBatch(statements: { cypher: string; params?: Record<string, unknown> }[]) {
  for (const s of statements) await runQuery(s.cypher, s.params || {}, { tag: 'bootstrap' })
}
