# Agent Skills

This repository stores AI-agent workflows once in [`skills/`](../../skills/),
using the open `SKILL.md` Agent Skills format. Each skill has YAML frontmatter
for discovery and a focused workflow that links to the detailed project
contract it applies.

## Supported discovery paths

The canonical skill folders are linked into the standard project-level paths
used by common coding agents:

| Path | Agents |
| --- | --- |
| `.agents/skills/` | Codex, Cursor, GitHub Copilot, OpenCode, and other compatible agents |
| `.claude/skills/` | Claude Code |
| `.gemini/skills/` | Gemini CLI |
| `.github/skills/` | GitHub Copilot |
| `.opencode/skills/` | OpenCode |

Some agents support more than one of these locations. The duplicate discovery
paths are symlinks to the same canonical folders, so the instructions cannot
drift.

Agents that do not discover skills automatically should follow `AGENTS.md` and
open the relevant `skills/<name>/SKILL.md` manually.

## Maintaining skills

Edit only the canonical files under `skills/`; do not replace a discovery
symlink with a copied skill. New skills must use a lowercase, hyphenated folder
name and contain a `SKILL.md` with `name` and `description` frontmatter.

On Windows, enable Developer Mode and clone with symlink support:

```powershell
git clone -c core.symlinks=true <repository-url>
```

If symlinks are unavailable, copy each canonical skill folder into the skill
directory recognized by the chosen agent.
