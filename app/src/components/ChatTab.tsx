import { useRef, useState } from 'react'
import { getProvider, providerStatus, type Turn, type Part } from '../lib/assistant/providers.ts'
import { SYSTEM_PROMPT, TOOLS, execTool } from '../lib/assistant/tools.ts'

interface Msg { role: 'user' | 'assistant' | 'tool' | 'guardrail'; content: string; ok?: boolean }

const CHIPS = [
  'Is the platform PFAS-compliant under the OECD definition?',
  'Apply the 2026 SVHC update — what breaks and for which customers?',
  'Can we swap the e-coat surfactant to PTFE?',
  'Propose a compliant replacement for the e-coat surfactant.',
]

export default function ChatTab() {
  const [msgs, setMsgs] = useState<Msg[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const contents = useRef<Turn[]>([])
  const logRef = useRef<HTMLDivElement>(null)
  const status = providerStatus()

  const scroll = () => setTimeout(() => logRef.current?.scrollTo({ top: 1e9, behavior: 'smooth' }), 30)
  const push = (m: Msg) => { setMsgs((p) => [...p, m]); scroll() }

  async function send(text: string) {
    if (!text.trim() || busy) return
    const provider = getProvider()
    if (!provider.available) { push({ role: 'assistant', content: 'No assistant provider key configured. Set VITE_GEMINI_API_KEY in app/.env.' }); return }
    setInput('')
    push({ role: 'user', content: text })
    contents.current.push({ role: 'user', parts: [{ text }] })
    setBusy(true)
    try {
      for (let iter = 0; iter < 6; iter++) {
        const { parts } = await provider.generate(contents.current, SYSTEM_PROMPT, TOOLS)
        contents.current.push({ role: 'model', parts })
        const calls = parts.filter((p): p is Extract<Part, { functionCall: any }> => 'functionCall' in p)
        if (calls.length === 0) {
          const text = parts.map((p) => ('text' in p ? p.text : '')).join('').trim()
          if (text) push({ role: 'assistant', content: text })
          break
        }
        const responseParts: Part[] = []
        for (const c of calls) {
          const { name, args } = c.functionCall
          push({ role: 'tool', content: `${name}(${JSON.stringify(args)})` })
          let result: any
          try { result = await execTool(name, args) } catch (e: any) { result = { error: e?.message || String(e) } }
          if (name === 'propose_substitution') {
            push({ role: 'guardrail', ok: !!result.allowed, content: result.allowed ? `✓ Substitution ${result.proposal} permitted — ${result.justification}` : `⛔ Substitution ${result.proposal} BLOCKED by ontology.\n${result.justification}` + (result.derivation?.length ? `\n\nDerivation:\n${result.derivation.join('\n')}` : '') })
          }
          responseParts.push({ functionResponse: { name, response: { result } } })
        }
        contents.current.push({ role: 'user', parts: responseParts })
      }
    } catch (e: any) {
      push({ role: 'assistant', content: 'Error: ' + (e?.message || String(e)) })
    } finally { setBusy(false) }
  }

  return (
    <div className="tabpane">
      <div className="hero" style={{ background: 'linear-gradient(120deg,#10233c 0%,#1d2a4d 100%)' }}>
        <div>
          <div className="kicker" style={{ color: '#8fd6c6' }}>The ontology gates the model</div>
          <h2>An assistant that cannot approve a non-compliant substitution.</h2>
          <p>Ask it to swap a material and it must clear the change through the n20s check first. LLMs guess; the ontology decides. Every tool call it makes is in the Query Audit drawer.</p>
        </div>
        <div className="hero-art" style={{ textAlign: 'right' }}>
          <div className="header-chip" style={{ display: 'inline-block' }}>provider: {status.active.label}{status.active.available ? '' : ' (unavailable)'}</div>
        </div>
      </div>

      {!status.active.available && <div className="banner warn">No provider key configured. Set <code>VITE_GEMINI_API_KEY</code> in <code>app/.env</code>, then restart the dev server.</div>}

      <div className="chips">
        {CHIPS.map((c) => <span key={c} className="chip" onClick={() => send(c)}>{c}</span>)}
      </div>

      <div className="panel panel-pad">
        <div className="chat-wrap">
          <div className="chat-log" ref={logRef}>
            {msgs.length === 0 && <div className="muted small">Ask a compliance question, or ask for a material substitution to see the guardrail in action.</div>}
            {msgs.map((m, i) => (
              <div key={i} className={`bubble ${m.role}${m.role === 'guardrail' && m.ok ? ' ok' : ''}`} dangerouslySetInnerHTML={{ __html: fmt(m.content) }} />
            ))}
            {busy && <div className="bubble assistant"><span className="spinner" /> thinking…</div>}
          </div>
          <div className="chat-input">
            <input value={input} placeholder="Ask about RoHS / REACH / PFAS, or propose a substitution…"
              onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(input) }} disabled={busy} />
            <button className="btn primary" onClick={() => send(input)} disabled={busy || !input.trim()}>Send</button>
          </div>
        </div>
      </div>
    </div>
  )
}

function fmt(s: string): string {
  const esc = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  return esc
    .replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br/>')
}
