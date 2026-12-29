# Action Logging Contract

This document defines what "treat this as an action" means in this app.

Do not invent a new action logging flow unless it is explicitly requested. New action-like work should be classified into one of the action types below and reuse the existing logger, inquirer, worker, session, toast, and logs-page behavior for that type.

## Common Rules

An action leaves a log.

An action that can emit TRM logs must run with an active `GuiLogger` or `StartupLogger` attached before the worker call begins. Worker logger events are the source of truth for action messages. Do not add duplicate main-process loading, success, or error messages unless explicitly requested.

Logger events should be handled as follows:

- If the inquirer/logger page is currently visible, show the event there.
- Otherwise show non-debug user-facing events as toasts.
- Always keep the events associated with the action log session so they appear in the Logs page.
- Debug logs may be written and stored, but they should not be shown as normal user-facing toast messages.

Action sessions must survive event timing races. If a logger event arrives after an action's UI state has already settled, group it back into the session by matching `logSessionId` or `logFilePath`.

## Startup Action

Startup, also called initialize, is a special one-of-a-kind action.

It happens during the splash screen. It loads whatever is required for startup, especially the worker/runtime initialization, and then it is done. This startup logging flow must not be recreated for other actions.

Expected behavior:

- Runs during splash before the renderer is shown.
- Uses `StartupLogger`.
- Creates one startup log session.
- Appears in the Logs page.
- Must not be used again after startup completes.
- Must not reload TRM runtime state from Electron main. TRM runtime initialization belongs in `TrmNodeWorker`.

## Worker Primitive Actions

Worker primitive actions perform app-level work by calling TRM primitives from inside `TrmNodeWorker`. Examples include connecting to a system, connecting to a registry, and refreshing dashboard data from `trm-core`.

Expected behavior:

- Execute TRM/Core work only inside `TrmNodeWorker`.
- Attach a `GuiLogger` before calling the worker.
- Create a file-backed log session from start to end.
- Do not switch UI immediately when the action starts.
- Before the first inquirer prompt, store non-debug messages in the action session and show them as toasts without changing pages.
- Show the inquirer/logger page only after the action emits an inquirer prompt. Once opened for that action, subsequent non-terminal messages may appear there until the action ends.
- When the action finishes, do not show the command action-result page. Show primitive success and error outcomes as toasts even if the action opened the inquirer/logger page.
- If the logger/inquirer page is visible for a different foreground action, primitive-action messages still belong to the primitive action and should show as toasts unless that primitive action itself has opened the logger/inquirer page.
- Keep the action entry in the Logs page.

Do not add main-process log messages to make these actions feel active. If a message should exist, emit it from the worker-side logic.

For a background primitive action triggered after another action, use a detached background log session. Do not append its messages to the foreground command's logger entries.

## UI Interaction Locking

Use shared shell-level action state instead of wiring ad hoc `disabled` flags on individual pages.

- While the inquirer/logger page is shown for a TRM client action, block interaction with shell surfaces outside the active view: sidebar navigation, header buttons, activity/toast controls, and page content rendered outside that view.
- While a primitive connection action is running, block both connection buttons so the inactive side cannot be toggled mid-flight, even before the logger page is visible.
- Prefer a top-level surface wrapper keyed to the active inquirer/logger view and a shared `blocked` prop on reusable connection components, so new controls inherit the lock.
- Keep the active inquirer/logger view interactive while the foreground action is running.

## TRM Client Actions

TRM client actions execute command metadata/actions through `trm-client` in `TrmNodeWorker`, normally through `runCommandHandler`.

Expected behavior:

- Execute `trm-client` only inside `TrmNodeWorker`.
- Attach `GuiLogger` and `GuiInquirer` before calling the worker.
- Create a file-backed log session.
- Switch directly to the inquirer/logger page as the action starts.
- Keep all worker logger and inquirer events in that page while active.
- When the action finishes, show the command action-result page in the inquirer/logger UI.
- Keep the action entry in the Logs page.

## Adding A New Action

Before implementing a new action:

1. Classify it as startup, worker primitive, or TRM client.
2. Reuse the corresponding existing entry point and session behavior.
3. Make sure logs come from the worker-side source of truth unless the action is explicitly Electron-only.
4. Make sure the Logs page receives the same session and events as the toast/logger UI.
5. Make sure detached primitive logs use their own session and do not contaminate a foreground command result UI.
6. Apply shell-level interaction blocking while the inquirer/logger page is visible and shared connection-surface blocking for primitive connection actions.
7. Build and verify the renderer and main-process TypeScript after the change.
8. Do not add a fourth action type without explicit approval.
