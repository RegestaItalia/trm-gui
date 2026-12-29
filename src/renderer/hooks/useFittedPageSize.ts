import { useEffect, useRef, useState } from 'react';

const DEFAULT_ROW_HEIGHT = 41;

function isDataRow(row: HTMLTableRowElement): boolean {
  // placeholder rows ("No rows", spanning every column) don't tell the height of a data row
  return row.cells.length > 1 || (row.cells[0]?.colSpan ?? 1) === 1;
}

/**
 * Rows of a paginated table that fit, without scrolling, in the space its page leaves to it; recomputed
 * whenever the window, that space or the table chrome (toolbar, header, footer) resize.
 *
 * - `areaRef`: the slot the table card is laid out in; it must get its height from the layout
 *   (`min-h-0 flex-1` in a `h-full` flex column), not from its content.
 * - `contentRef`: the table card inside the slot.
 * - `bodyRef`: the `tbody` holding the rows.
 */
export function useFittedPageSize({ min = 3, max = 100, fallback = 10 }: { min?: number; max?: number; fallback?: number } = {}) {
  const [area, areaRef] = useState<HTMLElement | null>(null);
  const [content, contentRef] = useState<HTMLElement | null>(null);
  const [body, bodyRef] = useState<HTMLTableSectionElement | null>(null);
  const [pageSize, setPageSize] = useState(fallback);
  // tallest row seen at the current width: only grows, so a page of taller rows can't make the size oscillate
  const rowHeightRef = useRef({ width: 0, height: 0 });

  useEffect(() => {
    if (!area || !content || !body) return undefined;
    let frame = 0;

    const measure = (): void => {
      frame = 0;
      if (!area.isConnected || !content.isConnected || !body.isConnected) return;
      const width = area.clientWidth;
      if (rowHeightRef.current.width !== width) rowHeightRef.current = { width, height: 0 };
      const rows = Array.from(body.rows).filter(isDataRow);
      const measured = Math.max(0, ...rows.map(row => row.getBoundingClientRect().height));
      rowHeightRef.current.height = Math.max(rowHeightRef.current.height, measured);
      const rowHeight = rowHeightRef.current.height || DEFAULT_ROW_HEIGHT;

      const style = getComputedStyle(area);
      const available = area.clientHeight - parseFloat(style.paddingTop || '0') - parseFloat(style.paddingBottom || '0');
      const chrome = content.getBoundingClientRect().height - body.getBoundingClientRect().height;
      const next = Math.min(max, Math.max(min, Math.floor((available - chrome) / rowHeight)));
      setPageSize(previous => (previous === next ? previous : next));
    };

    const schedule = (): void => {
      if (!frame) frame = requestAnimationFrame(measure);
    };

    const observer = new ResizeObserver(schedule);
    observer.observe(area);
    observer.observe(content);
    window.addEventListener('resize', schedule);
    schedule();
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
    };
  }, [area, content, body, min, max]);

  return { pageSize, areaRef, contentRef, bodyRef };
}
