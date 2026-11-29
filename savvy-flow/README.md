# savvy-flow

An orchestrated delivery flow for Claude Code. Run `/savvy-flow <task>` (`/savvy-flow:savvy-flow` when installed as a plugin): the session model plans, owns design, delegates implementation to tiered worker subagents and adversarially reviews what they return.

## What ships

- **Skill** `savvy-flow`: the orchestrator's playbook.
- **Agents** by kind of work:

  | Agent | Model / effort | For |
  | --- | --- | --- |
  | `savvy-deep` | Opus / high (medium per task) | scouting and mapping code, drafting plans; the hardest coding when the brief allows it |
  | `savvy-work` | Opus / medium (low per task) | coding above mechanical: features, fixes, refactors, debugging |
  | `savvy-analyse` | Haiku / medium (high per task) | dataset breakdowns computed with code: profiling, aggregates, anomalies, patterns |
  | `savvy-lightwork` | Opus / low | mechanical edits, config, builds, tests |

  The orchestrator sets effort per task with the Agent tool's `effort` parameter; high effort is kept for `savvy-deep` and a hard `savvy-analyse` task. Change `model:` / `effort:` in `agents/savvy-*.md` to retune the defaults. `savvy-analyse` expects `duckdb` and `uv` on the PATH (it runs pandas, polars and openpyxl through `uv run --with`), and falls back to sqlite3 and the shell.

## With savvy-progress

The skill and the agents run fine alone. With the [savvy-progress](../savvy-progress) mod installed, the orchestrator reports the plan and accepted tasks to a progress bar above the prompt, and each worker reports its own steps to the agents panel. Without the mod those calls are skipped.

Install instructions are in the [repository README](../README.md).
