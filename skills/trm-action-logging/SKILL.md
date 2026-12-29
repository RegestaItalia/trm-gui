---
name: trm-action-logging
description: Add or change TRM GUI application actions while preserving worker execution, logging sessions, inquirer behavior, toasts, result views, and interaction locking. Use whenever work introduces or modifies startup, worker primitive, or trm-client actions.
---

# TRM action logging

Before changing an application action, read the repository's
[action logging contract](../../docs/action-logging-contract.md) in full and
treat it as the source of truth.

Classify the work as a startup action, worker primitive action, or TRM client
action before implementation. Reuse the corresponding logger, worker,
inquirer, session, toast, and result behavior. Do not introduce a fourth action
type or a parallel logging path unless the user explicitly requests it.

After the change, run the renderer and main-process TypeScript builds described
by the contract. Report any verification that could not be completed.
