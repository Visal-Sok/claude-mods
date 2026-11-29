import type { Phase } from '../types'

export const TOOL = 'mcp__savvy-progress__progress'
export const STEP_TOOL = 'mcp__savvy-progress__step'
export const PANE = 'savvy-agents'

// Added to the end of each savvy worker's brief. Their system prompt words step
// reporting as a condition ("if the step tool appears among your tools") and they
// skip it even with the tool listed; the same request in the brief is followed.
export const STEP_BRIEF = `

Progress reporting: before any other work, call \`${STEP_TOOL}\` with \`total\` (your plan in 3-8 steps) and \`done: 0\`; call it again with \`done\` and a few-word \`note\` as each step finishes. When the task is done, make one last call right before your final report with \`done\` equal to \`total\`; if you stop blocked or partially done, leave \`done\` where it is. It only draws a progress bar.`

export const PHASES: readonly Phase[] = ['plan', 'design', 'delegate', 'review', 'close']
export const TIERS: readonly string[] = ['deep', 'work', 'analyse', 'lightwork']
export const EFFORTS: readonly string[] = ['low', 'medium', 'high', 'xhigh', 'max']
export const OUTCOMES: readonly string[] = ['accepted', 'returned']

// The tools' schemas are advice to the model, not a check: what a call may ask
// the band and the panel to draw is bounded here.
export const MAX_TASKS = 200
export const MAX_AFTER = 20
export const MAX_TITLE = 120
export const MAX_REVIEWS = 50

export const ACCENT = '#8f8cf4'
export const DONE = '#5fbf8f'
export const FONT = "-apple-system,BlinkMacSystemFont,'SF Pro Text','Segoe UI',sans-serif"

export const TIER_COLOR: Record<string, string> = {
  deep: '#378ADD',
  work: '#BA7517',
  analyse: '#7F77DD',
  lightwork: '#1D9E75',
  other: '#888780',
}

// What each savvy tier runs on by default, for planned tasks that have no run yet.
export const TIER_MODEL: Record<string, [model: string, effort: string]> = {
  deep: ['Opus', 'high'],
  work: ['Opus', 'medium'],
  analyse: ['Haiku', 'medium'],
  lightwork: ['Opus', 'low'],
}
