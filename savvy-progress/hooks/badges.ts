// A run's or a planned task's metadata as badges: tier, model, effort, round, error, review.
// The terminal draws each as a padded run on a background; the desktop as a pill in the row's SVG.

import type { AgentRun } from '../types'
import { FONT, TIER_MODEL } from './constants'
import type { Planned } from './flow'
import { S, textWidth, xml } from './text'
import { colorOf, knownTier, modelName, tierOf } from './tiers'

export type BadgeKind = 'tier' | 'plain' | 'accepted' | 'returned' | 'failed'
export type Badge = { text: string; kind: BadgeKind; color?: string }

const OUTCOME_FILL: Record<string, string> = { accepted: '#3B9C5F', returned: '#D0453F', failed: '#D0453F' }

// The text on a filled badge; every tier and outcome color clears 4.3:1 against it.
export const BADGE_INK = '#16161a'
// A plain badge on the terminal, which has no light/dark switch to follow.
export const PLAIN_BG = '#3a3a38'
export const PLAIN_FG = '#d6d5d0'

// The fill of a colored badge; undefined for a plain one, which takes the neutral fill.
export const badgeFill = (b: Badge): string | undefined => (b.kind === 'tier' ? b.color : OUTCOME_FILL[b.kind])

const tierBadge = (name: string, tier: string): Badge => ({ text: name, kind: 'tier', color: colorOf(tier) })

export const runBadges = (a: AgentRun): Badge[] => {
  const tier = tierOf(a.type)
  const badges: Badge[] = [tierBadge(tier === 'other' ? a.type : tier, tier), { text: modelName(a.model), kind: 'plain' }]
  if (a.effort) badges.push({ text: a.effort, kind: 'plain' })
  if (a.round > 1) badges.push({ text: `${S.round} ${a.round}`, kind: 'plain' })
  if (a.status === 'failed') badges.push({ text: S.failed, kind: 'failed' })
  if (a.review) badges.push({ text: S[a.review], kind: a.review })
  return badges
}

// The effort the plan chose, else the tier's default.
export const plannedBadges = (p: Planned): Badge[] => {
  const tier = knownTier(p.tier)
  const badges: Badge[] = [tierBadge(tier, tier)]
  const m = TIER_MODEL[tier]
  if (m) badges.push({ text: m[0], kind: 'plain' }, { text: p.effort || m[1], kind: 'plain' })
  if (p.after.length) badges.push({ text: `${S.after} ${p.after.join(', ')}`, kind: 'plain' })
  return badges
}

const SIZE = 10.5
const PAD = 6
const PILL_H = 15
const GAP = 4

// Pills left to right from `x`, centred on the baseline `y`; `width` is how far they reach.
export const badgesSvg = (x: number, y: number, badges: Badge[]): { svg: string; width: number } => {
  let at = x
  const parts = badges.map(b => {
    const w = Math.round(textWidth(b.text, SIZE) + PAD * 2)
    const fill = badgeFill(b)
    const top = y - PILL_H + 4
    const rect = fill
      ? `<rect x="${at}" y="${top}" width="${w}" height="${PILL_H}" rx="${PILL_H / 2}" fill="${fill}"/>`
      : `<rect class="k" x="${at}" y="${top}" width="${w}" height="${PILL_H}" rx="${PILL_H / 2}"/>`
    const ink = fill ? `fill="${BADGE_INK}" font-weight="600"` : 'class="s"'
    const label = `<text ${ink} x="${at + PAD}" y="${y}" font-family="${FONT}" font-size="${SIZE}">${xml(b.text)}</text>`
    at += w + GAP
    return rect + label
  })
  return { svg: parts.join(''), width: Math.max(0, at - x - GAP) }
}
