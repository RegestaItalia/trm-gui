# UI-aware inquirer: future candidates

As of 2026-09-28. This lists the prompts and command arguments that could still get a GUI-specific
rendering, after UI branches shipped for post activities, dependencies, keywords, authors, customizing transports,
import customizing, readme, changelog and engines.

## How the mechanism works

- **UI flag.** `Inquirer.isUi()` (trm-commons) is `true` when the active inquirer is a GUI.
  - `CliInquirer` takes `ui: boolean = false`.
  - `WorkerInquirer` and `GuiInquirer` return `true`.
- **UI branch.** Code that needs a different flow uses `if (Inquirer.isUi()) { … } else { existing CLI code }`.
  The CLI branch stays verbatim.
- **`Question.ui`.** A generic widget the GUI renders in place of the question type:
  - `table`: columns with a type (`string`, `number`, `boolean`, `select` or `table` for nested rows).
    Columns can be required, have a max length or case, carry a `valueHelp`, or have a `validate` function.
  - `tags`: a string array.
  - `markdown`: a text editor with preview; the answer is the string.

  The answer is the structured value, not a string.
- **`ValueHelp`.** A generic, paged list of values.
  - Its `handler(ctx)` receives `search`, `offset`, `limit`, `row`, `parentRows` and `values`,
    and returns `{ rows, hasMore }`.
  - Handlers stay in the worker. The GUI requests pages over IPC and loads lazily on scroll.
- **Where values are checked.** `normalizeUiValue` / `validateUiValue` (trm-commons) run in the process that
  owns the question, never in the renderer.
- **Paged reads.** `readTable(..., paging)` (trm-core) passes `rowskips` / `rowcount` to `RFC_READ_TABLE`.
  REST needs trm-rest with the `read_table` paging fields.

Conventions: generic column definitions only; no domain-specific widgets. No `package.json` or changelog
edits as part of feature work.

## Candidates

| # | Candidate | Location | CLI today | Proposed GUI | Needs |
| --- | --- | --- | --- | --- | --- |
| 1 | SAP entries | trm-core `src/actions/publish/setManifestValues.ts` (step 6, `sapEntries`) | confirm + `editor` JSON `{ [table]: Record<string,string>[] }` | Grouped tables: one addable group per table name, dynamic field columns | New `ui` kind (e.g. `tableGroups`) or a table-name column + key/value nested table |
| 2 | Install devclass renames | trm-core `src/actions/install/setInstallDevclass.ts:97` | N `input` prompts, one per original package | `table`: read-only "Original", editable "Install as" with a devclass value help | Read-only column flag; paged devclass handler |
| 3 | Release devclass | trm-core `src/actions/publish/init.ts:275` | `input` "ABAP package" | `input` + `valueHelp` of system devclasses | Paged devclass handler (TDEVC) |

## Notes per candidate

1. **SAP entries.** `validate` requires an object whose values are arrays of non-null objects.
   `Manifest.normalize` throws otherwise. Columns vary per table; DDIC field lookup (`getTableKeys`) could seed them.
2. **Devclass renames.** Cross-row rule at `setInstallDevclass.ts:165`: if any value starts with `$`, all must.
   Put it in a question-level check after the table answer.
3. **Release devclass.** The current input has async validation and is uppercased. Keep both in the UI branch.

## Shipped: engines (publish)

trm-core `src/actions/publish/setManifestValues.ts` (step 6), with converters and columns in `src/actions/publish/enginesUi.ts`:

- The flow starts with a confirm. Then there is one `table` screen per section: components, products, SAP Notes and table
  conditions. It is prefilled from the current engines, or from `getSystemEngines()`.
- Components and products have a "Not installed" `boolean` (`false`) and nested constraint rows: none means `true`,
  one means an object, several mean an array (OR). Table conditions use a `select` for the operator (empty = `EQ`).
- No value helps: names and values are free text, not limited to the connected system.
- `anyOf` stays a JSON `editor` (confirm + editor); `[]` removes it.
- Each table has a question-level `validate`: duplicate names, and the strict `validateEngines` of the section.
  Unknown engine checks are kept untouched.

## Known limitations from the first pass

- **Old trm-rest.** It ignores paging; the client trims the result to `limit`. If the total row count equals
  `limit + 1`, the second page repeats rows.
- **Unverified SAP tables.** The post-activity queries assume `SEOCOMPO` (`CMPNAME = 'TRM_PA'`), `SEOCLASSTX`,
  `SEOSUBCODF` (`PARDECLTYP = '0'`, `VERSION = '1'`) and `SEOSUBCOTX`. They have not been checked on a system.
- **Descriptions query.** It uses an `OR` chain; option lines over 72 characters are now split at `OR` in both
  clients.
- **Worker errors.** Validation errors from the worker come back as a re-prompt: the message is appended to the
  question text. Only main-process checks (required, max length) show inline.
- **`select` in the GUI.** It is now a multi-choice checklist returning an array, matching `inquirer-select-pro`
  in the CLI (`multiple` defaults to `true`).
- **Retained customizing descriptions.** In the customizing transports table, rows carried over from the latest
  release keep their old description; edits to it are ignored, as in the CLI. A generic read-only cell or row
  flag would make this visible.
