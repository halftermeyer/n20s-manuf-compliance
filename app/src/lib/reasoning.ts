// ============================================================
// n20s reasoning transport — "one workflow, two packagings".
//   - plugin mode: reasoning runs inside Neo4j, invoked over Bolt (CALL n20s.graph.*)
//   - server mode: reasoning runs in the standalone n20s HTTP sidecar (POST /graph/...)
// The LPG scoping (which substances are in scope) is always done with Cypher over
// Bolt; only the reason/validate/explain step differs by mode. Same cargo -> same
// verdicts either way. Plugin mode is the critical path; server mode is the stretch.
// ============================================================
import { runQuery } from './neo4j.ts'

export type N20sMode = 'plugin' | 'server'
export const N20S_MODE: N20sMode = (import.meta.env.VITE_N20S_MODE as N20sMode) || 'plugin'
const SERVER_BASE = '/n20s' // Vite proxies this to VITE_N20S_SERVER_URL

export interface Violation {
  focusNode: string
  path?: string
  severity: string
  message: string
  value?: string
}
export interface ExplainStep {
  step: number
  depth: number
  subject: string
  predicate: string
  object: string
  kind: string
  rule?: string
}

// ---------- plugin-mode primitives (Cypher over Bolt) ----------
async function pluginValidate(graph: string, profile: string): Promise<Violation[]> {
  const rows = await runQuery<Violation>(
    `CALL n20s.graph.validateWithRules($g, '', $profile)
     YIELD focusNode, path, severity, value, message
     RETURN focusNode, path, severity, value, message`,
    { g: graph, profile },
    { tag: 'reasoning' },
  )
  // n20s conformance sentinel: focusNode = null + severity INFO => graph conforms.
  return rows.filter((r) => r.focusNode && !/^INFO$/i.test(r.severity))
}

async function pluginExplain(graph: string, s: string, p: string, o: string, profile: string): Promise<ExplainStep[]> {
  return runQuery<ExplainStep>(
    `CALL n20s.graph.explain($g, $s, $p, $o, '', $profile)
     YIELD step, depth, subject, predicate, object, kind, rule
     RETURN step, depth, subject, predicate, object, kind, rule`,
    { g: graph, s, p, o, profile },
    { tag: 'explain' },
  )
}

// ---------- server-mode primitives (HTTP sidecar) ----------
async function serverPost(path: string, body: unknown): Promise<any> {
  const res = await fetch(`${SERVER_BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`n20s server ${path} -> ${res.status}`)
  return res.json()
}
async function serverLoad(graph: string, turtles: string[]) {
  return serverPost(`/graph/${encodeURIComponent(graph)}/turtle`, { turtles, ifExists: 'append' })
}
async function serverValidate(graph: string, profile: string): Promise<Violation[]> {
  const out = await serverPost(`/graph/${encodeURIComponent(graph)}/validateWithRules`, { reasoningProfile: profile })
  const rows: Violation[] = out?.results ?? out ?? []
  return rows.filter((r) => r.focusNode && !/^INFO$/i.test(r.severity))
}
async function serverExplain(graph: string, s: string, p: string, o: string, profile: string): Promise<ExplainStep[]> {
  const out = await serverPost(`/graph/${encodeURIComponent(graph)}/explain`, { s, p, o, reasoningProfile: profile })
  return out?.results ?? out ?? []
}
async function serverDrop(graph: string) {
  await fetch(`${SERVER_BASE}/graph/${encodeURIComponent(graph)}`, { method: 'DELETE' })
}

// ---------- unified surface (used by queries.ts) ----------
export const reasoning = {
  mode: N20S_MODE,
  /** server-mode only: load turtle cargo into the named in-memory graph. */
  async load(graph: string, turtles: string[]) {
    if (N20S_MODE === 'server') return serverLoad(graph, turtles)
  },
  async validate(graph: string, profile: string): Promise<Violation[]> {
    return N20S_MODE === 'server' ? serverValidate(graph, profile) : pluginValidate(graph, profile)
  },
  async explain(graph: string, s: string, p: string, o: string, profile: string): Promise<ExplainStep[]> {
    return N20S_MODE === 'server' ? serverExplain(graph, s, p, o, profile) : pluginExplain(graph, s, p, o, profile)
  },
  async drop(graph: string) {
    if (N20S_MODE === 'server') return serverDrop(graph)
    await runQuery(`CALL n20s.graph.drop($g) YIELD graphName RETURN graphName`, { g: graph }, { tag: 'reasoning' })
  },
}
