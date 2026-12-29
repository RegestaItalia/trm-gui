import { CheckCircle2, XCircle } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import type { CommandResult, LoggerEntry } from '../state/types';
import { AnsiText } from './AnsiText';
import { getIconForType } from './logEntryIcon';
import { LoggerTable } from './LoggerTable';

interface ResponseCardProps {
  result: CommandResult;
  command?: string;
  /** Messages flagged as important during the action, newest first. */
  importantEntries?: LoggerEntry[];
  /** Tables logged right after an important error, with that error; newest first. */
  importantTables?: Array<{ entry: LoggerEntry; table: LoggerEntry }>;
}

function ImportantMessages({ entries }: { entries: LoggerEntry[] }): JSX.Element | null {
  if (entries.length === 0) return null;
  return (
    <div className="mt-3 border-t border-border/60 pt-3">
      <p className="mb-1.5 text-xs font-medium text-muted-foreground">Important messages</p>
      {/* 5 rows of 20px plus their 6px gaps */}
      <div className="max-h-[124px] space-y-1.5 overflow-y-auto pr-1">
        {entries.map(entry => {
          const { icon: Icon, className } = getIconForType(entry.type);
          return (
            <div key={entry.id} className="flex min-h-5 items-start gap-2 text-sm leading-5">
              <Icon size={14} className={`mt-0.5 shrink-0 ${className}`} />
              <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">
                <AnsiText text={entry.text} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ImportantTables({ tables }: { tables: Array<{ entry: LoggerEntry; table: LoggerEntry }> }): JSX.Element | null {
  if (tables.length === 0) return null;
  return (
    <div className="mt-3 space-y-3 border-t border-border/60 pt-3">
      {tables.map(({ entry, table }) => (
        <div key={table.id} className="space-y-1.5">
          <p className="text-xs font-medium text-muted-foreground"><AnsiText text={entry.text} /></p>
          <LoggerTable header={table.header} data={table.data} className="max-h-[200px]" />
        </div>
      ))}
    </div>
  );
}

export function ResponseCard({ result, command, importantEntries = [], importantTables = [] }: ResponseCardProps): JSX.Element {
  if (result.success) {
    return (
      <Card className="border-green-500/30 bg-green-50 dark:bg-green-950/20">
        <CardContent className="flex items-start gap-4 pt-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-green-600 text-white">
            <CheckCircle2 className="size-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-semibold">Action Completed</h3>
            {command && <p className="text-xs text-muted-foreground">{command}</p>}
            <p className="mt-1 text-sm">The action completed successfully.</p>
            <ImportantMessages entries={importantEntries} />
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="border-destructive/30 bg-red-50 dark:bg-red-950/20">
      <CardContent className="flex items-start gap-4 pt-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-full bg-destructive text-destructive-foreground">
          <XCircle className="size-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-semibold">Action Failed</h3>
          {command && <p className="text-xs text-muted-foreground">{command}</p>}
          {result.error && <p className="mt-1 text-sm"><AnsiText text={result.error} /></p>}
          <p className="mt-1 text-xs text-muted-foreground">Exit code: {result.exitCode}</p>
          <ImportantMessages entries={importantEntries} />
          <ImportantTables tables={importantTables} />
        </div>
      </CardContent>
    </Card>
  );
}
