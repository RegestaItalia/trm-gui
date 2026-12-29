import { useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Braces, ChevronDown, ChevronRight, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { FloatingActionFooter } from '../components/FloatingActionFooter';

const PAGINATED_TABLE_PAGE_SIZE = 10;

interface ManifestLocationState {
  packageName?: string;
  registryName?: string;
  manifest?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function formatLabel(value: string): string {
  const normalized = value.toLowerCase();
  if (normalized === 'ns') return 'Namespace';
  if (normalized === 'replicense') return 'Repair License';

  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, char => char.toUpperCase());
}

function formatPrimitive(value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  return String(value);
}

function getTableColumns(rows: Record<string, unknown>[]): string[] {
  const keys = rows.flatMap(row => Object.keys(row));
  return [...new Set(keys)];
}

function shouldPaginateTable(name?: string): boolean {
  return name === 'sapEntries' || name === 'dependencies';
}

function ObjectArrayTable({ rows, paginated = false }: { rows: Record<string, unknown>[]; paginated?: boolean }): JSX.Element {
  const [page, setPage] = useState(0);
  const columns = getTableColumns(rows);
  const pageCount = paginated ? Math.max(1, Math.ceil(rows.length / PAGINATED_TABLE_PAGE_SIZE)) : 1;
  const safePage = Math.min(page, pageCount - 1);
  const visibleRows = paginated
    ? rows.slice(safePage * PAGINATED_TABLE_PAGE_SIZE, (safePage + 1) * PAGINATED_TABLE_PAGE_SIZE)
    : rows;

  return (
    <div className="rounded-md border border-border">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {columns.map(column => (
                <th key={column} className="px-3 py-2 text-left">{formatLabel(column)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((row, rowIndex) => (
              <tr key={safePage * PAGINATED_TABLE_PAGE_SIZE + rowIndex} className="border-b border-border/50 last:border-b-0">
                {columns.map(column => (
                  <td key={column} className="px-3 py-2 align-top text-muted-foreground">
                    {isRecord(row[column]) || Array.isArray(row[column])
                      ? <NestedValue name={column} value={row[column]} />
                      : formatPrimitive(row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {paginated && pageCount > 1 && (
        <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
          <span className="text-xs text-muted-foreground">
            {safePage * PAGINATED_TABLE_PAGE_SIZE + 1}-{Math.min(rows.length, (safePage + 1) * PAGINATED_TABLE_PAGE_SIZE)} of {rows.length}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage === 0}
              onClick={() => setPage(value => Math.max(0, value - 1))}
            >
              Previous
            </Button>
            <span className="text-xs text-muted-foreground">Page {safePage + 1} of {pageCount}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage >= pageCount - 1}
              onClick={() => setPage(value => Math.min(pageCount - 1, value + 1))}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

function isUrl(value: unknown): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value);
}

function sortManifestEntries(entries: [string, unknown][]): [string, unknown][] {
  return entries.filter(([name]) => name !== 'backwardsCompatible');
}

function sortNamespaceEntries(entries: [string, unknown][]): [string, unknown][] {
  const priority = ['ns', 'replicense', 'texts'];
  return [...entries].sort(([a], [b]) => {
    const aIndex = priority.indexOf(a);
    const bIndex = priority.indexOf(b);
    if (aIndex !== -1 || bIndex !== -1) {
      return (aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex);
    }
    return 0;
  });
}

const ENGINE_SECTION_ORDER = ['trm', 'components', 'products', 'notes', 'tables', 'anyOf'];

function formatEngineConstraint(constraint: unknown, versionKeys: string[]): string {
  if (!isRecord(constraint)) return formatPrimitive(constraint);
  const parts = versionKeys
    .filter(key => constraint[key] !== undefined && constraint[key] !== '')
    .map(key => `${key === 'sp' ? 'SP' : formatLabel(key)} ${String(constraint[key])}`);
  const extraKeys = Object.keys(constraint).filter(key => !versionKeys.includes(key));
  if (extraKeys.length > 0) parts.push(JSON.stringify(Object.fromEntries(extraKeys.map(key => [key, constraint[key]]))));
  return parts.length > 0 ? parts.join(', ') : 'Any version';
}

function EngineRequirement({ value, versionKeys, presentLabel, absentLabel }: {
  value: unknown;
  versionKeys: string[];
  presentLabel: string;
  absentLabel?: string;
}): JSX.Element {
  if (value === true) return <span>{presentLabel}</span>;
  if (value === false && absentLabel) return <span>{absentLabel}</span>;
  if (Array.isArray(value)) {
    if (value.length === 0) return <span>{presentLabel}</span>;
    return (
      <div className="flex flex-col gap-1">
        {value.map((constraint, index) => (
          <span key={index}>
            {index > 0 && <span className="mr-1 text-xs font-semibold uppercase text-muted-foreground/70">or</span>}
            {presentLabel}: {formatEngineConstraint(constraint, versionKeys)}
          </span>
        ))}
      </div>
    );
  }
  if (isRecord(value)) return <span>{presentLabel}: {formatEngineConstraint(value, versionKeys)}</span>;
  return <span>{formatPrimitive(value)}</span>;
}

function EngineTable({ headers, rows }: { headers: string[]; rows: JSX.Element[][] }): JSX.Element {
  return (
    <div className="rounded-md border border-border">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {headers.map(header => (
                <th key={header} className="px-3 py-2 text-left">{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((cells, rowIndex) => (
              <tr key={rowIndex} className="border-b border-border/50 last:border-b-0">
                {cells.map((cell, cellIndex) => (
                  <td key={cellIndex} className="px-3 py-2 align-top text-muted-foreground">{cell}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function formatTableCondition(condition: unknown): string {
  if (!isRecord(condition)) return formatPrimitive(condition);
  const op = typeof condition.op === 'string' && condition.op ? condition.op : 'EQ';
  return `${formatPrimitive(condition.field)} ${op} '${condition.value === undefined || condition.value === null ? '' : String(condition.value)}'`;
}

function EngineSection({ name, value }: { name: string; value: unknown }): JSX.Element {
  if (name === 'trm' && isRecord(value)) {
    return (
      <EngineTable
        headers={['Package', 'Version']}
        rows={Object.entries(value).map(([packageName, range]) => [
          <span className="font-medium text-foreground">{packageName}</span>,
          <span className="font-mono text-xs">{formatPrimitive(range)}</span>
        ])}
      />
    );
  }

  if ((name === 'components' || name === 'products') && isRecord(value)) {
    const versionKeys = name === 'components' ? ['release', 'sp'] : ['version'];
    return (
      <EngineTable
        headers={[name === 'components' ? 'Component' : 'Product', 'Requirement']}
        rows={Object.entries(value).map(([engineName, requirement]) => [
          <span className="font-medium text-foreground">{engineName}</span>,
          <EngineRequirement value={requirement} versionKeys={versionKeys} presentLabel="Installed" absentLabel="Not installed" />
        ])}
      />
    );
  }

  if (name === 'notes' && isRecord(value)) {
    return (
      <EngineTable
        headers={['SAP Note', 'Requirement']}
        rows={Object.entries(value).map(([note, requirement]) => [
          <span className="font-medium text-foreground">{note}</span>,
          <EngineRequirement value={requirement} versionKeys={['version']} presentLabel="Implemented" />
        ])}
      />
    );
  }

  if (name === 'tables' && Array.isArray(value)) {
    return (
      <EngineTable
        headers={['Table', 'Conditions']}
        rows={value.map(check => {
          const where = isRecord(check) && Array.isArray(check.where) ? check.where : [];
          return [
            <span className="font-medium text-foreground">{isRecord(check) ? formatPrimitive(check.table) : formatPrimitive(check)}</span>,
            where.length === 0
              ? <span>Any row</span>
              : (
                <div className="flex flex-col gap-1 font-mono text-xs">
                  {where.map((condition, index) => (
                    <span key={index}>
                      {index > 0 && <span className="mr-1 font-sans font-semibold uppercase text-muted-foreground/70">and</span>}
                      {formatTableCondition(condition)}
                    </span>
                  ))}
                </div>
              )
          ];
        })}
      />
    );
  }

  if (name === 'anyOf' && Array.isArray(value)) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">At least one of the following alternatives must be satisfied.</p>
        {value.map((alternative, index) => (
          <div key={index} className="rounded-md border border-border px-3 py-2">
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Alternative {index + 1}</div>
            <EnginesContent engines={alternative} />
          </div>
        ))}
      </div>
    );
  }

  return <NestedValue name={name} value={value} />;
}

function EnginesContent({ engines }: { engines: unknown }): JSX.Element {
  if (!isRecord(engines)) return <NestedValue value={engines} />;
  const entries = Object.entries(engines)
    .filter(([, value]) => value !== undefined && value !== null && !(Array.isArray(value) && value.length === 0) && !(isRecord(value) && Object.keys(value).length === 0))
    .sort(([a], [b]) => {
      const aIndex = ENGINE_SECTION_ORDER.indexOf(a);
      const bIndex = ENGINE_SECTION_ORDER.indexOf(b);
      return (aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex) - (bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex);
    });
  if (entries.length === 0) return <p className="mt-2 text-sm text-muted-foreground">-</p>;

  return (
    <div className="flex flex-col gap-4 pt-2">
      {entries.map(([sectionName, sectionValue]) => (
        <div key={sectionName}>
          <h4 className="mb-2 text-xs font-semibold text-muted-foreground">
            {sectionName === 'trm' ? 'TRM' : sectionName === 'notes' ? 'SAP Notes' : sectionName === 'anyOf' ? 'Any Of' : formatLabel(sectionName)}
          </h4>
          <EngineSection name={sectionName} value={sectionValue} />
        </div>
      ))}
    </div>
  );
}

function ValueBlock({ name, value }: { name: string; value: unknown }): JSX.Element {
  if (name === 'engines') {
    return (
      <section className="border-t border-border/70 py-4 first:border-t-0">
        <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
        <div className="mt-1">
          <EnginesContent engines={value} />
        </div>
      </section>
    );
  }

  if (Array.isArray(value)) {
    if (value.length === 0) {
      return (
        <section className="border-t border-border/70 py-4 first:border-t-0">
          <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
          <p className="mt-2 text-sm text-muted-foreground">-</p>
        </section>
      );
    }

    if (value.every(isRecord)) {
      const rows = value as Record<string, unknown>[];
      return (
        <section className="border-t border-border/70 py-4 first:border-t-0">
          <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
          <div className="mt-3">
            <ObjectArrayTable rows={rows} paginated={shouldPaginateTable(name)} />
          </div>
        </section>
      );
    }

    return (
      <section className="border-t border-border/70 py-4 first:border-t-0">
        <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
        <div className="mt-2 flex flex-wrap gap-2">
          {value.map((item, index) => (
            <span key={index} className="rounded-md border border-border bg-muted/30 px-2 py-1 text-xs text-muted-foreground">
              {formatPrimitive(item)}
            </span>
          ))}
        </div>
      </section>
    );
  }

  if (isRecord(value) && Object.keys(value).length === 0) {
    return (
      <section className="border-t border-border/70 py-4 first:border-t-0">
        <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
        <p className="mt-2 text-sm text-muted-foreground">-</p>
      </section>
    );
  }

  if (isRecord(value)) {
    const entries = name === 'namespace' ? sortNamespaceEntries(Object.entries(value)) : Object.entries(value);
    const paginateChildTables = shouldPaginateTable(name);

    return (
      <section className="border-t border-border/70 py-4 first:border-t-0">
        <h3 className="text-sm font-semibold">{formatLabel(name)}</h3>
        <div className="mt-3 divide-y divide-border/70 rounded-md border border-border">
          {entries.map(([childName, childValue]) => (
            <div key={childName} className="grid grid-cols-[220px_minmax(0,1fr)] gap-4 px-3 py-2 text-sm">
              <div className="font-medium text-muted-foreground">{formatLabel(childName)}</div>
              <NestedValue name={childName} value={childValue} paginated={paginateChildTables} />
            </div>
          ))}
        </div>
      </section>
    );
  }

  return (
    <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-4 border-t border-border/70 py-3 text-sm first:border-t-0">
      <div className="font-medium text-muted-foreground">{formatLabel(name)}</div>
      <PrimitiveValue name={name} value={value} />
    </div>
  );
}

function PrimitiveValue({ name, value }: { name: string; value: unknown }): JSX.Element {
  if ((name === 'website' || name === 'git') && isUrl(value)) {
    return (
      <a
        href={value}
        target="_blank"
        rel="noreferrer"
        className="inline-flex min-w-0 items-center gap-1 break-all text-primary underline-offset-2 hover:underline"
      >
        <span>{value}</span>
        <ExternalLink size={13} className="shrink-0" />
      </a>
    );
  }

  return <div className="break-words">{formatPrimitive(value)}</div>;
}

function NestedValue({ value, name, paginated = false }: { value: unknown; name?: string; paginated?: boolean }): JSX.Element {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span>-</span>;
    if (value.every(isRecord)) {
      return <ObjectArrayTable rows={value as Record<string, unknown>[]} paginated={paginated || shouldPaginateTable(name)} />;
    }
    if (value.every(item => !isRecord(item) && !Array.isArray(item))) {
      return <span className="break-words">{value.map(formatPrimitive).join(', ')}</span>;
    }
    return (
      <pre className="max-h-48 overflow-auto rounded bg-muted/40 p-2 text-xs leading-relaxed">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  }

  if (isRecord(value)) {
    return (
      <pre className="max-h-48 overflow-auto rounded bg-muted/40 p-2 text-xs leading-relaxed">
        {JSON.stringify(value, null, 2)}
      </pre>
    );
  }

  return <span className="break-words">{formatPrimitive(value)}</span>;
}

/** Manifest of a release: its fields as sections, plus the raw JSON on demand. */
export function ManifestView({ manifest }: { manifest: Record<string, unknown> }): JSX.Element {
  const [showRawJson, setShowRawJson] = useState(false);
  const rawJson = useMemo(() => JSON.stringify(manifest, null, 2), [manifest]);

  return (
    <>
      <div className="fiori-card rounded-md bg-card px-4 py-2">
        {sortManifestEntries(Object.entries(manifest)).map(([name, value]) => (
          <ValueBlock key={name} name={name} value={value} />
        ))}
      </div>

      <div className="mt-5 rounded-md border bg-card">
        <button
          type="button"
          className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors hover:bg-accent/50"
          onClick={() => setShowRawJson(v => !v)}
          aria-expanded={showRawJson}
        >
          <span className="shrink-0 rounded p-0.5 text-muted-foreground">
            {showRawJson ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
          <Braces size={14} className="shrink-0 text-muted-foreground" />
          <span className="flex-1 text-sm font-medium">Raw JSON</span>
          <span className="text-xs text-muted-foreground">{Object.keys(manifest).length} fields</span>
        </button>
        {showRawJson && (
          <div className="border-t px-3 py-2">
            <pre className="max-h-96 overflow-auto rounded bg-muted/40 p-3 text-xs leading-relaxed">
              {rawJson}
            </pre>
          </div>
        )}
      </div>
    </>
  );
}

export function ManifestPage(): JSX.Element {
  const navigate = useNavigate();
  const location = useLocation();
  const state = useMemo((): ManifestLocationState => {
    if (location.state) return location.state as ManifestLocationState;
    try {
      return JSON.parse(window.sessionStorage.getItem('trm:selected-manifest') || '{}') as ManifestLocationState;
    } catch {
      return {};
    }
  }, [location.state]);
  const manifest = isRecord(state.manifest) ? state.manifest : null;
  const manifestName = typeof manifest?.name === 'string' || typeof manifest?.name === 'number'
    ? String(manifest.name)
    : undefined;

  if (!manifest) {
    return (
      <>
        <div className="flex h-full items-center justify-center pb-20">
          <h2 className="text-xl font-semibold">Manifest unavailable</h2>
        </div>
        <FloatingActionFooter onBack={() => navigate('/')} />
      </>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-4 flex shrink-0 items-center">
        <h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{state.packageName || manifestName || 'Manifest'}</h2>
      </div>

      <div className="min-h-0 flex-1 overflow-auto pb-20">
        <ManifestView manifest={manifest} />
      </div>
      <FloatingActionFooter onBack={() => navigate(-1)} />
    </div>
  );
}
