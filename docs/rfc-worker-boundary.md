# RFC Worker Boundary

## Problem

Electron main is not a safe runtime for SAP RFC native calls.

`trm-client` and `trm-core` can eventually load `node-rfc` when a user selects an RFC SAP connection. Some SAP RFC function modules return binary data such as RAW/XSTRING fields. In a normal Node.js process this is valid, but inside Electron the native addon can surface those values as external buffers that Electron rejects with:

```text
Error: External buffers are not allowed
```

This can happen before JavaScript receives a rejected promise, so local `try/catch` or `.catch()` around a `trm-core` API call may not run. We saw this with `/ATRM/GET_INSTALLED_PACKAGES`, but the risk is not specific to that function module. Any `trm-client` or `trm-core` API that internally reaches `node-rfc` may hit the same class of failure.

## Constraint

Do not execute SAP RFC-backed `trm-client` or `trm-core` work in the Electron main process.

Electron main may:

- manage windows, IPC handlers, and UI state
- broker logs and inquirer prompts
- call non-RFC registry/HTTP flows where they are known not to touch `node-rfc`
- start and communicate with the TRM Node worker

Electron main must not:

- connect an RFC system directly
- call `Core.SystemConnector.*` directly for SAP operations
- run TRM action handlers directly if they may internally use `Core.SystemConnector`
- workaround a specific RFC function module by hiding backend capabilities or changing TRM behavior

## Current Design

SAP/TRM operations run in a normal Node child process:

- `src/main/trm/TrmNodeWorker.ts`

Electron main talks to that process through:

- `src/main/trm/TrmWorkerHost.ts`
- `src/main/trm/workerProtocol.ts`

The worker owns:

- `Core.SystemConnector.systemConnector`
- the live SAP connection
- the installed `TrmPackage[]` cache
- execution of command handlers that may call `trm-core`
- its own initialized `GlobalContext`, plugin hooks, registry aliases, and TRM module state

Electron main owns:

- the `BrowserWindow`
- renderer IPC
- `GuiLogger`
- `GuiInquirer`
- log files and session metadata

Logs and prompts are bridged over process IPC. The worker sends logger method calls and inquirer questions to Electron main; Electron main forwards them to the renderer and sends answers back.

## Startup Initialization

The worker is a separate Node process, so it has separate module state from Electron main. Even though the app already initializes TRM during the splash screen, the worker must initialize its own `trm-client`/`trm-core` context too.

This worker initialization should happen during the same splash startup phase, not lazily when the user clicks "Connect to SAP System". Connecting should only select/open the system connection and load packages.

## `node-rfc` Is Optional

Global `node-rfc` is not mandatory for TRM.

Existing `trm-client` and `trm-core` logic decides which connection options are available. If `node-rfc` is missing, RFC connection choices should simply not be shown, as in the CLI. The worker boundary must not force-install, force-load, or require `node-rfc` at app startup.

The worker may load `node-rfc` only as a consequence of normal TRM behavior, for example after the user selects an RFC connection. If `node-rfc` is absent, the normal TRM connection-selection behavior should remain authoritative.

## Rule For Future Changes

When adding a feature that calls `trm-client` or `trm-core`, assume it may eventually call SAP RFC unless it is clearly registry-only or filesystem-only.

Use the worker for:

- SAP system connection
- dashboard/package data from a SAP system
- install/update/publish/import/compare/content-style actions
- any command handler that might call `Core.SystemConnector`
- any API whose internals are uncertain

Do not add one-off bypasses such as:

- skipping `/ATRM/GET_INSTALLED_PACKAGES`
- hiding `/ATRM/IF_SERVER`
- replacing backend APIs with fallback reads

Those bypasses change TRM behavior and only fix one symptom. The process boundary fixes the class of failures.

## Packaged App Note

Development launches resolve a normal Node runtime with:

1. `TRM_NODE_PATH`
2. `npm_node_execpath`
3. `node`

Packaged builds ship a pinned, checksum-verified normal Node runtime in the app
resources. `TRM_NODE_PATH` may explicitly override that bundled runtime.
Electron main and renderer files are stored in `app.asar`, while the standalone
worker tree and production `node_modules` are placed in `app.asar.unpacked`.
The worker path must always resolve to the unpacked tree because a normal Node
runtime cannot load JavaScript from Electron's ASAR virtual filesystem.
The worker also restores standard user Node/npm installation directories to its
`PATH`, because GUI applications launched outside a shell do not normally
inherit Homebrew, nvm, Volta, fnm, or Windows npm paths. This is required for
`trm-client` to locate optional globally installed packages such as `node-rfc`.

Never run the worker with Electron's embedded Node runtime or set
`ELECTRON_RUN_AS_NODE`, because that reintroduces the external-buffer failure
mode.

## Build-specific registry package name

Release builds inject `trmRegistryPackageName` into the packaged `package.json`
with electron-builder `extraMetadata`. Electron main reads that exact build
value and passes it to the worker as `TRM_GUI_REGISTRY_PACKAGE_NAME`.

The update lookup must use this injected value directly. Do not derive registry
package names from `process.platform`, `process.arch`, or the host operating
system, because the package identity belongs to the installer build:

- Windows x64: `trm-gui-win-x64`
- macOS ARM64: `trm-gui-macos-arm64`
- macOS Intel x64: `trm-gui-macos-x64`
