/// <reference types="vite/client" />

declare module '*?raw' {
  const content: string
  export default content
}

interface ImportMetaEnv {
  readonly VITE_NEO4J_URI?: string
  readonly VITE_NEO4J_USER?: string
  readonly VITE_NEO4J_PASSWORD?: string
  readonly VITE_NEO4J_DATABASE?: string
  readonly VITE_ASSISTANT_PROVIDER?: string
  readonly VITE_GEMINI_API_KEY?: string
  readonly VITE_GEMINI_MODEL?: string
  readonly VITE_ANTHROPIC_API_KEY?: string
  readonly VITE_OPENAI_API_KEY?: string
  readonly VITE_N20S_MODE?: string
  readonly VITE_N20S_SERVER_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
