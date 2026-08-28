// Node-type visual metadata for the tiered SVG GraphView + status colors.
export interface TypeMeta { tier: number; color: string; abbrev: string }

export const TYPE_META: Record<string, TypeMeta> = {
  Product: { tier: 0, color: '#15202B', abbrev: 'PRD' },
  Regulation: { tier: 0, color: '#B8860B', abbrev: 'REG' },
  CustomerRequest: { tier: 1, color: '#F25C05', abbrev: 'CR' },
  Requirement: { tier: 2, color: '#7C5CFF', abbrev: 'REQ' },
  Design: { tier: 3, color: '#0B6AED', abbrev: 'DES' },
  EngineeringChange: { tier: 3, color: '#E0348B', abbrev: 'ECO' },
  Assembly: { tier: 4, color: '#00857B', abbrev: 'ASM' },
  Part: { tier: 5, color: '#12A150', abbrev: 'PRT' },
  Material: { tier: 6, color: '#8A6D3B', abbrev: 'MAT' },
  Substance: { tier: 7, color: '#0891B2', abbrev: 'SUB' },
  Supplier: { tier: 8, color: '#64748B', abbrev: 'SUP' },
  TestCase: { tier: 8, color: '#5A6570', abbrev: 'TC' },
}
export const DEFAULT_META: TypeMeta = { tier: 4, color: '#98A2AE', abbrev: '?' }
export function metaFor(label: string): TypeMeta { return TYPE_META[label] || DEFAULT_META }

const STATUS_COLOR: Record<string, string> = {
  Passed: '#12A150', Complete: '#12A150', Approved: '#12A150', Closed: '#12A150', Compliant: '#12A150',
  Failed: '#E11900', Violation: '#E11900', 'Non-compliant': '#E11900', Blocked: '#E11900',
  'In Progress': '#F5A623', 'In Review': '#F5A623', Proposed: '#F5A623', Open: '#F5A623', Warning: '#F5A623',
  Delayed: '#F25C05',
}
export function statusColor(status?: string): string | undefined {
  if (!status) return undefined
  return STATUS_COLOR[status]
}

// Regime accent colors (compliance tab).
export const REGIME_COLOR: Record<string, string> = {
  RoHS: '#8A6D3B',
  REACH: '#7C5CFF',
  PFAS: '#0891B2',
}
