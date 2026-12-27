// SPDX-License-Identifier: Apache-2.0
// Bento 关于页组件共用布局辅助函数。
const SPAN_ALIASES: Record<string, number> = {
  full: 12,
  wide: 8,
  half: 6,
  narrow: 4,
  third: 4,
  quarter: 3
}

export function parseSpan (raw: string | number | undefined, fallback = 6): number {
  if (raw === undefined || raw === null || raw === '') return fallback
  const lower = String(raw).trim().toLowerCase()
  if (Object.prototype.hasOwnProperty.call(SPAN_ALIASES, lower)) return SPAN_ALIASES[lower]
  const n = Number(lower)
  return Number.isFinite(n) ? Math.min(12, Math.max(1, Math.trunc(n))) : fallback
}

export function clampInt (raw: string | number | undefined, min: number, max: number, fallback: number): number {
  const n = Number(raw)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback
}

export function toneClass (tone?: string): string {
  const lower = String(tone || '').trim().toLowerCase()
  return ['soft', 'accent', 'outline', 'mesh'].includes(lower) ? `tone-${lower}` : ''
}

export function cardStyle (span: number, row: number): string {
  return row > 1 ? `--df-span:${span};--df-row:${row}` : `--df-span:${span}`
}

export function isExternalUrl (href?: string): boolean {
  return /^https?:\/\//i.test(String(href || '').trim())
}
