---
name: trm-responsive-layout
description: Make TRM GUI pages, tables, trees, dialogs, and other UI elements fit the window at any size and follow window resizes, so nothing is cut off or needs the window enlarged. Use whenever adding or changing a page layout, a table or list, a scrollable area, a toolbar, or anything sized from the window.
---

# TRM responsive layout

Before adding or changing a layout, read the repository's
[responsive layout guidance](../../docs/development/responsive-layout.md) in
full and treat it as the source of truth.

Size growing content from the space its flex column leaves (`min-h-0 flex-1`),
not from fixed or viewport heights; give flex children `min-w-0`/`min-h-0`;
center overflowing content with `m-auto`, never `items-center justify-center`;
scroll tables inside their card; fit paginated tables with `useFittedPageSize`;
let toolbars wrap; recompute any measured size on resize with `ResizeObserver`.

After the change, build the application and check the surface at a small (about
800×480), a medium and a large window, and while resizing. Report any check that
could not be completed.
