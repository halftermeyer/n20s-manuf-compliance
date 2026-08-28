// ============================================================
// Pluggable LLM provider. The assistant talks to whichever provider VITE_ASSISTANT_PROVIDER
// selects; Gemini is the default fallback and the only one wired here. Anthropic / OpenAI
// are stubbed behind the same interface so a key is all that's needed to light them up.
// ============================================================
import { GoogleGenAI, Type } from '@google/genai'

export type Part =
  | { text: string }
  | { functionCall: { name: string; args: Record<string, any> } }
  | { functionResponse: { name: string; response: Record<string, any> } }
export interface Turn { role: 'user' | 'model'; parts: Part[] }

export interface ToolParam { type: 'string' | 'number' | 'boolean'; description?: string; enum?: string[] }
export interface ToolDef {
  name: string
  description: string
  parameters: { properties: Record<string, ToolParam>; required?: string[] }
}

export interface Provider {
  id: string
  label: string
  model: string
  available: boolean
  generate(history: Turn[], system: string, tools: ToolDef[]): Promise<{ parts: Part[] }>
}

const TYPE_MAP = { string: Type.STRING, number: Type.NUMBER, boolean: Type.BOOLEAN } as const
function toGeminiTools(tools: ToolDef[]) {
  return [{
    functionDeclarations: tools.map((t) => ({
      name: t.name,
      description: t.description,
      parameters: {
        type: Type.OBJECT,
        properties: Object.fromEntries(Object.entries(t.parameters.properties).map(([k, v]) => [k, { type: TYPE_MAP[v.type], description: v.description, ...(v.enum ? { enum: v.enum } : {}) }])),
        required: t.parameters.required || [],
      },
    })),
  }]
}

function geminiProvider(): Provider {
  const key = import.meta.env.VITE_GEMINI_API_KEY || ''
  const model = import.meta.env.VITE_GEMINI_MODEL || 'gemini-2.5-flash'
  let ai: GoogleGenAI | null = null
  return {
    id: 'gemini', label: 'Google Gemini', model, available: !!key,
    async generate(history, system, tools) {
      if (!ai) ai = new GoogleGenAI({ apiKey: key })
      const res = await ai.models.generateContent({
        model,
        contents: history as any,
        config: { systemInstruction: system, tools: toGeminiTools(tools) },
      })
      const parts = (res.candidates?.[0]?.content?.parts || []) as Part[]
      return { parts }
    },
  }
}

function stubProvider(id: string, label: string, keyVar: keyof ImportMetaEnv): Provider {
  const available = !!import.meta.env[keyVar]
  return {
    id, label, model: '(not wired)', available,
    async generate() {
      throw new Error(`${label} provider is stubbed in this build. The provider interface is ready — implement generate() and it drops in. Falling back to Gemini is recommended.`)
    },
  }
}

const PROVIDERS: Record<string, Provider> = {
  gemini: geminiProvider(),
  anthropic: stubProvider('anthropic', 'Anthropic Claude', 'VITE_ANTHROPIC_API_KEY'),
  openai: stubProvider('openai', 'OpenAI', 'VITE_OPENAI_API_KEY'),
}

export function getProvider(): Provider {
  const want = (import.meta.env.VITE_ASSISTANT_PROVIDER || 'gemini').toLowerCase()
  const chosen = PROVIDERS[want]
  if (chosen && chosen.available) return chosen
  // default fallback
  return PROVIDERS.gemini
}

export function providerStatus() {
  const want = (import.meta.env.VITE_ASSISTANT_PROVIDER || 'gemini').toLowerCase()
  const active = getProvider()
  return { want, active, all: Object.values(PROVIDERS) }
}
