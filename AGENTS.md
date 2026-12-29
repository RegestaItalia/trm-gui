# Agent guidance

Project-specific workflows are packaged as Agent Skills in [`skills/`](skills/).
Load the relevant skill before making changes:

- `trm-action-logging` when adding or changing application actions.
- `trm-react-hook-ref-safety` when editing React pages, components, or UI
  wrappers that use hooks, conditional returns, Radix UI, `asChild`, or
  forwarded refs.
- `trm-responsive-layout` when adding or changing page layouts, tables, lists,
  scrollable areas, toolbars, dialogs, or anything sized from the window.

Agents without native Agent Skills support must read the matching `SKILL.md`
from [`skills/`](skills/) and follow it as repository instructions.
