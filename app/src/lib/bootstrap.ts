// ============================================================
// In-app bootstrap + reset. Ingestion is triggered from within the app (no external
// seed script): DETACH DELETE -> constraints -> nodes/rels -> regulatory cargo.
// Everything runs through runQuery under withGroup('bootstrap') so the whole load is
// visible, replayable Cypher in the Query Audit Drawer. Resettable at any time.
// ============================================================
import { runQuery, withGroup, DATABASE } from './neo4j.ts'

// Regulatory cargo, authored as data files and shipped as strings.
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

// ---------- Substance-level chemistry (BIW-realistic; no leaded solder in sheet metal) ----------
// Structural-feature annotations (has_perf, is_polymer) live here on (:Substance).
const SUBSTANCES = [
  { id: 'S_LEAD', name: 'Lead', cas: '7439-92-1', ec: '231-100-4', has_perf: false, is_polymer: false },
  { id: 'S_TIN', name: 'Tin', cas: '7440-31-5', ec: '231-141-8', has_perf: false, is_polymer: false },
  { id: 'S_PTFE', name: 'Polytetrafluoroethylene (PTFE)', cas: '9002-84-0', ec: '', has_perf: true, is_polymer: true },
  // Canonical CAS substance for FKM — carries the structural features, but is NOT in the BOM.
  { id: 'S_FKM', name: 'Fluoroelastomer FKM (canonical, CAS)', cas: '9011-17-0', ec: '', has_perf: true, is_polymer: true },
  // Supplier trade name actually listed in the BOM — carries NO structural data. Its PFAS
  // classification arrives only by resolving owl:sameAs -> S_FKM during the check.
  { id: 'S_VITON_A', name: 'Viton A-200 (supplier trade name)', cas: '', ec: '', has_perf: null, is_polymer: null },
  { id: 'S_62FTS', name: '6:2 Fluorotelomer sulfonate', cas: '27619-97-2', ec: '248-580-6', has_perf: true, is_polymer: false },
  { id: 'S_PFBS', name: 'Perfluorobutane sulfonic acid (PFBS)', cas: '375-73-5', ec: '206-793-1', has_perf: true, is_polymer: false },
  { id: 'S_EPDM', name: 'EPDM elastomer', cas: '25038-36-2', ec: '', has_perf: false, is_polymer: true },
  { id: 'S_EPOXY', name: 'Epoxy resin (DGEBA)', cas: '25068-38-6', ec: '500-033-5', has_perf: false, is_polymer: true },
  { id: 'S_CB', name: 'Carbon black', cas: '1333-86-4', ec: '215-609-9', has_perf: false, is_polymer: false },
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
]

// Material -> Substance with concentration (ppm w/w). Tuned so each regime has a clean verdict.
const CONTAINS_SUBSTANCE = [
  { m: 'M_BORON_STEEL', s: 'S_CB', ppm: 2000 },
  { m: 'M_HSLA', s: 'S_CB', ppm: 1500 },
  { m: 'M_MILD_STEEL', s: 'S_CB', ppm: 1000 },
  { m: 'M_FKM', s: 'S_VITON_A', ppm: 850000 }, // door/window seals; listed by trade name
  { m: 'M_FKM', s: 'S_CB', ppm: 30000 },
  { m: 'M_PTFE_COAT', s: 'S_PTFE', ppm: 970000 }, // fastener coating
  { m: 'M_ECOAT', s: 'S_62FTS', ppm: 600 }, // wetting agent, below 0.1%
  { m: 'M_ECOAT', s: 'S_PFBS', ppm: 1500 }, // wetting agent, ABOVE 0.1% -> the flip target
  { m: 'M_ECOAT', s: 'S_EPOXY', ppm: 400000 },
  { m: 'M_EPDM', s: 'S_EPDM', ppm: 700000 }, // clean control
  { m: 'M_EPDM', s: 'S_CB', ppm: 90000 },
  { m: 'M_SOLDER_LEGACY', s: 'S_LEAD', ppm: 3500 }, // RoHS baseline violation (electrical, not sheet metal)
  { m: 'M_SOLDER_LEGACY', s: 'S_TIN', ppm: 600000 },
  { m: 'M_EPOXY', s: 'S_EPOXY', ppm: 900000 },
]

const PARTS = [
  { id: 'P_BPILLAR', name: 'B-pillar reinforcement', m: 'M_BORON_STEEL' },
  { id: 'P_ROCKER', name: 'Rocker panel', m: 'M_HSLA' },
  { id: 'P_FLOORPAN', name: 'Floor pan', m: 'M_MILD_STEEL' },
  { id: 'P_DOOR_SEAL', name: 'Door seal', m: 'M_FKM' },
  { id: 'P_WINDOW_SEAL', name: 'Window encapsulation seal', m: 'M_FKM' },
  { id: 'P_HOOD_SEAL', name: 'Hood seal', m: 'M_EPDM' },
  { id: 'P_FASTENER', name: 'Coated chassis fastener', m: 'M_PTFE_COAT' },
  { id: 'P_ECOAT_LAYER', name: 'E-coat surface layer', m: 'M_ECOAT' },
  { id: 'P_GND_CONNECTOR', name: 'Grounding connector (electrical)', m: 'M_SOLDER_LEGACY' },
  { id: 'P_ADHESIVE', name: 'Structural bond line', m: 'M_EPOXY' },
]

const ASSEMBLIES = [
  { id: 'A_BODYSIDE', name: 'Body-side outer assembly', parts: ['P_BPILLAR', 'P_ROCKER'] },
  { id: 'A_FLOOR', name: 'Floor assembly', parts: ['P_FLOORPAN', 'P_ADHESIVE'] },
  { id: 'A_SEALING', name: 'Sealing system', parts: ['P_DOOR_SEAL', 'P_WINDOW_SEAL', 'P_HOOD_SEAL'] },
  { id: 'A_FASTENING', name: 'Fastening system', parts: ['P_FASTENER', 'P_GND_CONNECTOR'] },
  { id: 'A_SURFACE', name: 'Surface treatment / e-coat', parts: ['P_ECOAT_LAYER'] },
]

const PRODUCT = { id: 'PRD_BIW', name: 'X1 Body-in-White Platform' }

const CUSTOMER_REQUESTS = [
  { id: 'CR_EU_REACH', description: 'EU market access — full REACH/SVHC conformity across all sealing, coating and trim parts', source: 'SFDC' },
  { id: 'CR_US_PFAS', description: 'US state programs — PFAS-free surfaces and coatings for model year 2026', source: 'SFDC' },
  { id: 'CR_ELEC_ROHS', description: 'Electrical subsystems delivered RoHS-compliant', source: 'SFDC' },
  { id: 'CR_SEAL_DUR', description: 'Door and window seal durability warranty: 15 years', source: 'SFDC' },
  { id: 'CR_CORROSION', description: 'Body corrosion perforation warranty: 12 years', source: 'SFDC' },
]

const REQUIREMENTS = [
  { id: 'REQ_SEAL_MAT', name: 'Sealing-system material compliance', source: 'DOORS' },
  { id: 'REQ_COATING', name: 'Surface-coating chemistry compliance', source: 'DOORS' },
  { id: 'REQ_FASTEN', name: 'Fastener coating & corrosion', source: 'DOORS' },
  { id: 'REQ_ELEC', name: 'Electrical connector materials', source: 'DOORS' },
  { id: 'REQ_CRASH', name: 'B-pillar crash performance', source: 'DOORS' },
]

// (CustomerRequest)-[:SATISFIES]->(Requirement)
const SATISFIES = [
  { cr: 'CR_EU_REACH', req: 'REQ_SEAL_MAT' },
  { cr: 'CR_EU_REACH', req: 'REQ_COATING' },
  { cr: 'CR_US_PFAS', req: 'REQ_COATING' },
  { cr: 'CR_US_PFAS', req: 'REQ_FASTEN' },
  { cr: 'CR_ELEC_ROHS', req: 'REQ_ELEC' },
  { cr: 'CR_SEAL_DUR', req: 'REQ_SEAL_MAT' },
  { cr: 'CR_CORROSION', req: 'REQ_COATING' },
]

const DESIGNS = [
  { id: 'DES_SEAL', name: 'Door/window seal design', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ECOAT', name: 'E-coat / paint process design', status: 'In Progress', source: 'Teamcenter' },
  { id: 'DES_FASTEN', name: 'Coated fastener design', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_ELEC', name: 'Grounding connector design', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_BPILLAR', name: 'Hot-formed B-pillar', status: 'Complete', source: 'Teamcenter' },
  { id: 'DES_FLOOR', name: 'Floor structure design', status: 'Complete', source: 'Teamcenter' },
]

// (Requirement)-[:IMPLEMENTED_BY]->(Design)
const IMPLEMENTED_BY = [
  { req: 'REQ_SEAL_MAT', des: 'DES_SEAL' },
  { req: 'REQ_COATING', des: 'DES_ECOAT' },
  { req: 'REQ_FASTEN', des: 'DES_FASTEN' },
  { req: 'REQ_ELEC', des: 'DES_ELEC' },
  { req: 'REQ_CRASH', des: 'DES_BPILLAR' },
]

// (Design)-[:REALIZED_BY]->(Part|Assembly)
const REALIZED_BY = [
  { des: 'DES_SEAL', target: 'P_DOOR_SEAL' },
  { des: 'DES_SEAL', target: 'P_WINDOW_SEAL' },
  { des: 'DES_ECOAT', target: 'P_ECOAT_LAYER' },
  { des: 'DES_FASTEN', target: 'P_FASTENER' },
  { des: 'DES_ELEC', target: 'P_GND_CONNECTOR' },
  { des: 'DES_BPILLAR', target: 'P_BPILLAR' },
  { des: 'DES_FLOOR', target: 'P_FLOORPAN' },
  { des: 'DES_FLOOR', target: 'P_ADHESIVE' },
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

// Cargo: (:Ontology)/(:SHACLRules)/(:Template) nodes. Same three shapes over one graph.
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
const CARGO_TEMPLATE = [
  { name: 'substance', uri: 'https://mfg.example/template/substance', template: templateSubstance },
]

export interface BootstrapStep { label: string; status: 'run' | 'ok' | 'err'; detail?: string }

export async function bootstrapDatabase(onStep?: (s: BootstrapStep) => void): Promise<void> {
  const step = async (label: string, fn: () => Promise<unknown>) => {
    onStep?.({ label, status: 'run' })
    try {
      await fn()
      onStep?.({ label, status: 'ok' })
    } catch (e: any) {
      onStep?.({ label, status: 'err', detail: e?.message || String(e) })
      throw e
    }
  }

  await withGroup('bootstrap', async () => {
    await step('Clear database', () => runQuery('MATCH (n) DETACH DELETE n', {}, { tag: 'bootstrap' }))

    await step('Create uniqueness constraints', async () => {
      const labels = ['Product', 'Assembly', 'Part', 'Material', 'Substance', 'CustomerRequest', 'Requirement', 'Design', 'TestCase', 'EngineeringChange']
      for (const l of labels) {
        await runQuery(`CREATE CONSTRAINT ${l.toLowerCase()}_id IF NOT EXISTS FOR (n:${l}) REQUIRE n.id IS UNIQUE`, {}, { tag: 'bootstrap' })
      }
    })

    await step('Load substances (with structural features)', () =>
      runQuery(
        `UNWIND $rows AS r
         MERGE (s:Substance {id: r.id})
         SET s.name = r.name, s.cas = r.cas, s.ec_number = r.ec,
             s.has_perfluorinated_moiety = r.has_perf, s.is_polymer = r.is_polymer`,
        { rows: SUBSTANCES }, { tag: 'bootstrap' },
      ))

    await step('Load materials', () =>
      runQuery(`UNWIND $rows AS r MERGE (m:Material {id: r.id}) SET m.name = r.name, m.mat_class = r.mat_class`,
        { rows: MATERIALS }, { tag: 'bootstrap' }))

    await step('Load parts + MADE_OF', () =>
      runQuery(
        `UNWIND $rows AS r
         MERGE (p:Part {id: r.id}) SET p.name = r.name
         WITH p, r MATCH (m:Material {id: r.m}) MERGE (p)-[:MADE_OF]->(m)`,
        { rows: PARTS }, { tag: 'bootstrap' }))

    await step('Load Material-[:CONTAINS_SUBSTANCE]->Substance', () =>
      runQuery(
        `UNWIND $rows AS r
         MATCH (m:Material {id: r.m}), (s:Substance {id: r.s})
         MERGE (m)-[c:CONTAINS_SUBSTANCE]->(s) SET c.concentration_ppm = toFloat(r.ppm)`,
        { rows: CONTAINS_SUBSTANCE }, { tag: 'bootstrap' }))

    await step('Load assemblies + product BOM', async () => {
      await runQuery(`UNWIND $rows AS r MERGE (a:Assembly {id: r.id}) SET a.name = r.name`, { rows: ASSEMBLIES }, { tag: 'bootstrap' })
      await runQuery(
        `UNWIND $rows AS r UNWIND r.parts AS pid
         MATCH (a:Assembly {id: r.id}), (p:Part {id: pid}) MERGE (a)-[:CONTAINS]->(p)`,
        { rows: ASSEMBLIES }, { tag: 'bootstrap' })
      await runQuery(`MERGE (pr:Product {id: $p.id}) SET pr.name = $p.name`, { p: PRODUCT }, { tag: 'bootstrap' })
      await runQuery(
        `MATCH (pr:Product {id: $pid}) UNWIND $aids AS aid MATCH (a:Assembly {id: aid}) MERGE (pr)-[:CONTAINS]->(a)`,
        { pid: PRODUCT.id, aids: ASSEMBLIES.map((a) => a.id) }, { tag: 'bootstrap' })
    })

    await step('Load traceability spine (CR/REQ/DES/TC)', async () => {
      await runQuery(`UNWIND $rows AS r MERGE (c:CustomerRequest {id: r.id}) SET c.description = r.description, c.source = r.source`, { rows: CUSTOMER_REQUESTS }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MERGE (q:Requirement {id: r.id}) SET q.name = r.name, q.source = r.source`, { rows: REQUIREMENTS }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MERGE (d:Design {id: r.id}) SET d.name = r.name, d.status = r.status, d.source = r.source`, { rows: DESIGNS }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MATCH (c:CustomerRequest {id: r.cr}), (q:Requirement {id: r.req}) MERGE (c)-[:SATISFIES]->(q)`, { rows: SATISFIES }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MATCH (q:Requirement {id: r.req}), (d:Design {id: r.des}) MERGE (q)-[:IMPLEMENTED_BY]->(d)`, { rows: IMPLEMENTED_BY }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MATCH (d:Design {id: r.des}), (t {id: r.target}) MERGE (d)-[:REALIZED_BY]->(t)`, { rows: REALIZED_BY }, { tag: 'bootstrap' })
      await runQuery(`MATCH (pr:Product {id: $pid}) UNWIND $crs AS crid MATCH (c:CustomerRequest {id: crid}) MERGE (pr)-[:FULFILLS]->(c)`, { pid: PRODUCT.id, crs: CUSTOMER_REQUESTS.map((c) => c.id) }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MERGE (t:TestCase {id: r.id}) SET t.name = r.name, t.status = r.status WITH t, r MATCH (x {id: r.target}) MERGE (t)-[:VALIDATES]->(x)`, { rows: TEST_CASES }, { tag: 'bootstrap' })
    })

    await step('Load engineering changes', () =>
      runQuery(
        `UNWIND $rows AS r
         MERGE (e:EngineeringChange {id: r.id}) SET e.name = r.name, e.status = r.status
         WITH e, r UNWIND r.affects AS aid MATCH (x {id: aid}) MERGE (e)-[:AFFECTS]->(x)`,
        { rows: ENGINEERING_CHANGES }, { tag: 'bootstrap' }))

    await step('Load regulatory cargo (:Ontology / :SHACLRules / :Template)', async () => {
      await runQuery(`UNWIND $rows AS r MERGE (o:Ontology {name: r.name}) SET o.uri = r.uri, o.turtle = r.turtle`, { rows: CARGO_ONTOLOGY }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MERGE (s:SHACLRules {name: r.name}) SET s.uri = r.uri, s.turtle = r.turtle`, { rows: CARGO_SHACL }, { tag: 'bootstrap' })
      await runQuery(`UNWIND $rows AS r MERGE (t:Template {name: r.name}) SET t.uri = r.uri, t.template = r.template`, { rows: CARGO_TEMPLATE }, { tag: 'bootstrap' })
    })
  })
}

export async function isSeeded(): Promise<boolean> {
  const r = await runQuery<{ c: number }>('MATCH (p:Product) RETURN count(p) AS c')
  return (r[0]?.c ?? 0) > 0
}

export const DEMO_DB = DATABASE
