import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronsDownUp, ChevronsUpDown, FileSpreadsheet, Info, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AnsiText, stripAnsi } from './AnsiText';
import { buildXlsWorkbookContent, type XlsSheet } from '../lib/xlsExport';

/**
 * Tree logged with tabular data (trm-core `TreeTableLog`): a node with `columns` is a table whose rows
 * are its children, each row's `cells` aligned with those columns; `layout: 'tabs'` shows each child as a tab.
 * `info` explains how to read the tree or a tab.
 */
interface TreeTableNode {
  text?: string;
  layout?: 'tabs';
  info?: string;
  columns?: string[];
  cells?: string[];
  children?: TreeTableNode[];
}

interface TreeTableRow {
  id: string;
  depth: number;
  cells: string[];
  path: string[];
  children: TreeTableRow[];
}

interface TreeTableTab {
  id: string;
  title: string;
  info?: string;
  columns: string[];
  rows: TreeTableRow[];
}

function isNode(value: unknown): value is TreeTableNode {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function nodeChildren(node: TreeTableNode): TreeTableNode[] {
  return Array.isArray(node.children) ? node.children.filter(isNode) : [];
}

/** Whether a logged tree carries tabular data and should be rendered by {@link LoggerTreeTable}. */
export function isTreeTableData(value: unknown): boolean {
  if (!isNode(value)) return false;
  if (Array.isArray(value.columns)) return true;
  return value.layout === 'tabs' && nodeChildren(value).some(child => Array.isArray(child.columns));
}

function toRows(nodes: TreeTableNode[], columns: number, depth: number, parentId: string, parentPath: string[]): TreeTableRow[] {
  return nodes.map((node, index) => {
    const id = `${parentId}.${index}`;
    const cells = Array.isArray(node.cells)
      ? node.cells.map(cell => (cell === null || cell === undefined ? '' : String(cell)))
      : [stripAnsi(node.text || '')];
    const padded = Array.from({ length: columns }, (_, i) => cells[i] ?? '');
    const path = [...parentPath, padded[0]];
    return { id, depth, cells: padded, path, children: toRows(nodeChildren(node), columns, depth + 1, id, path) };
  });
}

function toTab(node: TreeTableNode, id: string): TreeTableTab {
  const columns = Array.isArray(node.columns) && node.columns.length > 0 ? node.columns.map(String) : ['Name'];
  const info = typeof node.info === 'string' && node.info.trim() ? node.info : undefined;
  return { id, title: stripAnsi(node.text || ''), info, columns, rows: toRows(nodeChildren(node), columns.length, 0, id, []) };
}

function normalizeTabs(data: unknown): TreeTableTab[] {
  if (!isNode(data)) return [];
  if (data.layout === 'tabs') return nodeChildren(data).map((child, index) => toTab(child, `t${index}`));
  return [toTab(data, 't0')];
}

function walk(rows: TreeTableRow[], visit: (row: TreeTableRow) => void): void {
  rows.forEach(row => {
    visit(row);
    walk(row.children, visit);
  });
}

function matches(row: TreeTableRow, query: string): boolean {
  return row.cells.some(cell => cell.toLowerCase().includes(query));
}

/** Ids of the rows matching the query and of their ancestors, so matches are shown in context. */
function filterRows(rows: TreeTableRow[], query: string): Set<string> {
  const visible = new Set<string>();
  const visit = (row: TreeTableRow): boolean => {
    const childMatch = row.children.map(visit).some(Boolean);
    if (childMatch || matches(row, query)) {
      visible.add(row.id);
      return true;
    }
    return false;
  };
  rows.forEach(visit);
  return visible;
}

function flattenVisible(
  rows: TreeTableRow[],
  expanded: Set<string>,
  filtered: Set<string> | null,
): TreeTableRow[] {
  const result: TreeTableRow[] = [];
  const visit = (row: TreeTableRow): void => {
    if (filtered && !filtered.has(row.id)) return;
    result.push(row);
    // while filtering, rows leading to a match are opened
    const open = filtered ? row.children.some(child => filtered.has(child.id)) : expanded.has(row.id);
    if (open) row.children.forEach(visit);
  };
  rows.forEach(visit);
  return result;
}

function toSheet(tab: TreeTableTab): XlsSheet {
  const rows: XlsSheet['rows'] = [];
  walk(tab.rows, row => rows.push({ cells: [...row.cells, row.path.slice(0, -1).join(' > ')], indent: row.depth }));
  return { name: tab.title, header: [...tab.columns, 'Path'], rows };
}

function InfoParagraphs({ text }: { text: string }): JSX.Element {
  return (
    <div className="space-y-2">
      {text.split(/\n\s*\n/).map((paragraph, index) => (
        <p key={index} className="whitespace-pre-wrap text-muted-foreground">{paragraph.trim()}</p>
      ))}
    </div>
  );
}

/** Explains the data (from the logged `info`) and how to use the tree table. */
function TreeTableInfoDialog({ open, onOpenChange, title, info, tabs }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  info?: string;
  tabs: TreeTableTab[];
}): JSX.Element {
  const tabsWithInfo = tabs.filter(tab => tab.info);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100vh-4rem)] flex-col overflow-hidden sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>How to read this table</DialogTitle>
          {title && <DialogDescription>{title}</DialogDescription>}
        </DialogHeader>
        <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
          {info && <InfoParagraphs text={info} />}
          {tabsWithInfo.map(tab => (
            <section key={tab.id} className="space-y-1">
              <h3 className="text-sm font-semibold">{tab.title}</h3>
              <InfoParagraphs text={tab.info!} />
            </section>
          ))}
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">Using the table</h3>
            <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
              {tabs.length > 1 && <li>Each tab is a category; the number in its title counts its top-level rows.</li>}
              <li>Rows with an arrow have children: click the row to expand or collapse it, or use Expand all / Collapse all.</li>
              <li>Filter shows the rows containing the text in any column, together with the rows they belong to.</li>
              <li>Export XLS saves {tabs.length > 1 ? 'every tab as a worksheet' : 'the table'}: rows are indented by level and the Path column lists the rows they belong to.</li>
            </ul>
          </section>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function exportFileName(title: string): string {
  const name = title.replace(/[<>:"/\\|?*\u0000-\u001F]/g, '').trim();
  return `${name || 'export'}.xls`;
}

function TreeTableBody({ tab, expanded, onToggle, query }: {
  tab: TreeTableTab;
  expanded: Set<string>;
  onToggle: (id: string) => void;
  query: string;
}): JSX.Element {
  const visibleRows = useMemo(() => {
    const filtered = query ? filterRows(tab.rows, query) : null;
    return flattenVisible(tab.rows, expanded, filtered);
  }, [tab, expanded, query]);

  return (
    <div className="h-full overflow-auto overscroll-contain">
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-muted">
          <tr className="border-b border-border text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {tab.columns.map((column, index) => (
              <th key={`${column}-${index}`} className="whitespace-nowrap px-3 py-2 text-left">
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {visibleRows.map(row => {
            const hasChildren = row.children.length > 0;
            const open = query ? true : expanded.has(row.id);
            return (
              <tr
                key={row.id}
                className={`border-b border-border/60 last:border-b-0 ${hasChildren ? 'cursor-pointer hover:bg-muted/50' : ''}`}
                onClick={() => {
                  if (hasChildren && !query) onToggle(row.id);
                }}
              >
                {row.cells.map((cell, columnIndex) => (
                  <td
                    key={columnIndex}
                    className={`px-3 py-1.5 align-top ${columnIndex === 0 ? 'text-foreground' : 'whitespace-nowrap text-muted-foreground'}`}
                  >
                    {columnIndex === 0 ? (
                      <span className="flex items-start gap-1.5" style={{ paddingLeft: `${row.depth * 18}px` }}>
                        {hasChildren ? (
                          open
                            ? <ChevronDown size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                            : <ChevronRight size={14} className="mt-0.5 shrink-0 text-muted-foreground" />
                        ) : (
                          <span className="w-[14px] shrink-0" />
                        )}
                        <span className="min-w-0 break-words">{cell || '-'}</span>
                      </span>
                    ) : (
                      cell
                    )}
                  </td>
                ))}
              </tr>
            );
          })}
          {visibleRows.length === 0 && (
            <tr>
              <td colSpan={Math.max(1, tab.columns.length)} className="px-4 py-8 text-center text-sm text-muted-foreground">
                {query ? 'No matching rows' : 'No rows'}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Horizontally scrolling strip of tab triggers. The scroll is reachable without a trackpad or a visible
 * scrollbar: arrows appear on the overflowing sides, the vertical mouse wheel scrolls sideways, and the
 * active tab is scrolled into view.
 */
function TabStrip({ activeId, children }: { activeId: string; children: ReactNode }): JSX.Element {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ left: false, right: false });

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return undefined;
    let frame = 0;
    const measure = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const left = scroller.scrollLeft > 1;
        const right = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 1;
        setOverflow(previous => (previous.left === left && previous.right === right ? previous : { left, right }));
      });
    };
    const onWheel = (event: WheelEvent): void => {
      if (scroller.scrollWidth <= scroller.clientWidth || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return;
      event.preventDefault();
      scroller.scrollLeft += event.deltaY;
    };
    const resizeObserver = new ResizeObserver(measure);
    resizeObserver.observe(scroller);
    if (scroller.firstElementChild) resizeObserver.observe(scroller.firstElementChild);
    scroller.addEventListener('scroll', measure, { passive: true });
    scroller.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('resize', measure);
    measure();
    return () => {
      cancelAnimationFrame(frame);
      resizeObserver.disconnect();
      scroller.removeEventListener('scroll', measure);
      scroller.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const active = scrollerRef.current?.querySelector<HTMLElement>('[data-state="active"]');
    active?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [activeId]);

  const scrollBy = (direction: -1 | 1): void => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollBy({ left: direction * Math.max(120, scroller.clientWidth * 0.75), behavior: 'smooth' });
  };

  return (
    <div className="flex shrink-0 items-center gap-1 border-b border-border px-1 py-2">
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={`shrink-0 text-muted-foreground ${overflow.left || overflow.right ? '' : 'hidden'}`}
        disabled={!overflow.left}
        aria-label="Scroll tabs left"
        onClick={() => scrollBy(-1)}
      >
        <ChevronLeft size={14} />
      </Button>
      <div ref={scrollerRef} className="min-w-0 flex-1 overflow-x-auto px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {children}
      </div>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={`shrink-0 text-muted-foreground ${overflow.left || overflow.right ? '' : 'hidden'}`}
        disabled={!overflow.right}
        aria-label="Scroll tabs right"
        onClick={() => scrollBy(1)}
      >
        <ChevronRight size={14} />
      </Button>
    </div>
  );
}

/**
 * Logged tree with tabular data, as tabs of expandable tree tables exportable to XLS.
 * The rows scroll inside the height the component gets: size it from its container (`className`).
 */
export function LoggerTreeTable({ data, className = 'h-[min(60vh,560px)]' }: {
  data: unknown;
  /** Height of the component; the rows scroll within it. */
  className?: string;
}): JSX.Element {
  const tabs = useMemo(() => normalizeTabs(data), [data]);
  const title = isNode(data) ? data.text || '' : '';
  const info = isNode(data) && typeof data.info === 'string' && data.info.trim() ? data.info : undefined;
  const [infoOpen, setInfoOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<string>(() => tabs.find(tab => tab.rows.length > 0)?.id ?? tabs[0]?.id ?? '');
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [filter, setFilter] = useState('');
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const query = filter.trim().toLowerCase();
  const currentTab = tabs.find(tab => tab.id === activeTab) ?? tabs[0];
  const rowCount = useMemo(() => {
    let count = 0;
    if (currentTab) walk(currentTab.rows, () => { count++; });
    return count;
  }, [currentTab]);

  const toggle = (id: string): void => {
    setExpanded(previous => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const setAllExpanded = (open: boolean): void => {
    if (!currentTab) return;
    setExpanded(previous => {
      const next = new Set(previous);
      walk(currentTab.rows, row => {
        if (row.children.length === 0) return;
        if (open) next.add(row.id);
        else next.delete(row.id);
      });
      return next;
    });
  };

  const exportToXls = async (): Promise<void> => {
    setExporting(true);
    setExportMessage(null);
    try {
      const fileName = exportFileName(stripAnsi(title));
      const picked = await window.electronAPI.pickFile({
        pickerType: 'save',
        defaultName: fileName,
        extensions: ['xls'],
      });
      if (picked.canceled || !picked.filePath) return;
      const result = await window.electronAPI.writeTextFile({
        filePath: picked.filePath,
        content: buildXlsWorkbookContent(tabs.map(toSheet)),
      });
      setExportMessage(result.success ? `Exported ${picked.filePath.split(/[\\/]/).pop()}` : result.error || 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className={`flex w-full min-w-0 flex-col overflow-hidden rounded-md border border-border bg-card/80 text-left shadow-sm ${className}`}>
      <Tabs value={currentTab?.id ?? ''} onValueChange={setActiveTab} className="min-h-0 flex-1 gap-0">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border px-3 py-2">
          <div className="flex min-w-0 items-center gap-1">
            {title && (
              <span className="min-w-0 truncate text-sm font-medium text-foreground"><AnsiText text={title} /></span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label="How to read this table"
              title="How to read this table"
              onClick={() => setInfoOpen(true)}
            >
              <Info size={14} />
            </Button>
          </div>
          <div className="relative w-full max-w-[220px]">
            <Search size={14} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={filter}
              onChange={event => setFilter(event.target.value)}
              placeholder="Filter"
              className="h-7 pl-8"
            />
          </div>
        </div>
        {tabs.length > 1 && (
          <TabStrip activeId={currentTab?.id ?? ''}>
            <TabsList>
              {tabs.map(tab => (
                <TabsTrigger
                  key={tab.id}
                  value={tab.id}
                  className="flex-none px-2.5"
                >
                  {tab.title}
                </TabsTrigger>
              ))}
            </TabsList>
          </TabStrip>
        )}
        {tabs.map(tab => (
          <TabsContent key={tab.id} value={tab.id} className="mt-0 min-h-0 flex-1">
            <TreeTableBody tab={tab} expanded={expanded} onToggle={toggle} query={query} />
          </TabsContent>
        ))}
      </Tabs>
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border bg-muted/20 px-3 py-2">
        <span className="min-w-0 truncate text-xs text-muted-foreground">
          {exportMessage || `${rowCount} row${rowCount === 1 ? '' : 's'}`}
        </span>
        <div className="flex items-center gap-2">
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" disabled={!!query} onClick={() => setAllExpanded(true)}>
            <ChevronsUpDown size={14} />
            Expand all
          </Button>
          <Button type="button" variant="ghost" size="sm" className="gap-1.5" disabled={!!query} onClick={() => setAllExpanded(false)}>
            <ChevronsDownUp size={14} />
            Collapse all
          </Button>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={exporting || tabs.length === 0} onClick={exportToXls}>
            <FileSpreadsheet size={14} />
            {exporting ? 'Exporting...' : 'Export XLS'}
          </Button>
        </div>
      </div>
      <TreeTableInfoDialog open={infoOpen} onOpenChange={setInfoOpen} title={stripAnsi(title)} info={info} tabs={tabs} />
    </div>
  );
}
