// Desktop drawings of the agents panel: each row is one SVG, as the band above the prompt is.

import type { AgentRun } from '../types'
import { FONT } from './constants'
import { CRAB_CSS, CRAB_SCALE, costumeOf, crab } from './crabs'
import type { Planned, TierSum, Totals } from './flow'
import { reviewCounts } from './flow'
import { S, fitText, fmtTime, fmtTokens, textWidth, xml } from './text'
import { colorOf, ctxOf, elapsed, knownTier, progressOf, runModel, tierModel, tierOf } from './tiers'

export const AGENT_H = 66
export const PLANNED_H = 46
export const TIERS_H = 22
export const COMPACT_H = 32

// The pane's backdrop: a dotted grid as tall as the content laid over it; the
// row SVGs are transparent, so it shows through between their marks.
const GRID_STEP = 16
// A Text or Button row on the desktop is about 20px; the grid errs taller.
export const LINE_H = 24
// The engine refuses an Svg taller than 4096px, so a long grid is stacked from
// tiles of at most this height; a multiple of GRID_STEP keeps the dots aligned.
const GRID_TILE = 4096

export const gridTiles = (H: number): number[] =>
  Array.from({ length: Math.ceil(H / GRID_TILE) }, (_, i) => Math.min(GRID_TILE, H - i * GRID_TILE))

export const gridSvg = (W: number, H: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<style>.d{fill:#d9d8d4}@media (prefers-color-scheme: dark){.d{fill:#3a3a38}}</style>
<defs><pattern id="g" width="${GRID_STEP}" height="${GRID_STEP}" patternUnits="userSpaceOnUse"><circle class="d" cx="${GRID_STEP / 2}" cy="${GRID_STEP / 2}" r="1"/></pattern></defs>
<rect width="${W}" height="${H}" fill="url(#g)"/>
</svg>`

const PANE_CSS = `<style>
.t{fill:#1f1f1f}.s{fill:#6b6b68}.m{fill:#9a9a96}.k{fill:#ecebe8}.ln{stroke:#e4e4e1}.tile{fill:#f4f3f0}
@media (prefers-color-scheme: dark){.t{fill:#ececec}.s{fill:#a8a8a4}.m{fill:#7d7d79}.k{fill:#2c2c2b}.ln{stroke:#333331}.tile{fill:#262625}}
.live{animation:p 1.6s ease-in-out infinite}@keyframes p{50%{opacity:.3}}
@media (prefers-reduced-motion: reduce){.live{animation:none}}
</style>`

const svg = (W: number, H: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${PANE_CSS}${CRAB_CSS}${body}</svg>`

const statusMark = (x: number, y: number, status: string, color: string): string => {
  if (status === 'running') return `<circle class="live" cx="${x}" cy="${y}" r="3.5" fill="${color}"/>`
  if (status === 'done') return `<path d="M${x - 5} ${y}l3.5 3.5 6.5-7" fill="none" stroke="#3B9C5F" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
  if (status === 'failed') return `<path d="M${x - 4} ${y - 4}l8 8M${x + 4} ${y - 4}l-8 8" stroke="#D0453F" stroke-width="1.8" stroke-linecap="round"/>`
  return `<circle cx="${x}" cy="${y}" r="5" fill="none" stroke="#9a9a96" stroke-width="1.4"/><path d="M${x} ${y - 2.5}v2.8l1.8 1.2" fill="none" stroke="#9a9a96" stroke-width="1.4" stroke-linecap="round"/>`
}

const REVIEW_COLOR = { accepted: '#3B9C5F', returned: '#D0453F' } as const

// "1 ✓  1 ↩" for the header tile, "—" before any review.
const reviewTile = (list: AgentRun[]): string => {
  const { accepted, returned } = reviewCounts(list)
  return accepted || returned ? `${accepted} ✓  ${returned} ↩` : '—'
}

export const headerHeight = (title: string): number => (title ? 72 : 44)

// The pane's own title already says "Agents": the header names the flow, if any.
export const headerSvg = (W: number, title: string, t: Totals, list: AgentRun[]): string => {
  const gap = 6
  const tw = (W - gap * 2) / 3
  const top = title ? 28 : 0
  const tile = (i: number, k: string, v: string) =>
    `<rect class="tile" x="${i * (tw + gap)}" y="${top}" width="${tw}" height="40" rx="8"/>
<text class="s" x="${i * (tw + gap) + 9}" y="${top + 16}" font-family="${FONT}" font-size="11">${k}</text>
<text class="t" x="${i * (tw + gap) + 9}" y="${top + 33}" font-family="${FONT}" font-size="15" font-weight="600" font-variant-numeric="tabular-nums">${v}</text>`
  const name = title ? `<text class="t" x="0" y="15" font-family="${FONT}" font-size="14" font-weight="600">${xml(fitText(title, 14, W))}</text>` : ''
  return svg(W, headerHeight(title), `${name}
${tile(0, S.tokens, fmtTokens(t.tokens))}${tile(1, S.time, fmtTime(t.time))}${tile(2, S.review, reviewTile(list))}`)
}

// "work ×2 · 5k · 3:10" for one tier.
export const tierText = (t: TierSum): string => `${t.tier} ×${t.runs} · ${fmtTokens(t.tokens)} · ${fmtTime(t.time)}`

// One line under the header: each tier's runs, tokens and time, its name in the tier color.
export const tiersSvg = (W: number, sums: TierSum[]): string => {
  let x = 0
  const parts = sums.map(t => {
    const rest = ` ×${t.runs} · ${fmtTokens(t.tokens)} · ${fmtTime(t.time)}`
    const at = x
    x += textWidth(t.tier + rest, 11) + 18
    return `<text x="${at}" y="15" font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums"><tspan fill="${colorOf(t.tier)}" font-weight="600">${xml(t.tier)}</tspan><tspan class="s">${xml(rest)}</tspan></text>`
  })
  return svg(W, TIERS_H, parts.join(''))
}

// Model, round, error and review, joined for a run's second line.
export const runMeta = (a: AgentRun): string[] => {
  const meta = [runModel(a)]
  if (a.round > 1) meta.push(`${S.round} ${a.round}`)
  if (a.status === 'failed') meta.push(S.failed)
  if (a.review) meta.push(S[a.review])
  return meta
}

export const agentSvg = (W: number, a: AgentRun, at: number): string => {
  const tier = tierOf(a.type)
  const color = colorOf(tier)
  const ctx = ctxOf(a)
  const textW = W - 42 - 22
  const meta = runMeta(a)
  const metaText = meta.filter(m => !a.review || m !== S[a.review]).join('  ·  ')
  const review = a.review ? `<tspan class="s">  ·  </tspan><tspan fill="${REVIEW_COLOR[a.review]}" font-weight="600">${S[a.review]}</tspan>` : ''
  const progress = progressOf(a)
  const stats = `${S.ctx} ${ctx}% · ${fmtTokens(a.contextTokens)}  ${fmtTime(elapsed(a, at))}`
  const steps = a.stepTotal ? `${a.stepDone ?? 0}/${a.stepTotal}${a.stepNote ? ' · ' + a.stepNote : ''}` : ''
  const stepsW = Math.max(0, textW - textWidth(stats, 11) - 12)
  // Without reported steps the bar falls back to the context, drawn grey.
  const fillW = Math.round(textW * (progress ?? ctx / 100))
  return svg(
    W,
    AGENT_H,
    `${crab(0, 14, costumeOf(a.type), false, a.status === 'running', CRAB_SCALE)}
<text class="t" x="42" y="18" font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(a.description || a.type, 13, textW))}</text>
<text x="42" y="34" font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(tier === 'other' ? a.type : tier)}</tspan><tspan class="s">  ${xml(metaText)}</tspan>${review}</text>
${steps && stepsW > 30 ? `<text class="t" x="42" y="49" font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${xml(fitText(steps, 11, stepsW))}</text>` : ''}
<text class="s" x="${42 + textW}" y="49" text-anchor="end" font-family="${FONT}" font-size="11" font-variant-numeric="tabular-nums">${stats}</text>
<rect class="k" x="42" y="55" width="${textW}" height="4" rx="2"/><rect${progress === null ? ' class="m"' : ''} x="42" y="55" width="${fillW}" height="4" rx="2"${progress === null ? '' : ` fill="${color}"`}/>
${statusMark(W - 8, 16, a.status, color)}
<line class="ln" x1="0" y1="65.5" x2="${W}" y2="65.5"/>`,
  )
}

// "Opus · low · after 1, 2" for a planned row.
export const plannedMeta = (p: Planned): string => {
  const tier = knownTier(p.tier)
  const meta = [tierModel(tier, p.effort)]
  if (p.after.length) meta.push(`${S.after} ${p.after.join(', ')}`)
  return meta.filter(Boolean).join(' · ')
}

export const plannedSvg = (W: number, p: Planned): string => {
  const tier = knownTier(p.tier)
  const color = colorOf(tier)
  const textW = W - 42 - 22
  return svg(
    W,
    PLANNED_H,
    `${crab(0, 6, tier, true, false, CRAB_SCALE)}
<text class="s" x="42" y="18" font-family="${FONT}" font-size="13" font-weight="600">${xml(fitText(`${p.n}. ${p.title}`, 13, textW))}</text>
<text x="42" y="34" font-family="${FONT}" font-size="11"><tspan fill="${color}">${xml(tier)}</tspan><tspan class="m">  ${xml(plannedMeta(p))}</tspan></text>
${statusMark(W - 8, 16, 'planned', color)}
<line class="ln" x1="0" y1="45.5" x2="${W}" y2="45.5"/>`,
  )
}

export const compactSvg = (W: number, list: AgentRun[], planned: Planned[], t: Totals): string => {
  const icons = [
    ...list.filter(a => a.status === 'running').map(a => ({ k: costumeOf(a.type), c: colorOf(tierOf(a.type)), isRunning: true, dim: false })),
    ...list.filter(a => a.status !== 'running').map(a => ({ k: costumeOf(a.type), c: colorOf(tierOf(a.type)), isRunning: false, dim: false })),
    ...planned.map(p => ({ k: knownTier(p.tier), c: colorOf(p.tier), isRunning: false, dim: true })),
  ]
  const fit = Math.max(1, Math.floor((W - 130) / 36))
  const shown = icons.slice(0, fit)
  const more = icons.length - shown.length
  const body = shown
    .map((ic, i) => crab(i * 36, 0, ic.k, ic.dim, ic.isRunning, CRAB_SCALE) + (ic.isRunning ? `<circle class="live" cx="${i * 36 + 32}" cy="4" r="3" fill="${ic.c}"/>` : ''))
    .join('')
  const x = shown.length * 36 + (more ? 4 : 0)
  return svg(
    W,
    COMPACT_H,
    `${body}${more ? `<text class="s" x="${x}" y="21" font-family="${FONT}" font-size="12">+${more}</text>` : ''}
<text class="s" x="${W}" y="21" text-anchor="end" font-family="${FONT}" font-size="12" font-variant-numeric="tabular-nums">${fmtTokens(t.tokens)} · ${fmtTime(t.time)}</text>`,
  )
}
