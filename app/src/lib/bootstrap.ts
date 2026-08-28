// ============================================================
// In-app bootstrap + reset. Ingestion is triggered from within the app (no external
// seed script): DETACH DELETE -> constraints -> nodes/rels -> regulatory cargo.
// Everything runs through runQuery under withGroup('bootstrap') so the whole load is
// visible, replayable Cypher in the Query Audit Drawer. Resettable at any time.
//
// Two vehicle programs share one platform:
//   - PRD_EU: the current chemistry (FKM seal, PTFE fastener, Sn-Pb connector, PFAS e-coat)
//   - PRD_NA: a PFAS/RoHS-clean variant (silicone seal, zinc fastener, lead-free, clean e-coat)
// A large out-of-BOM reference catalog makes "scope with Cypher, reason with RDF" real:
// the check scopes to a product's perimeter, not the whole substance table.
// ============================================================
import { runQuery, withGroup, DATABASE } from './neo4j.ts'

import ontologyBase from '../data/ontology-base.ttl?raw'
import ontologyRohs from '../data/ontology-rohs.ttl?raw'
import shaclRohs from '../data/shacl-rohs.ttl?raw'
import ontologyReach from '../data/ontology-reach.ttl?raw'
import reachNewAxiom from '../data/reach-svhc-newaxiom.ttl?raw'
import shaclReach from '../data/shacl-reach.ttl?raw'
import ontologyPfasOecd from '../data/ontology-pfas-oecd.ttl?raw'
import ontologyPfasState from '../data/ontology-pfas-state.ttl?raw'
import shaclPfas from '../data/shacl-pfas.ttl?raw'
import sameAsSuppliers from '../data/sameas-suppliers.ttl?raw'
import templateSubstance from '../data/template-substance.json?raw'

// ---------- Substances (structural-feature annotations live here) ----------
const SUBSTANCES = [
  { id: 'S_LEAD', name: 'Lead', cas: '7439-92-1', ec: '231-100-4', has_perf: false, is_polymer: false },
  { id: 'S_TIN', name: 'Tin', cas: '7440-31-5', ec: '231-141-8', has_perf: false, is_polymer: false },
  { id: 'S_PTFE', name: 'Polytetrafluoroethylene (PTFE)', cas: '9002-84-0', ec: '', has_perf: true, is_polymer: true },
  // Canonical CAS substance for FKM — carries the features, NOT in any BOM.
  { id: 'S_FKM', name: 'Fluoroelastomer FKM (canonical, CAS)', cas: '9011-17-0', ec: '', has_perf: true, is_polymer: true },
  // Supplier trade name in the BOM — no structural data; resolves via owl:sameAs -> S_FKM.
  { id: 'S_VITON_A', name: 'Viton A-200 (supplier trade name)', cas: '', ec: '', has_perf: null, is_polymer: null },
  { id: 'S_62FTS', name: '6:2 Fluorotelomer sulfonate', cas: '27619-97-2', ec: '248-580-6', has_perf: true, is_polymer: false },
  { id: 'S_PFBS', name: 'Perfluorobutane sulfonic acid (PFBS)', cas: '375-73-5', ec: '206-793-1', has_perf: true, is_polymer: false },
  { id: 'S_EPDM', name: 'EPDM elastomer', cas: '25038-36-2', ec: '', has_perf: false, is_polymer: true },
  { id: 'S_EPOXY', name: 'Epoxy resin (DGEBA)', cas: '25068-38-6', ec: '500-033-5', has_perf: false, is_polymer: true },
  { id: 'S_CB', name: 'Carbon black', cas: '1333-86-4', ec: '215-609-9', has_perf: false, is_polymer: false },
  // NA-program (clean) chemistry
  { id: 'S_SILICONE', name: 'Silicone rubber (PDMS)', cas: '63148-62-9', ec: '', has_perf: false, is_polymer: true },
  { id: 'S_ZINC', name: 'Zinc (flake coating)', cas: '7440-66-6', ec: '231-175-3', has_perf: false, is_polymer: false },
]

const MATERIALS = [
  { id: 'M_BORON_STEEL', name: '22MnB5 hot-formed boron steel', mat_class: 'Steel' },
  { id: 'M_HSLA', name: 'HSLA 340 steel', mat_class: 'Steel' },
  { id: 'M_MILD_STEEL', name: 'Mild steel DC04', mat_class: 'Steel' },
  { id: 'M_FKM', name: 'FKM fluoroelastomer seal compound', mat_class: 'Fluoroelastomer' },
  { id: 'M_PTFE_COAT', name: 'PTFE anti-friction coating', mat_class: 'Fluoropolymer' },
  { id: 'M_ECOAT', name: 'Cathodic e-coat / paint layer', mat_class: 'Coating' },
  { id: 'M_EPDM', name: 'EPDM sealant', mat_class: 'Elastomer' },
  { id: 'M_SOLDER_LEGACY', name: 'Legacy Sn-Pb connector solder', mat_class: 'Solder' },
  { id: 'M_EPOXY', name: 'Structural epoxy adhesive', mat_class: 'Adhesive' },
  // NA-program (clean) materials
  { id: 'M_SILICONE', name: 'Silicone seal compound', mat_class: 'Elastomer' },
  { id: 'M_ZINC_COAT', name: 'Zinc-flake fastener coating', mat_class: 'Coating' },
  { id: 'M_SOLDER_LEADFREE', name: 'Lead-free SAC305 solder', mat_class: 'Solder' },
  { id: 'M_ECOAT_CLEAN', name: 'PFAS-free e-coat / paint layer', mat_class: 'Coating' },
]

const CONTAINS_SUBSTANCE = [
  { m: 'M_BORON_STEEL', s: 'S_CB', ppm: 2000 },
  { m: 'M_HSLA', s: 'S_CB', ppm: 1500 },
  { m: 'M_MILD_STEEL', s: 'S_CB', ppm: 1000 },
  { m: 'M_FKM', s: 'S_VITON_A', ppm: 850000 },
  { m: 'M_FKM', s: 'S_CB', ppm: 30000 },
  { m: 'M_PTFE_COAT', s: 'S_PTFE', ppm: 970000 },
  { m: 'M_ECOAT', s: 'S_62FTS', ppm: 600 },
  { m: 'M_ECOAT', s: 'S_PFBS', ppm: 1500 },
  { m: 'M_ECOAT', s: 'S_EPOXY', ppm: 400000 },
  { m: 'M_EPDM', s: 'S_EPDM', ppm: 700000 },
  { m: 'M_EPDM', s: 'S_CB', ppm: 90000 },
  { m: 'M_SOLDER_LEGACY', s: 'S_LEAD', ppm: 3500 },
  { m: 'M_SOLDER_LEGACY', s: 'S_TIN', ppm: 600000 },
  { m: 'M_EPOXY', s: 'S_EPOXY', ppm: 900000 },
  // NA-program (clean)
  { m: 'M_SILICONE', s: 'S_SILICONE', ppm: 800000 },
  { m: 'M_SILICONE', s: 'S_CB', ppm: 40000 },
  { m: 'M_ZINC_COAT', s: 'S_ZINC', ppm: 950000 },
  { m: 'M_SOLDER_LEADFREE', s: 'S_TIN', ppm: 960000 },
  { m: 'M_ECOAT_CLEAN', s: 'S_EPOXY', ppm: 450000 },
]

const PARTS = [
  { id: 'P_BPILLAR', name: 'B-pillar reinforcement', m: 'M_BORON_STEEL' },
  { id: 'P_ROCKER', name: 'Rocker panel', m: 'M_HSLA' },
  { id: 'P_FLOORPAN', name: 'Floor pan', m: 'M_MILD_STEEL' },
  { id: 'P_DOOR_SEAL', name: 'Door seal (EU)', m: 'M_FKM' },
  { id: 'P_WINDOW_SEAL', name: 'Window encapsulation seal (EU)', m: 'M_FKM' },
  { id: 'P_HOOD_SEAL', name: 'Hood seal', m: 'M_EPDM' },
  { id: 'P_FASTENER', name: 'Coated chassis fastener (EU)', m: 'M_PTFE_COAT' },
  { id: 'P_ECOAT_LAYER', name: 'E-coat surface layer (EU)', m: 'M_ECOAT' },
  { id: 'P_GND_CONNECTOR', name: 'Grounding connector (EU)', m: 'M_SOLDER_LEGACY' },
  { id: 'P_ADHESIVE', name: 'Structural bond line', m: 'M_EPOXY' },
  // NA-program (clean) parts
  { id: 'P_DOOR_SEAL_NA', name: 'Door seal (NA)', m: 'M_SILICONE' },
  { id: 'P_FASTENER_NA', name: 'Coated chassis fastener (NA)', m: 'M_ZINC_COAT' },
  { id: 'P_GND_CONNECTOR_NA', name: 'Grounding connector (NA)', m: 'M_SOLDER_LEADFREE' },
  { id: 'P_ECOAT_LAYER_NA', name: 'E-coat surface layer (NA)', m: 'M_ECOAT_CLEAN' },
]

const ASSEMBLIES = [
  { id: 'A_BODYSIDE', name: 'Body-side outer assembly', parts: ['P_BPILLAR', 'P_ROCKER'] },
  { id: 'A_FLOOR', name: 'Floor assembly', parts: ['P_FLOORPAN', 'P_ADHESIVE'] },
  { id: 'A_SEALING', name: 'Sealing system (EU)', parts: ['P_DOOR_SEAL', 'P_WINDOW_SEAL', 'P_HOOD_SEAL'] },
  { id: 'A_FASTENING', name: 'Fastening system (EU)', parts: ['P_FASTENER', 'P_GND_CONNECTOR'] },
  { id: 'A_SURFACE', name: 'Surface treatment / e-coat (EU)', parts: ['P_ECOAT_LAYER'] },
  { id: 'A_SEALING_NA', name: 'Sealing system (NA)', parts: ['P_DOOR_SEAL_NA', 'P_HOOD_SEAL'] },
  { id: 'A_FASTENING_NA', name: 'Fastening system (NA)', parts: ['P_FASTENER_NA', 'P_GND_CONNECTOR_NA'] },
  { id: 'A_SURFACE_NA', name: 'Surface treatment / e-coat (NA)', parts: ['P_ECOAT_LAYER_NA'] },
]

const PROGRAMS = [
  { id: 'PRD_EU', name: 'X1 Body-in-White — EU program', assemblies: ['A_BODYSIDE', 'A_FLOOR', 'A_SEALING', 'A_FASTENING', 'A_SURFACE'] },
  { id: 'PRD_NA', name: 'X1 Body-in-White — North America program', assemblies: ['A_BODYSIDE', 'A_FLOOR', 'A_SEALING_NA', 'A_FASTENING_NA', 'A_SURFACE_NA'] },
]

const CUSTOMER_REQUESTS = [
  { id: 'CR_EU_REACH', description: 'EU market access — full REACH/SVHC conformity across all sealing, coating and trim parts', source: 'SFDC' },
  { id: 'CR_US_PFAS', description: 'US state programs — PFAS-free surfaces and coatings for model year 2026', source: 'SFDC' },
  { id: 'CR_ELEC_ROHS', description: 'Electrical subsystems delivered RoHS-compliant', source: 'SFDC' },
  { id: 'CR_SEAL_DUR', description: 'Door and window seal durability warranty: 15 years', source: 'SFDC' },
  { id: 'CR_CORROSION', description: 'Body corrosion perforation warranty: 12 years', source: 'SFDC' },
]

// (Product)-[:FULFILLS]->(CustomerRequest) — commitments per program.
const PROGRAM_CR = [
  { p: 'PRD_EU', cr: 'CR_EU_REACH' }, { p: 'PRD_EU', cr: 'CR_ELEC_ROHS' }, { p: 'PRD_EU', cr: 'CR_SEAL_DUR' }, { p: 'PRD_EU', cr: 'CR_CORROSION' },
  { p: 'PRD_NA', cr: 'CR_US_PFAS' }, { p: 'PRD_NA', cr: 'CR_ELEC_ROHS' }, { p: 'PRD_NA', cr: 'CR_SEAL_DUR' }, { p: 'PRD_NA', cr: 'CR_CORROSION' },
]

const REQUIREMENTS = [
  { id: 'REQ_SEAL_MAT', name: 'Sealing-system material compliance', source: 'DOORS' },
  { id: 'REQ_COATING', name: 'Surface-coating chemistry compliance', source: 'DOORS' },
  { id: 'REQ_FASTEN', name: 'Fastener coating & corrosion', source: 'DOORS' },
  { id: 'REQ_ELEC', name: 'Electrical connector materials', source: 'DOORS' },
  { id: 'REQ_CRASH', name: 'B-pillar crash performance', source: 'DOORS' },
]

const SATISFIES = [
  { cr: 'CR_EU_REACH', req: 'REQ_SEAL_MAT' }, { cr: 'CR_EU_REACH', req: 'REQ_COATING' },
  { cr: 'CR_US_PFAS', req: 'REQ_COATING' }, { cr: 'CR_US_PFAS', req: 'REQ_FASTEN' }, { cr: 'CR_US_PFAS', req: 'REQ_SEAL_MAT' },
  { cr: 'CR_ELEC_ROHS', req: 'REQ_ELEC' }, { cr: 'CR_SEAL_DUR', req: 'REQ_SEAL_MAT' }, { cr: 'CR_CORROSION', req: 'REQ_COATING' },
]

const DESIGNS = [
  { id: 'DES_SEAL', name: 'Door/window seal design (EU)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ECOAT', name: 'E-coat / paint process design (EU)', status: 'In Progress', source: 'Teamcenter' },
  { id: 'DES_FASTEN', name: 'Coated fastener design (EU)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ELEC', name: 'Grounding connector design (EU)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_BPILLAR', name: 'Hot-formed B-pillar', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_FLOOR', name: 'Floor structure design', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_SEAL_NA', name: 'Seal design (NA)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ECOAT_NA', name: 'E-coat design (NA)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_FASTEN_NA', name: 'Fastener design (NA)', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ELEC_NA', name: 'Grounding connector design (NA)', status: 'Complete', source: 'Teamcenter' },
]

const IMPLEMENTED_BY = [
  { req: 'REQ_SEAL_MAT', des: 'DES_SEAL' }, { req: 'REQ_COATING', des: 'DES_ECOAT' },
  { req: 'REQ_FASTEN', des: 'DES_FASTEN' }, { req: 'REQ_ELEC', des: 'DES_ELEC' }, { req: 'REQ_CRASH', des: 'DES_BPILLAR' },
  { req: 'REQ_SEAL_MAT', des: 'DES_SEAL_NA' }, { req: 'REQ_COATING', des: 'DES_ECOAT_NA' },
  { req: 'REQ_FASTEN', des: 'DES_FASTEN_NA' }, { req: 'REQ_ELEC', des: 'DES_ELEC_NA' },
]

const REALIZED_BY = [
  { des: 'DES_SEAL', target: 'P_DOOR_SEAL' }, { des: 'DES_SEAL', target: 'P_WINDOW_SEAL' },
  { des: 'DES_ECOAT', target: 'P_ECOAT_LAYER' }, { des: 'DES_FASTEN', target: 'P_FASTENER' },
  { des: 'DES_ELEC', target: 'P_GND_CONNECTOR' }, { des: 'DES_BPILLAR', target: 'P_BPILLAR' },
  { des: 'DES_FLOOR', target: 'P_FLOORPAN' }, { des: 'DES_FLOOR', target: 'P_ADHESIVE' },
  { des: 'DES_SEAL_NA', target: 'P_DOOR_SEAL_NA' }, { des: 'DES_ECOAT_NA', target: 'P_ECOAT_LAYER_NA' },
  { des: 'DES_FASTEN_NA', target: 'P_FASTENER_NA' }, { des: 'DES_ELEC_NA', target: 'P_GND_CONNECTOR_NA' },
]

const TEST_CASES = [
  { id: 'TC_ROHS_XRF', name: 'RoHS XRF screening', status: 'Failed', target: 'P_GND_CONNECTOR' },
  { id: 'TC_REACH_SCAN', name: 'REACH SVHC declaration scan', status: 'In Progress', target: 'P_ECOAT_LAYER' },
  { id: 'TC_PFAS_SCREEN', name: 'PFAS total-fluorine screen', status: 'Failed', target: 'P_DOOR_SEAL' },
  { id: 'TC_SEAL_DUR', name: 'Seal durability (15yr accelerated)', status: 'Passed', target: 'P_DOOR_SEAL' },
]

const ENGINEERING_CHANGES = [
  { id: 'ECO_LEADFREE', name: 'Lead-free connector solder', status: 'Proposed', affects: ['P_GND_CONNECTOR', 'M_SOLDER_LEGACY'] },
  { id: 'ECO_ECOAT_REFORMULATE', name: 'PFAS-free e-coat reformulation', status: 'Proposed', affects: ['M_ECOAT', 'DES_ECOAT'] },
  { id: 'ECO_SEAL_ALT', name: 'Non-fluoro seal evaluation', status: 'Open', affects: ['M_FKM', 'DES_SEAL'] },
]

// Supplier trade name / EC number -> canonical CAS substance (used by scoping to pull the
// canonical into the RDF perimeter; the reasoning layer aligns them via owl:sameAs).
const ALIASES = [{ alias: 'S_VITON_A', canon: 'S_FKM' }]

const CARGO_ONTOLOGY = [
  { name: 'base', uri: 'https://mfg.example/ontology/base', turtle: ontologyBase },
  { name: 'rohs', uri: 'https://mfg.example/ontology/rohs', turtle: ontologyRohs },
  { name: 'reach', uri: 'https://mfg.example/ontology/reach', turtle: ontologyReach },
  { name: 'pfas_oecd', uri: 'https://mfg.example/ontology/pfas-oecd', turtle: ontologyPfasOecd },
  { name: 'pfas_state', uri: 'https://mfg.example/ontology/pfas-state', turtle: ontologyPfasState },
  { name: 'sameas', uri: 'https://mfg.example/ontology/sameas', turtle: sameAsSuppliers },
  { name: 'reach_svhc_pending', uri: 'https://mfg.example/ontology/reach-pending', turtle: reachNewAxiom },
]
const CARGO_SHACL = [
  { name: 'rohs', uri: 'https://mfg.example/shacl/rohs', turtle: shaclRohs },
  { name: 'reach', uri: 'https://mfg.example/shacl/reach', turtle: shaclReach },
  { name: 'pfas', uri: 'https://mfg.example/shacl/pfas', turtle: shaclPfas },
]
const CARGO_TEMPLATE = [{ name: 'substance', uri: 'https://mfg.example/template/substance', template: templateSubstance }]

export interface BootstrapStep { label: string; status: 'run' | 'ok' | 'err'; detail?: string }

export async function bootstrapDatabase(onStep?: (s: BootstrapStep) => void): Promise<void> {
  const step = async (label: string, fn: () => Promise<unknown>) => {
    onStep?.({ label, status: 'run' })
    try { await fn(); onStep?.({ label, status: 'ok' }) }
    catch (e: any) { onStep?.({ label, status: 'err', detail: e?.message || String(e) }); throw e }
  }
  const q = (cypher: string, params: Record<string, unknown> = {}) => runQuery(cypher, params, { tag: 'bootstrap' })

  await withGroup('bootstrap', async () => {
    await step('Clear database', () => q('MATCH (n) DETACH DELETE n'))

    await step('Create uniqueness constraints', async () => {
      for (const l of ['Product', 'Assembly', 'Part', 'Material', 'Substance', 'CustomerRequest', 'Requirement', 'Design', 'TestCase', 'EngineeringChange']) {
        await q(`CREATE CONSTRAINT ${l.toLowerCase()}_id IF NOT EXISTS FOR (n:${l}) REQUIRE n.id IS UNIQUE`)
      }
    })

    await step('Load substances (with structural features)', () =>
      q(`UNWIND $rows AS r MERGE (s:Substance {id: r.id})
         SET s.name = r.name, s.cas = r.cas, s.ec_number = r.ec,
             s.has_perfluorinated_moiety = r.has_perf, s.is_polymer = r.is_polymer, s.catalog = false`, { rows: SUBSTANCES }))

    await step('Load reference substance catalog (out-of-BOM)', () =>
      // A large shared reference/supplier catalog. None of these are in any product BOM,
      // so the compliance check must SCOPE with Cypher to the actual perimeter, not the table.
      q(`UNWIND range(1, 250) AS i
         MERGE (s:Substance {id: 'S_CAT_' + i})
         SET s.name = 'Reference substance ' + i,
             s.cas = toString(1000 + i) + '-' + toString(10 + i % 80) + '-' + toString(i % 10),
             s.has_perfluorinated_moiety = (i % 7 = 0), s.is_polymer = (i % 3 = 0), s.catalog = true`))

    await step('Load substance aliases (ALIAS_OF -> canonical)', () =>
      q(`UNWIND $rows AS r MATCH (a:Substance {id: r.alias}), (c:Substance {id: r.canon}) MERGE (a)-[:ALIAS_OF]->(c)`, { rows: ALIASES }))

    await step('Load materials', () =>
      q(`UNWIND $rows AS r MERGE (m:Material {id: r.id}) SET m.name = r.name, m.mat_class = r.mat_class`, { rows: MATERIALS }))

    await step('Load parts + MADE_OF', () =>
      q(`UNWIND $rows AS r MERGE (p:Part {id: r.id}) SET p.name = r.name
         WITH p, r MATCH (m:Material {id: r.m}) MERGE (p)-[:MADE_OF]->(m)`, { rows: PARTS }))

    await step('Load Material-[:CONTAINS_SUBSTANCE]->Substance', () =>
      q(`UNWIND $rows AS r MATCH (m:Material {id: r.m}), (s:Substance {id: r.s})
         MERGE (m)-[c:CONTAINS_SUBSTANCE]->(s) SET c.concentration_ppm = toFloat(r.ppm)`, { rows: CONTAINS_SUBSTANCE }))

    await step('Load assemblies', async () => {
      await q(`UNWIND $rows AS r MERGE (a:Assembly {id: r.id}) SET a.name = r.name`, { rows: ASSEMBLIES })
      await q(`UNWIND $rows AS r UNWIND r.parts AS pid MATCH (a:Assembly {id: r.id}), (p:Part {id: pid}) MERGE (a)-[:CONTAINS]->(p)`, { rows: ASSEMBLIES })
    })

    await step('Load programs (Product BOMs)', async () => {
      await q(`UNWIND $rows AS r MERGE (pr:Product {id: r.id}) SET pr.name = r.name`, { rows: PROGRAMS })
      await q(`UNWIND $rows AS r UNWIND r.assemblies AS aid MATCH (pr:Product {id: r.id}), (a:Assembly {id: aid}) MERGE (pr)-[:CONTAINS]->(a)`, { rows: PROGRAMS })
    })

    await step('Load traceability spine (CR/REQ/DES/TC)', async () => {
      await q(`UNWIND $rows AS r MERGE (c:CustomerRequest {id: r.id}) SET c.description = r.description, c.source = r.source`, { rows: CUSTOMER_REQUESTS })
      await q(`UNWIND $rows AS r MERGE (x:Requirement {id: r.id}) SET x.name = r.name, x.source = r.source`, { rows: REQUIREMENTS })
      await q(`UNWIND $rows AS r MERGE (d:Design {id: r.id}) SET d.name = r.name, d.status = r.status, d.source = r.source`, { rows: DESIGNS })
      await q(`UNWIND $rows AS r MATCH (c:CustomerRequest {id: r.cr}), (x:Requirement {id: r.req}) MERGE (c)-[:SATISFIES]->(x)`, { rows: SATISFIES })
      await q(`UNWIND $rows AS r MATCH (x:Requirement {id: r.req}), (d:Design {id: r.des}) MERGE (x)-[:IMPLEMENTED_BY]->(d)`, { rows: IMPLEMENTED_BY })
      await q(`UNWIND $rows AS r MATCH (d:Design {id: r.des}), (t {id: r.target}) MERGE (d)-[:REALIZED_BY]->(t)`, { rows: REALIZED_BY })
      await q(`UNWIND $rows AS r MATCH (pr:Product {id: r.p}), (c:CustomerRequest {id: r.cr}) MERGE (pr)-[:FULFILLS]->(c)`, { rows: PROGRAM_CR })
      await q(`UNWIND $rows AS r MERGE (t:TestCase {id: r.id}) SET t.name = r.name, t.status = r.status WITH t, r MATCH (x {id: r.target}) MERGE (t)-[:VALIDATES]->(x)`, { rows: TEST_CASES })
    })

    await step('Load engineering changes', () =>
      q(`UNWIND $rows AS r MERGE (e:EngineeringChange {id: r.id}) SET e.name = r.name, e.status = r.status
         WITH e, r UNWIND r.affects AS aid MATCH (x {id: aid}) MERGE (e)-[:AFFECTS]->(x)`, { rows: ENGINEERING_CHANGES }))

    await step('Load regulatory cargo (:Ontology / :SHACLRules / :Template)', async () => {
      await q(`UNWIND $rows AS r MERGE (o:Ontology {name: r.name}) SET o.uri = r.uri, o.turtle = r.turtle`, { rows: CARGO_ONTOLOGY })
      await q(`UNWIND $rows AS r MERGE (s:SHACLRules {name: r.name}) SET s.uri = r.uri, s.turtle = r.turtle`, { rows: CARGO_SHACL })
      await q(`UNWIND $rows AS r MERGE (t:Template {name: r.name}) SET t.uri = r.uri, t.template = r.template`, { rows: CARGO_TEMPLATE })
    })
  })
}

export async function isSeeded(): Promise<boolean> {
  const r = await runQuery<{ c: number }>('MATCH (p:Product) RETURN count(p) AS c')
  return (r[0]?.c ?? 0) > 0
}

export const DEMO_DB = DATABASE
