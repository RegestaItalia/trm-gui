---
name: trm-react-hook-ref-safety
description: Safely edit TRM GUI React pages, components, and UI wrappers involving hooks, conditional rendering, Radix UI, asChild, slots, or forwarded refs. Use to prevent hook-order regressions and ref warnings while preserving layout and styling.
---

# TRM React hook and ref safety

Before editing an affected React surface, read the repository's
[React hook and ref safety guidance](../../docs/development/react-hook-ref-safety.md)
in full and treat it as the source of truth.

Inventory hooks and conditional returns before editing. Keep the hook list
stable across renders, put guards inside effects, and make Radix-facing wrapper
components ref-safe with `React.forwardRef` when the primitive may attach a
ref. Preserve the existing DOM structure and styling.

Rebuild the affected application after the change and verify that hook-order or
ref warnings are gone. Report any verification that could not be completed.
