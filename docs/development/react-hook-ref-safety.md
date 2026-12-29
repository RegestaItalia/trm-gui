# React hook and ref safety

Keep React render order stable and make Radix-facing wrappers ref-safe.

## Hook safety

1. Declare all hooks before any render branch that can return JSX or `null`.
2. Do not place `return` guards above later hooks in the same component.
3. If a component can render different layouts, compute the branching state first, then keep the hook list identical on every render.
4. When a `useEffect` or `useLayoutEffect` needs a guard, put the guard inside the effect instead of wrapping the hook itself.
5. Treat `src/renderer/pages/*` as high-risk for hook-order regressions when adding prefill, auto-execute, dialog, or conditional navigation flows.

## Ref safety

1. Use `React.forwardRef` for any wrapper component that may sit under a Radix `asChild` primitive or receive a primitive ref.
2. Treat these wrappers as ref-sensitive by default:
   - `Button`
   - `Badge`
   - dialog content and overlay wrappers
   - select, tooltip, popover, and tabs wrappers that forward primitives or children through Radix slots
3. Do not pass a plain function component as the child of `asChild` if the primitive may attach a ref to it.
4. If a warning mentions `Primitive.*.Slot`, inspect the child component first, then the wrapper around the Radix primitive.
5. Preserve the existing DOM structure and styling when converting to `forwardRef`.

## Edit checklist

1. Identify every hook in the component before editing it.
2. Check whether any `return` can run before the last hook.
3. Check whether any child passed to `asChild` can receive a ref.
4. Convert the relevant wrapper to `forwardRef` instead of suppressing the warning.
5. Rebuild after the change and verify the warning is gone.
