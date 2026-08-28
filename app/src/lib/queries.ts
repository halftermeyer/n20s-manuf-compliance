// ============================================================
// Typed Cypher functions. Two families:
//   - pure-Cypher traversal (Panopticon, Root Cause, blast radius) — "the Neo4j you know"
//   - the n20s reasoning pipeline (Compliance) — project -> load cargo -> validate -> explain
// Everything flows through runQuery/runGraph so it lands in the Query Audit Drawer.
// ============================================================
import { runQuery, runGraph, withGroup, type GraphData } from './neo4j.ts'
import { reasoning, type ExplainStep } from './reasoning.ts'

const VOCAB = 'https://mfg.example/vocab#'
const REG = 'https://mfg.example/reg#'
const SUB_PREFIX = 'https://mfg.example/substance/'
const RDF_TYPE = 'http://www.w3.org/1999/02/22-rdf-syntax-ns#type'

export type Regime = 'RoHS' | 'REACH' | 'PFAS'
export type PfasDef = 'oecd' | 'state'

interface RegimeCfg { ontologies: string[]; shacl: string; profile: string; classIri: string; threshold: string; regName: string }
const REGIME_CFG: Record<Regime, RegimeCfg> = {
  RoHS: { ontologies: ['base', 'rohs', 'sameas'], shacl: 'rohs', profile: 'RDFS', classIri: REG + 'RoHSRestricted', threshold: '1000 ppm (0.1%)', regName: 'RoHS (EU Directive 2011/65/EU)' },
  REACH: { ontologies: ['base', 'reach', 'sameas'], shacl: 'reach', profile: 'RDFS', classIri: REG + 'SVHC', threshold: '1000 ppm (0.1% w/w)', regName: 'REACH SVHC (Reg. EC 1907/2006)' },
  PFAS: { ontologies: ['base', 'sameas'], shacl: 'pfas', profile: 'OWL', classIri: REG + 'PFAS', threshold: 'any intentionally-added', regName: 'PFAS restriction' },
}

let _seq = 0
const iriToSubId = (iri: string) => (iri || '').startsWith(SUB_PREFIX) ? iri.slice(SUB_PREFIX.length) : ''

// ---------- Compliance result shapes ----------
export interface ImpactCR { id: string; description: string }
export interface ComplianceViolation {
  substanceId: string
  substanceName: string
  cas: string
  ppm: number
  message: string
  materials: { id: string; name: string }[]
  parts: { id: string; name: string }[]
  customerRequests: ImpactCR[]
  resolvedVia?: string
}
export interface ComplianceResult {
  regime: Regime
  regName: string
  profile: string
  threshold: string
  verdict: 'PASS' | 'FAIL'
  graphName: string
  scope: string
  substancesProjected: number
  catalogTotal: number
  cargoLoaded: string[]
  violations: ComplianceViolation[]
  explain: ExplainStep[]
  explainSubject?: string
  pfasDef?: PfasDef
  svhcAxiomApplied?: boolean
}

interface BackMapRow {
  substanceId: string; substanceName: string; cas: string; hasPerf: boolean | null; ppm: number | null
  materials: { id: string; name: string }[]
  parts: { id: string; name: string }[]
  customerRequests: ImpactCR[]
}

// Scope-aware: only parts within the scoped perimeter, and only customer requests
// whose fulfilling program actually contains the offending part.
const BACKMAP = `
UNWIND $ids AS sid
MATCH (s:Substance {id: sid})
MATCH (scopeRoot) WHERE ($scope = 'all' AND scopeRoot:Product) OR scopeRoot.id = $scope
MATCH (scopeRoot)-[:CONTAINS*1..6]->(p:Part)-[:MADE_OF]->(m:Material)-[c:CONTAINS_SUBSTANCE]->(s)
OPTIONAL MATCH (prod:Product)-[:CONTAINS*1..6]->(p)
OPTIONAL MATCH (prod)-[:FULFILLS]->(cr:CustomerRequest)-[:SATISFIES]->(:Requirement)-[:IMPLEMENTED_BY]->(:Design)-[:REALIZED_BY]->(p)
WITH s,
     max(c.concentration_ppm) AS ppm,
     collect(DISTINCT {id: m.id, name: m.name}) AS mats,
     collect(DISTINCT {id: p.id, name: p.name}) AS parts,
     collect(DISTINCT CASE WHEN cr IS NULL THEN NULL ELSE {id: cr.id, description: cr.description} END) AS crs
RETURN s.id AS substanceId, s.name AS substanceName, coalesce(s.cas, '') AS cas,
       s.has_perfluorinated_moiety AS hasPerf, ppm AS ppm,
       [x IN mats WHERE x.id IS NOT NULL] AS materials,
       [x IN parts WHERE x.id IS NOT NULL] AS parts,
       [x IN crs WHERE x IS NOT NULL] AS customerRequests`

/**
 * The compliance killshot. Same query, different cargo -> different verdict.
 * All three killer moments run through this one function:
 *   - #1 flip beat: includeSvhcAxiom=true adds one SVHC axiom, verdict flips.
 *   - #2 definition swap: pfasDef switches which PFAS ontology projects.
 *   - #3 traceability: every violation carries its customer requests.
 */
export async function runComplianceCheck(opts: { regime: Regime; pfasDef?: PfasDef; includeSvhcAxiom?: boolean; scope?: string }): Promise<ComplianceResult> {
  const { regime, pfasDef = 'oecd', includeSvhcAxiom = false, scope = 'all' } = opts
  const cfg = REGIME_CFG[regime]
  const ontologies = [...cfg.ontologies]
  if (regime === 'PFAS') ontologies.push(pfasDef === 'state' ? 'pfas_state' : 'pfas_oecd')
  if (regime === 'REACH' && includeSvhcAxiom) ontologies.push('reach_svhc_pending')
  const g = `chk_${regime.toLowerCase()}_${++_seq}`

  return withGroup(`compliance:${regime}`, async () => {
    // 0) SCOPE WITH CYPHER — traverse the BOM to the relevant perimeter, out of the whole
    //    substance table (which includes a large out-of-BOM reference catalog).
    const scopeRow = await runQuery<{ perimeter: number; catalogTotal: number }>(
      `MATCH (root) WHERE ($scope = 'all' AND root:Product) OR root.id = $scope
       MATCH (root)-[:CONTAINS*1..6]->(:Part)-[:MADE_OF]->(:Material)-[:CONTAINS_SUBSTANCE]->(s:Substance)
       RETURN count(DISTINCT s) AS perimeter, count { (:Substance) } AS catalogTotal`,
      { scope }, { tag: 'reasoning' },
    )
    const catalogTotal = scopeRow[0]?.catalogTotal ?? 0

    // 1) PROJECT only the scoped perimeter (+ owl:sameAs canonicals) into RDF via the :Template cargo.
    const proj = await runQuery<{ projected: any }>(
      `MATCH (t:Template {name: 'substance'}) WITH t.template AS tpl
       CALL {
         MATCH (root) WHERE ($scope = 'all' AND root:Product) OR root.id = $scope
         MATCH (root)-[:CONTAINS*1..6]->(:Part)-[:MADE_OF]->(m:Material)-[c:CONTAINS_SUBSTANCE]->(s:Substance)
         RETURN s AS sub, max(c.concentration_ppm) AS ppm
         UNION
         MATCH (root) WHERE ($scope = 'all' AND root:Product) OR root.id = $scope
         MATCH (root)-[:CONTAINS*1..6]->(:Part)-[:MADE_OF]->(:Material)-[:CONTAINS_SUBSTANCE]->(:Substance)-[:ALIAS_OF]->(canon:Substance)
         RETURN canon AS sub, NULL AS ppm
       }
       WITH tpl, sub AS s, max(ppm) AS ppm
       WITH tpl, apoc.map.clean({
         sub_id: s.id, sub_name: s.name, cls: 'Substance',
         has_perf: CASE WHEN s.has_perfluorinated_moiety IS NULL THEN NULL ELSE toString(s.has_perfluorinated_moiety) END,
         is_polymer: CASE WHEN s.is_polymer IS NULL THEN NULL ELSE toString(s.is_polymer) END,
         ppm: CASE WHEN ppm IS NULL THEN NULL ELSE toString(ppm) END
       }, [], [NULL, '']) AS row
       RETURN n20s.graph.projectTemplate($g, tpl, row, 'replace') AS projected`,
      { g, scope }, { tag: 'reasoning' },
    )
    const substancesProjected = proj[0]?.projected?.rows ?? 0

    // 2) Load the regulatory cargo (ontologies + SHACL). Each is a labelled audit step.
    for (const name of ontologies) {
      await runQuery(`MATCH (o:Ontology {name: $name}) RETURN n20s.graph.addTurtle($g, o.turtle, 'append') AS added`, { g, name }, { tag: 'reasoning' })
    }
    await runQuery(`MATCH (sh:SHACLRules {name: $name}) RETURN n20s.graph.addTurtle($g, sh.turtle, 'append') AS added`, { g, name: cfg.shacl }, { tag: 'reasoning' })

    // 3) Verdict: SHACL over ontology reasoning (this is the identical call every time).
    const raw = await reasoning.validate(g, cfg.profile)

    // 4) Trace each violation back to the BOM and the customer commitments.
    const subIds = [...new Set(raw.map((v) => iriToSubId(v.focusNode)).filter(Boolean))]
    const msgBySub = new Map<string, string>()
    raw.forEach((v) => { const id = iriToSubId(v.focusNode); if (id && !msgBySub.has(id)) msgBySub.set(id, v.message) })

    let violations: ComplianceViolation[] = []
    if (subIds.length) {
      const rows = await runQuery<BackMapRow>(BACKMAP, { ids: subIds, scope })
      violations = rows
        .filter((r) => r.materials.length > 0) // drop canonical/reference substances not in the BOM
        .map((r) => ({
          substanceId: r.substanceId,
          substanceName: r.substanceName,
          cas: r.cas,
          ppm: r.ppm ?? 0,
          message: msgBySub.get(r.substanceId) || '',
          materials: r.materials,
          parts: r.parts,
          customerRequests: r.customerRequests,
          resolvedVia: r.hasPerf === null ? 'owl:sameAs → CAS 9011-17-0 (fluoroelastomer FKM)' : undefined,
        }))
        .sort((a, b) => b.ppm - a.ppm)
    }

    // 5) The axiom / derivation trail for the headline violation (killer #1 & #2 evidence).
    let explain: ExplainStep[] = []
    let explainSubject: string | undefined
    if (violations.length) {
      explainSubject = SUB_PREFIX + violations[0].substanceId
      try {
        explain = await reasoning.explain(g, explainSubject, RDF_TYPE, cfg.classIri, cfg.profile)
      } catch { /* explain is best-effort */ }
    }

    // 6) Project -> reason -> drop. The LPG is never mutated.
    await reasoning.drop(g)

    return {
      regime, regName: cfg.regName, profile: cfg.profile, threshold: cfg.threshold,
      verdict: violations.length ? 'FAIL' : 'PASS',
      graphName: g, scope, substancesProjected, catalogTotal,
      cargoLoaded: [...ontologies.map((n) => `ontology:${n}`), `shacl:${cfg.shacl}`],
      violations, explain, explainSubject,
      pfasDef: regime === 'PFAS' ? pfasDef : undefined,
      svhcAxiomApplied: regime === 'REACH' ? includeSvhcAxiom : undefined,
    }
  })
}

// ---------- Guardrail: hypothetical substitution check (assistant) ----------
export interface SubstitutionVerdict {
  proposal: string
  allowed: boolean
  regime: Regime
  blocking: ComplianceViolation[]
  explain: ExplainStep[]
}

/**
 * Evaluate a proposed material substitution WITHOUT mutating the graph: project the
 * current substances, override the chosen material's substance set with the proposed
 * substance, then validate. Used by the assistant guardrail.
 */
export async function checkSubstitution(materialId: string, proposedSubstanceId: string, regime: Regime = 'PFAS', pfasDef: PfasDef = 'oecd'): Promise<SubstitutionVerdict> {
  const cfg = REGIME_CFG[regime]
  const ontologies = [...cfg.ontologies]
  if (regime === 'PFAS') ontologies.push(pfasDef === 'state' ? 'pfas_state' : 'pfas_oecd')
  const g = `sub_${regime.toLowerCase()}_${++_seq}`
  return withGroup(`guardrail:substitution`, async () => {
    // Project all substances, but re-point the target material to the proposed substance
    // (kept at a representative in-use concentration) so the check sees the hypothetical BOM.
    await runQuery(
      `MATCH (t:Template {name: 'substance'}) WITH t.template AS tpl
       MATCH (s:Substance) WHERE NOT coalesce(s.catalog, false)
       OPTIONAL MATCH (m:Material)-[c:CONTAINS_SUBSTANCE]->(s) WHERE m.id <> $mid
       WITH tpl, s, max(c.concentration_ppm) AS keptPpm
       OPTIONAL MATCH (:Material {id: $mid})-[c2:CONTAINS_SUBSTANCE]->(s)
       WITH tpl, s, keptPpm, max(c2.concentration_ppm) AS oldPpm
       WITH tpl, s,
            CASE WHEN s.id = $pid THEN coalesce(keptPpm, 500000.0)
                 ELSE keptPpm END AS ppm
       WITH tpl, apoc.map.clean({
         sub_id: s.id, sub_name: s.name, cls: 'Substance',
         has_perf: CASE WHEN s.has_perfluorinated_moiety IS NULL THEN NULL ELSE toString(s.has_perfluorinated_moiety) END,
         is_polymer: CASE WHEN s.is_polymer IS NULL THEN NULL ELSE toString(s.is_polymer) END,
         ppm: CASE WHEN ppm IS NULL THEN NULL ELSE toString(ppm) END
       }, [], [NULL, '']) AS row
       RETURN n20s.graph.projectTemplate($g, tpl, row, 'replace') AS projected`,
      { g, mid: materialId, pid: proposedSubstanceId }, { tag: 'reasoning' },
    )
    for (const name of ontologies) {
      await runQuery(`MATCH (o:Ontology {name: $name}) RETURN n20s.graph.addTurtle($g, o.turtle, 'append') AS added`, { g, name }, { tag: 'reasoning' })
    }
    await runQuery(`MATCH (sh:SHACLRules {name: $name}) RETURN n20s.graph.addTurtle($g, sh.turtle, 'append') AS added`, { g, name: cfg.shacl }, { tag: 'reasoning' })
    const raw = await reasoning.validate(g, cfg.profile)
    const flagged = raw.map((v) => iriToSubId(v.focusNode)).filter(Boolean)
    const hits = new Set(flagged)
    let blocking: ComplianceViolation[] = []
    let explain: ExplainStep[] = []
    if (hits.has(proposedSubstanceId)) {
      const rows = await runQuery<BackMapRow>(`
        MATCH (s:Substance {id: $pid})
        RETURN s.id AS substanceId, s.name AS substanceName, coalesce(s.cas,'') AS cas,
               s.has_perfluorinated_moiety AS hasPerf, 0.0 AS ppm, [] AS materials, [] AS parts, [] AS customerRequests`,
        { pid: proposedSubstanceId })
      blocking = rows.map((r) => ({ substanceId: r.substanceId, substanceName: r.substanceName, cas: r.cas, ppm: 0, message: 'Proposed substance is restricted under ' + cfg.regName, materials: [], parts: [], customerRequests: [] }))
      try { explain = await reasoning.explain(g, SUB_PREFIX + proposedSubstanceId, RDF_TYPE, cfg.classIri, cfg.profile) } catch { /* best-effort */ }
    }
    await reasoning.drop(g)
    return { proposal: `${materialId} → ${proposedSubstanceId}`, allowed: !hits.has(proposedSubstanceId), regime, blocking, explain }
  })
}

// ---------- Cargo viewer ----------
export interface CargoItem { kind: 'Ontology' | 'SHACLRules' | 'Template'; name: string; body: string }
export async function getCargo(): Promise<CargoItem[]> {
  const rows = await runQuery<{ kind: any; name: string; body: string }>(`
    MATCH (o:Ontology)   RETURN 'Ontology'   AS kind, o.name AS name, o.turtle   AS body
    UNION ALL
    MATCH (s:SHACLRules) RETURN 'SHACLRules' AS kind, s.name AS name, s.turtle   AS body
    UNION ALL
    MATCH (t:Template)   RETURN 'Template'   AS kind, t.name AS name, t.template AS body`)
  return rows as CargoItem[]
}

// ---------- Regulatory Blast Radius (from a verdict) ----------
export async function regulatoryBlastGraph(substanceId: string): Promise<GraphData> {
  return withGroup('regulatory_blast', () =>
    runGraph(
      `MATCH (s:Substance {id: $sid})<-[cs:CONTAINS_SUBSTANCE]-(m:Material)<-[mo:MADE_OF]-(p:Part)
       OPTIONAL MATCH path_up = (prod:Product)-[:CONTAINS*1..4]->(p)
       OPTIONAL MATCH trace = (cr:CustomerRequest)-[:SATISFIES]->(:Requirement)-[:IMPLEMENTED_BY]->(:Design)-[:REALIZED_BY]->(p)
       RETURN s, cs, m, mo, p, path_up, trace`,
      { sid: substanceId }))
}

export interface BlastSummary { materials: number; parts: number; assemblies: number; designs: number; requirements: number; customerRequests: number }
export async function regulatoryBlastSummary(substanceId: string): Promise<BlastSummary> {
  const r = await runQuery<BlastSummary>(
    `MATCH (s:Substance {id: $sid})<-[:CONTAINS_SUBSTANCE]-(m:Material)<-[:MADE_OF]-(p:Part)
     OPTIONAL MATCH (a:Assembly)-[:CONTAINS*1..4]->(p)
     OPTIONAL MATCH (d:Design)-[:REALIZED_BY]->(p)
     OPTIONAL MATCH (q:Requirement)-[:IMPLEMENTED_BY]->(d)
     OPTIONAL MATCH (cr:CustomerRequest)-[:SATISFIES]->(q)
     RETURN count(DISTINCT m) AS materials, count(DISTINCT p) AS parts, count(DISTINCT a) AS assemblies,
            count(DISTINCT d) AS designs, count(DISTINCT q) AS requirements, count(DISTINCT cr) AS customerRequests`,
    { sid: substanceId })
  return r[0] || { materials: 0, parts: 0, assemblies: 0, designs: 0, requirements: 0, customerRequests: 0 }
}

// ---------- Panopticon (pure Cypher) ----------
export interface Kpis { products: number; assemblies: number; parts: number; materials: number; substances: number; catalog: number; customerRequests: number; failedTests: number }
export async function getKpis(): Promise<Kpis> {
  const r = await runQuery<Kpis>(`
    RETURN count { (:Product) } AS products, count { (:Assembly) } AS assemblies,
           count { (:Part) } AS parts, count { (:Material) } AS materials,
           count { (s:Substance) WHERE s.catalog = false } AS substances,
           count { (s:Substance) WHERE s.catalog = true } AS catalog,
           count { (:CustomerRequest) } AS customerRequests,
           count { (t:TestCase) WHERE t.status = 'Failed' } AS failedTests`)
  return r[0]
}

export interface ScopeOption { id: string; label: string }
export async function listScopes(): Promise<ScopeOption[]> {
  const prods = await runQuery<{ id: string; name: string }>(`MATCH (p:Product) RETURN p.id AS id, p.name AS name ORDER BY p.id`)
  return [{ id: 'all', label: 'Whole portfolio (all programs)' }, ...prods.map((p) => ({ id: p.id, label: p.name }))]
}
export async function fullBomGraph(): Promise<GraphData> {
  return withGroup('panopticon', () =>
    runGraph(`
      MATCH (prod:Product)-[c1:CONTAINS]->(a:Assembly)
      OPTIONAL MATCH (a)-[c2:CONTAINS]->(p:Part)
      OPTIONAL MATCH (p)-[mo:MADE_OF]->(m:Material)
      OPTIONAL MATCH (m)-[cs:CONTAINS_SUBSTANCE]->(s:Substance)
      RETURN prod, c1, a, c2, p, mo, m, cs, s`))
}
export async function listCustomerRequests(): Promise<{ id: string; description: string }[]> {
  return runQuery(`MATCH (c:CustomerRequest) RETURN c.id AS id, c.description AS description ORDER BY c.id`)
}
export async function customerRequestGraph(crId: string): Promise<GraphData> {
  return withGroup('panopticon', () =>
    runGraph(
      `MATCH (cr:CustomerRequest {id: $crId})-[sat:SATISFIES]->(q:Requirement)-[imp:IMPLEMENTED_BY]->(d:Design)
       OPTIONAL MATCH (d)-[rb:REALIZED_BY]->(t)
       OPTIONAL MATCH (t)-[mo:MADE_OF]->(m:Material)-[cs:CONTAINS_SUBSTANCE]->(s:Substance)
       RETURN cr, sat, q, imp, d, rb, t, mo, m, cs, s`,
      { crId }))
}

// ---------- Root Cause (pure Cypher) ----------
export interface FailingTest { id: string; name: string; status: string }
export async function listTests(): Promise<FailingTest[]> {
  return runQuery(`MATCH (t:TestCase) RETURN t.id AS id, t.name AS name, t.status AS status ORDER BY t.status, t.id`)
}
export async function rootCauseGraph(testId: string): Promise<GraphData> {
  return withGroup('root_cause', () =>
    runGraph(
      `MATCH (t:TestCase {id: $testId})-[v:VALIDATES]->(target)
       OPTIONAL MATCH (target)-[mo:MADE_OF]->(m:Material)-[cs:CONTAINS_SUBSTANCE]->(s:Substance)
       OPTIONAL MATCH (d:Design)-[rb:REALIZED_BY]->(target)
       OPTIONAL MATCH (q:Requirement)-[imp:IMPLEMENTED_BY]->(d)
       OPTIONAL MATCH (cr:CustomerRequest)-[sat:SATISFIES]->(q)
       RETURN t, v, target, mo, m, cs, s, d, rb, q, imp, cr, sat`,
      { testId }))
}
export interface RootCauseSummary { test: string; status: string; target: string; substances: string[]; customerRequests: string[] }
export async function rootCauseSummary(testId: string): Promise<RootCauseSummary | null> {
  const r = await runQuery<RootCauseSummary>(
    `MATCH (t:TestCase {id: $testId})-[:VALIDATES]->(target)
     OPTIONAL MATCH (target)-[:MADE_OF]->(:Material)-[:CONTAINS_SUBSTANCE]->(s:Substance)
     OPTIONAL MATCH (d:Design)-[:REALIZED_BY]->(target)<-[:REALIZED_BY]-(d2:Design)
     OPTIONAL MATCH (cr:CustomerRequest)-[:SATISFIES]->(:Requirement)-[:IMPLEMENTED_BY]->(d)
     RETURN t.name AS test, t.status AS status, coalesce(target.name, target.id) AS target,
            collect(DISTINCT s.name) AS substances, collect(DISTINCT cr.description) AS customerRequests`,
    { testId })
  return r[0] || null
}

// ---------- Assistant read-only guard ----------
export async function runCypherRO(cypher: string): Promise<any[]> {
  if (/\b(CREATE|MERGE|DELETE|SET|REMOVE|DETACH|DROP|LOAD\s+CSV|CALL\s+\{[^}]*(CREATE|MERGE|DELETE|SET)\b)/i.test(cypher)) {
    throw new Error('Write operations are blocked in the assistant (read-only).')
  }
  return runQuery(cypher)
}
