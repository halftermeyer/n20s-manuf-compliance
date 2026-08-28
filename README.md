# Manufacturing Compliance — Regulations as Data

**Every compliance violation is one click from the customer commitment it breaches: “this reclassification breaches these customer commitments.”**

This is a body-in-white (BIW) engineering-traceability demo where the headline is **compliance**. Regulations don't live in a rules engine off to the side — they hit the bill of materials **as data**, plural, all at once: RoHS, REACH SVHC, and PFAS, each loaded as `(:Ontology)` / `(:SHACLRules)` / `(:Template)` cargo over one Neo4j graph and evaluated live by the [n20s](https://github.com/halftermeyer/neo4j-n20s) in-memory reasoner (project → reason → drop; the property graph is never mutated).

The thesis: **when a regulation changes, or its definition differs by jurisdiction, that is a data change — not a code release.** The demo proves it on screen.

![The REACH flip beat](docs/screenshots/01-reach-flip.png)

---

## The three killer moments

Grounded in Neo4j's [engineering-traceability](https://neo4j.com/developer/industry-use-cases/manufacturing/product-design-and-engineering/engineering-traceability/) use case, the **Compliance** tab (the first tab) carries the whole argument in three rehearsable beats.

### 1 · The flip beat — apply one new axiom, the verdict flips
REACH SVHC is *a list that updates twice a year*. In the app, the platform is **COMPLIANT** under REACH. Click **“Apply new SVHC axiom (2026 update)”** — ECHA adds PFBS to the Candidate List — and the **identical** check re-runs against the same graph. No code, no new query: one axiom applied as data, and the verdict flips to **NON-COMPLIANT**. The derivation (`[asserted] S_PFBS type SVHC`) is visible in the Query Audit drawer.

### 2 · The definition swap — same data, same query, different verdict
PFAS is *not a list — it is a structural class*. A dropdown selects which PFAS ontology is projected:
- **OECD 2021 (broad):** `reg:PFAS ≡ (hasPerfluorinatedMoiety value true)` → flags PTFE, FKM, and the surfactants (4 substances).
- **State-law (narrow):** `reg:PFAS ≡ (hasPerfluorinatedMoiety value true) ⊓ (isPolymer value false)` → excludes the fluoropolymers, flags only the non-polymeric surfactants (2 substances).

Same substances, same SHACL shape — the projected class definition alone changes the verdict.

![The PFAS definition swap](docs/screenshots/02-pfas-definition-swap.png)

### 3 · Every violation traces to a customer commitment
Click any violation and it expands to the `(:CustomerRequest)` commitments it breaches, with the full chain `Substance → Material → Part → … → CustomerRequest`. The **Regulatory Blast Radius** tab (seeded directly from the live verdict) shows the whole downstream exposure — parts, assemblies, programs, and customer commitments at risk from a single reclassification.

![Regulatory blast radius](docs/screenshots/03-regulatory-blast-radius.png)

### Bonus · Identity alignment
The BOM lists the door seal by its **supplier trade name** ("Viton A-200"), which carries no structural data. An `owl:sameAs` axiom in the cargo resolves it to the canonical CAS substance (fluoroelastomer FKM, CAS 9011-17-0), so the reasoner applies the FKM structural features to the trade-name material during the check — visible as `↔ owl:sameAs → CAS 9011-17-0` on the flagged row.

---

## Scope with Cypher, reason with RDF

n20s is meant to be used the GDS way — *scope a perimeter, reason over it, drop it* — not to reason over the whole database. The demo makes that literal. The graph carries a **250-entry reference substance catalog** (a stand-in for a supplier/EPA reference DB) alongside the ~12 substances actually used in the BOM. Every compliance check first **scopes with Cypher** — a BOM traversal from the selected program down to its substances (pulling in `owl:sameAs` canonicals) — and projects only that perimeter into RDF. The verdict line reads *"scoped 10 substances of 262 in the graph"*; the Query Audit drawer shows the Cypher scoping step, then the RDF reasoning.

Two vehicle programs share the platform, so scope changes the verdict:
- **X1-EU** (FKM seal, PTFE fastener, Sn-Pb connector, PFAS e-coat) → non-compliant.
- **X1-NA** (silicone seal, zinc fastener, lead-free, PFAS-free e-coat) → clean.

Same regulation, same graph, a different Cypher perimeter — a different verdict.

![Scoped to the compliant North America program](docs/screenshots/08-scope-na-clean.png)

## Regulatory what-if

The **Regulatory What-If** tab computes a live matrix of *proposed regulatory states × programs*. Each row is a regulation change expressed only as which cargo gets projected — a new SVHC entry, a stricter PFAS definition — and each cell is a scoped check run in front of you. It answers the exec question directly: *if this rule changes, which programs break, and which customer commitments go with them?*

![Regulatory what-if matrix](docs/screenshots/09-regulatory-what-if.png)

---

## Reasoning vs. traversal — the deliberate contrast

Tab order tells the story. **Compliance** and **Regulatory Blast Radius** are the reasoning tabs. **Panopticon** and **Root Cause** are pure-Cypher — “the Neo4j you already know.” RoHS lives inside Compliance as the *trivial baseline*: a named list and a 1000 ppm threshold that plain Cypher could answer. The contrast — where a list stops being enough and a class definition earns its keep — is carried by the narrative, not a feature toggle.

![Panopticon — pure Cypher traceability](docs/screenshots/04-panopticon.png)

Every statement the app runs — Cypher traversals **and** n20s reasoning calls — is recorded in the global **Query Audit** drawer, replayable in Neo4j Browser.

![Query Audit drawer](docs/screenshots/05-query-audit.png)

---

## The assistant guardrail — the ontology gates the model

The **Assistant** is a client-side tool-calling loop over the same query functions, with a pluggable LLM provider (Gemini by default). Its one hard rule: before recommending **any** material substitution it must clear the change through the n20s check. Ask it to swap the e-coat surfactant to PTFE and the ontology blocks it, with the SHACL justification and derivation. *LLMs guess; the ontology decides.*

![Assistant guardrail](docs/screenshots/06-assistant-guardrail.png)

---

## Architecture

Mirrors the [`neo4j-rdf-fin-lineage`](https://github.com/halftermeyer/neo4j-rdf-fin-lineage) reference app:

- **React 19 + TypeScript + Vite** single-page app (`app/`).
- **Browser-side `neo4j-driver` singleton** — one lazy driver; every query flows through a single `runQuery`/`runGraph` choke point.
- **Global Query Audit log** — a module-level observable singleton (no Context/Redux); `withGroup(label, fn)` groups multi-step actions.
- **Typed Cypher functions** in `src/lib/queries.ts`; the n20s compliance pipeline is `projectTemplate → addTurtle (ontology + SHACL) → validateWithRules → explain`.
- **Hand-rolled tiered SVG** `GraphView` — deterministic layout by node type, no layout library.
- **Assistant** as a provider-agnostic tool loop (`src/lib/assistant/`), Gemini wired, Anthropic/OpenAI stubbed behind the same interface.
- **In-app bootstrap/reset** (`src/lib/bootstrap.ts`) — ingestion runs from inside the app, not a seed script; resettable at any time, bootstraps from an empty database. All regulatory cargo is authored as data files in `src/data/` (`*.ttl`, `template-substance.json`).

### The graph

```
(Product)-[:CONTAINS]->(Assembly)-[:CONTAINS]->(Part)-[:MADE_OF]->(Material)-[:CONTAINS_SUBSTANCE {ppm}]->(Substance)
(CustomerRequest)-[:SATISFIES]->(Requirement)-[:IMPLEMENTED_BY]->(Design)-[:REALIZED_BY]->(Part)
(Substance)-[:ALIAS_OF]->(Substance)   -- supplier trade name -> canonical CAS
```

Two `:Product` nodes are two vehicle programs (EU / North America) sharing platform assemblies. `(:Substance)` carries CAS/EC identifiers and structural-feature annotations (`has_perfluorinated_moiety`, `is_polymer`); a 250-node reference catalog of out-of-BOM substances makes the Cypher scoping meaningful. Chemistry is BIW-realistic — FKM/FFKM seals, PTFE coatings, e-coat fluorosurfactants — with no leaded solder in sheet metal (the one RoHS lead sits in a small electrical connector, where it belongs).

### “One workflow, two packagings” (stretch)

`VITE_N20S_MODE` selects how the reasoning runs — `plugin` (in-database over Bolt, the critical path) or `server` (the standalone n20s HTTP sidecar, proxied by Vite). Same cargo, same verdicts. The active mode is shown in the header. Plugin mode is fully wired; server mode is scaffolded behind the `reasoning.ts` transport.

---

## Running it

**Prerequisites:** Neo4j 2025.x/2026.x with the **n20s** plugin and **APOC** installed, and Node 18+.

```bash
cd app
cp .env.example .env      # fill in VITE_NEO4J_* and VITE_GEMINI_API_KEY
npm install
npm run dev               # http://localhost:5173
```

Then open the app and click **Setup / Reset data → Load demo data** to bootstrap the empty database from inside the app. Reset at any time from the same control.

See [`app/.env.example`](app/.env.example) for all variables: `VITE_NEO4J_URI`, `VITE_NEO4J_USER`, `VITE_NEO4J_PASSWORD`, `VITE_NEO4J_DATABASE`, the assistant provider key(s), and the `VITE_N20S_MODE` deployment-mode variable.
