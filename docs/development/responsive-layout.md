# Responsive layout

Every surface must fit the window it is shown in, at any size the user resizes it to. Content is
never cut off and the user never has to enlarge the window to reach it: what doesn't fit scrolls
inside a dedicated, visible area. Sizes that depend on the window are recomputed whenever the
window, or the element they depend on, resizes, not only on mount.

## How the shell is laid out

- The header (48px) and the sidebar (264px) are fixed. `main` is exactly the rest of the window
  (`h-[calc(100vh-48px)] overflow-hidden`).
- Routed pages render inside a `h-full overflow-y-auto p-5` surface; the logger/inquirer page
  fills `main` (`absolute inset-0`).
- A page that wants to fill the window is a `flex h-full min-h-0 flex-col`: fixed parts
  (title, toolbars, metrics) are `shrink-0`, the part that holds the data is `min-h-0 flex-1` and
  scrolls (`overflow-auto`).

## Rules

1. **Size from the layout, not from guesses.** Give the growing element the space left by its
   flex column (`min-h-0 flex-1`) instead of a fixed or viewport height (`max-h-[50vh]`,
   `min-h-[calc(100vh-88px)]`) that ignores what else is on screen. A `vh` or fixed height is only
   acceptable as a cap on something that also scrolls inside.
2. **Every flex/grid child that holds wide or tall content needs `min-w-0` / `min-h-0`.** Without
   it the item's minimum size is its content and it pushes past the window instead of scrolling.
3. **Never center an overflowing container with `items-center justify-center`.** When the content
   is taller or wider than the container, the overflowing start side is clipped and can't be
   scrolled to. Center with `m-auto` on the content of a scrolling container instead: it centers
   while the content fits and scrolls once it doesn't.
4. **Tables scroll inside their card.** Wrap wide tables in `overflow-x-auto` (a card with
   `overflow-hidden` for rounded corners clips them otherwise); long tables scroll vertically in
   the data area with a sticky header. Don't break words mid-letter (`overflow-wrap:anywhere`) to
   squeeze a table.
5. **Paginated tables fit their page to the space.** Use
   [`useFittedPageSize`](../../src/renderer/hooks/useFittedPageSize.ts) instead of a constant page
   size: `areaRef` on the `min-h-0 flex-1` slot, `contentRef` on the table card, `bodyRef` on the
   `tbody`. It measures the card chrome and the rows and recomputes on window and element resize.
6. **Toolbars wrap.** Rows of buttons and filters use `flex-wrap`, so they move to a new line
   instead of being cut at the window edge; titles next to them stay visible.
7. **Measure with `ResizeObserver`.** When a size really has to be computed in code, observe the
   elements it depends on (and the window) and recompute; never compute once in an effect that
   runs on mount only. Batch measurements with `requestAnimationFrame` and make sure the result
   doesn't change what is measured, or it oscillates.
8. **Set a floor and let the parent scroll.** On very small windows give the data area a sensible
   `min-h-*` so it stays usable, and let the page surface scroll rather than shrinking it to
   nothing.
9. **Dialogs and popovers** cap their height to the window (`max-h-[calc(100vh-4rem)]`) and
   scroll their body (`min-h-0 overflow-y-auto`).

## Verify

Check the surface at a small (about 800×480), a medium and a large window, and while resizing:
nothing is clipped, nothing needs the window enlarged, the page itself doesn't scroll when the data
area is meant to, and computed sizes (page sizes, fitted heights) follow the resize. Close DevTools
first: docked, it shrinks the window content.
