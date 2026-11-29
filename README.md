# claude-mods

[Claude Code](https://claude.com/claude-code) mods, in Tokyo Night colours.

| Mod | What |
|---|---|
| [`hud`](hud) | one-line hud under the prompt: dir, branch, context, 5h/weekly usage limits with reset countdowns, running agents, model |
| [`later`](later) | `/later <task>` stashes a task for the current repo; a side pane starts or drops them. hud's `󰃀` button toggles it |
| [`savvy-flow`](savvy-flow) | `/savvy-flow <task>`: the session plans and reviews, tiered workers (Opus deep, work and lightwork; Haiku analyse) scout and implement |
| [`savvy-progress`](savvy-progress) | progress bar for savvy-flow and an agents panel (`/agents-info`): review verdicts, per-tier tokens and time |

## Install

```
/plugin marketplace add Visal-Sok/claude-mods
/plugin install hud@claude-mods
/plugin install later@claude-mods
/plugin install savvy-flow@claude-mods
/plugin install savvy-progress@claude-mods
```

The icons need a [Nerd Font](https://www.nerdfonts.com) in your terminal.

## Develop

Add a local clone as the marketplace instead, and edits load as you make them:

```
git clone git@github.com:Visal-Sok/claude-mods.git
claude plugin marketplace add ./claude-mods
claude plugin test claude-mods/hud
```

## License

MIT. `savvy-flow` and `savvy-progress` are forked from [johnnyvizz/claude-kit](https://github.com/johnnyvizz/claude-kit) (MIT, see their `LICENSE.upstream`), with upstream PRs #40, #42, #50 and #53 merged.
