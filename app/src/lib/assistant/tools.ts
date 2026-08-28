// Assistant tools: each maps to a typed query function; the guardrail tool gates any
// proposed material substitution through the n20s compliance check before the model
// is allowed to recommend it.
import { withGroup } from '../neo4j.ts'
import {
  runComplianceCheck, checkSubstitution, listCustomerRequests, regulatoryBlastSummary, runCypherRO,
  type Regime, type PfasDef,
} from '../queries.ts'
import type { ToolDef } from './providers.ts'

export const SYSTEM_PROMPT = `You are the compliance co-pilot for an automotive body-in-white (BIW) engineering graph in Neo4j.

The graph: (Product)-[:CONTAINS]->(Assembly)-[:CONTAINS]->(Part)-[:MADE_OF]->(Material)-[:CONTAINS_SUBSTANCE]->(Substance). Traceability spine: (CustomerRequest)-[:SATISFIES]->(Requirement)-[:IMPLEMENTED_BY]->(Design)-[:REALIZED_BY]->(Part). Substances carry structural features (has_perfluorinated_moiety, is_polymer) and CAS numbers.

Three regulatory regimes run as ontology + SHACL cargo over this graph via the n20s reasoner: RoHS (named list + ppm), REACH SVHC (candidate list), PFAS (structural class; OECD-broad vs state-narrow definitions).

HARD RULES:
- Compliance verdicts come ONLY from the compliance_check tool. Never assert a verdict from memory.
- Before you recommend ANY material substitution, you MUST call propose_substitution and report its result. If it returns allowed=false, you must NOT recommend it; explain the block using the returned justification (the SHACL message and the derivation).
- Cite substance names, CAS numbers, and customer request ids from tool output. Be concise and executive.
- Do not invent CAS numbers or ppm values.`

export const TOOLS: ToolDef[] = [
  {
    name: 'compliance_check',
    description: 'Run a live compliance check for a regime. Returns verdict + violating substances traced to customer requests.',
    parameters: { properties: { regime: { type: 'string', enum: ['RoHS', 'REACH', 'PFAS'], description: 'which regulation' }, pfas_def: { type: 'string', enum: ['oecd', 'state'], description: 'PFAS definition (PFAS only)' }, apply_svhc_axiom: { type: 'boolean', description: 'REACH only: include the new 2026 SVHC axiom' } }, required: ['regime'] },
  },
  {
    name: 'propose_substitution',
    description: 'GUARDRAIL. Evaluate a proposed material substitution against the ontology BEFORE recommending it. Returns allowed=true/false with justification.',
    parameters: { properties: { material_id: { type: 'string', description: 'e.g. M_ECOAT, M_FKM' }, proposed_substance_id: { type: 'string', description: 'e.g. S_PTFE, S_EPDM, S_EPOXY' }, regime: { type: 'string', enum: ['RoHS', 'REACH', 'PFAS'], description: 'regime to gate against (default PFAS)' } }, required: ['material_id', 'proposed_substance_id'] },
  },
  { name: 'list_customer_requests', description: 'List all customer requests (commitments).', parameters: { properties: {} } },
  { name: 'list_substances', description: 'List substances with CAS and structural features.', parameters: { properties: {} } },
  { name: 'blast_radius', description: 'Downstream impact counts for a flagged substance id.', parameters: { properties: { substance_id: { type: 'string' } }, required: ['substance_id'] } },
  { name: 'run_cypher', description: 'Run a READ-ONLY Cypher query against the graph.', parameters: { properties: { cypher: { type: 'string' } }, required: ['cypher'] } },
]

export async function execTool(name: string, args: Record<string, any>): Promise<any> {
  return withGroup(`assistant:${name}`, async () => {
    switch (name) {
      case 'compliance_check': {
        const r = await runComplianceCheck({ regime: args.regime as Regime, pfasDef: (args.pfas_def as PfasDef) || 'oecd', includeSvhcAxiom: !!args.apply_svhc_axiom })
        return { verdict: r.verdict, regime: r.regName, threshold: r.threshold, profile: r.profile, violations: r.violations.map((v) => ({ substance: v.substanceName, cas: v.cas, ppm: Math.round(v.ppm), parts: v.parts.map((p) => p.name), customer_requests: v.customerRequests.map((c) => c.id + ': ' + c.description), resolved_via: v.resolvedVia })) }
      }
      case 'propose_substitution': {
        const v = await checkSubstitution(args.material_id, args.proposed_substance_id, (args.regime as Regime) || 'PFAS')
        return { proposal: v.proposal, allowed: v.allowed, gated_regime: v.regime, justification: v.allowed ? 'No restricted classification inferred; substitution permitted.' : (v.blocking[0]?.message || 'Proposed substance is restricted.'), derivation: v.explain.map((s) => `[${s.kind}] ${short(s.subject)} ${short(s.predicate)} ${short(String(s.object))}`) }
      }
      case 'list_customer_requests': return await listCustomerRequests()
      case 'list_substances': return (await runCypherRO('MATCH (s:Substance) RETURN s.id AS id, s.name AS name, s.cas AS cas, s.has_perfluorinated_moiety AS perfluorinated, s.is_polymer AS polymer ORDER BY s.id'))
      case 'blast_radius': return await regulatoryBlastSummary(args.substance_id)
      case 'run_cypher': return (await runCypherRO(args.cypher)).slice(0, 40)
      default: return { error: `unknown tool ${name}` }
    }
  })
}

const short = (iri: string) => (iri || '').split(/[#/]/).pop() || iri
