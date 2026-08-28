Rework my existing manufacturing demo — https://github.com/halftermeyer/neo4j-manufacturing-demo-app — into an exec-grade compliance killshot. Work in this repo. Target audience: a 2-minute internal exec walkthrough — tight narrative arc, 3 rehearsable killer moments, no breadth.

Keep the UI/architecture as is (mirrors https://github.com/halftermeyer/neo4j-rdf-fin-lineage: React 19 + TypeScript + Vite, browser-side neo4j-driver singleton, typed Cypher functions in src/lib/queries.ts, global Query Audit Drawer, hand-rolled SVG GraphView, assistant tab as a client-side tool-calling loop over the query functions).

Still grounded in https://neo4j.com/developer/industry-use-cases/manufacturing/product-design-and-engineering/engineering-traceability/

The thesis changes: regulations hit the BOM as data — plural. n20s (https://github.com/halftermeyer/neo4j-n20s) is the spine of this demo, not an optional scenario: Compliance, Regulatory Blast Radius and the assistant guardrail all run on it. Panopticon and Root Cause stay as short pure-Cypher "the Neo4j you already know" tabs — the contrast between them and the reasoning tabs ("here is where traversal stops") is carried by the narrative and tab order, no feature toggle.

1. Flip the hierarchy. Compliance becomes the first tab and the headline of the README. Rename Blast Radius → Regulatory Blast Radius and wire it to compliance verdicts.
2. Regulations are plural — three shapes over one graph, all loaded as (:Ontology)/(:SHACLRules)/(:Template) cargo:
   - RoHS: fixed named list + ppm threshold — keep it as the trivial baseline Cypher could do.
   - REACH SVHC: a list that updates twice a year.
   - PFAS: a structural class, not a list. Oracle = EPA/OECD list membership plus structural-feature annotations on (:Substance) (e.g. has_perfluorinated_moiety) — no RDKit, never claim OWL reads chemistry. Regulatory definitions are class expressions over those features.
3. Killer moment #1 — the flip beat (<30s, one button): apply one new axiom (a fresh SVHC entry) as data, re-run the identical check, verdict flips, axiom trail visible in the Query Audit Drawer. No code change, no new query — make that visibly true on screen.
4. Killer moment #2 — the definition swap: a dropdown in the Compliance tab selecting which PFAS definition ontology gets projected (OECD-style broad vs a narrower state-law-style one). Same data, same query, different verdict.
5. Killer moment #3 — every violation traces to (:CustomerRequest): "this reclassification breaches these customer commitments" must be one click from any verdict.
6. Fix substance realism for a BIW: fluoropolymer/FFKM seals, PTFE coatings, e-coat/paint-process surfactants — no leaded solder in sheet metal.
7. Identity alignment (small): CAS / EC number / supplier trade name collapsed via owl:sameAs axioms in the cargo — show one supplier synonym resolving during a check.
8. Assistant: make the LLM provider pluggable via env (Gemini as default fallback). Add one guardrail flow: the assistant proposes a material substitution and the n20s check gates it, showing the block and its justification.

Stretch goal, only after everything above works: a deployment-mode switch (env-driven, surfaced in the UI header) running the same n20s workflow either as the DB plugin or against the standalone sidecar server — same cargo, same verdicts. It exists to demonstrate "one workflow, two packagings"; do not let it delay the critical path.

Each scenario is a sales argument, not just a screen: open with a synthetic, visual statement of the business problem, then demonstrate the value live at execution — run the actual query/reasoning in front of the audience, not a canned result.

The demo must be resettable at any time, and must bootstrap from an empty database with data ingestion triggered from within the app itself — not a separate seed script.

Don't assume the .env exists: create it (or a .env.example to copy) with NEO4J_URI, NEO4J_USER, NEO4J_PASSWORD, NEO4J_DATABASE, the assistant key(s), and the n20s deployment-mode variable, and ask me to fill in whatever isn't already available.

Once rebuilt and I've validated it, enrich the README with screenshots of the running app — the README leads with the compliance story and the customer-commitment sentence. Then ask me before pushing to the GitHub repo — don't push unilaterally.

First grant yourself most of the permissions you may need and validate the draft with me.