import { useState } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { buildXlsContent, createXlsFileName } from '../lib/xlsExport';

/** Table logged by an action, scrollable and exportable to XLS. */
export function LoggerTable({ header = [], data = [], className = 'max-h-[260px] md:max-h-[320px]' }: {
  header?: string[];
  data?: string[][];
  /** Height limits of the scrollable area. */
  className?: string;
}): JSX.Element {
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const exportToXls = async (): Promise<void> => {
    setExporting(true);
    setExportMessage(null);
    try {
      const fileName = createXlsFileName();
      const picked = await window.electronAPI.pickFile({
        pickerType: 'save',
        defaultName: fileName,
        extensions: ['xls'],
      });
      if (picked.canceled || !picked.filePath) return;
      const result = await window.electronAPI.writeTextFile({
        filePath: picked.filePath,
        content: buildXlsContent(header, data),
      });
      setExportMessage(result.success ? `Exported ${fileName}` : result.error || 'Export failed.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="w-full overflow-hidden rounded-md border border-border bg-card/80 text-left shadow-sm">
      <div className={`overflow-auto overscroll-contain ${className}`}>
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr className="border-b border-border text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {header.map((column, index) => (
                <th key={`${column}-${index}`} className="whitespace-nowrap px-3 py-2 text-left">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {data.map((row, rowIndex) => (
              <tr key={rowIndex} className="border-b border-border/60 last:border-b-0">
                {header.map((_, columnIndex) => (
                  <td key={columnIndex} className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                    {row[columnIndex] || '-'}
                  </td>
                ))}
              </tr>
            ))}
            {data.length === 0 && (
              <tr>
                <td colSpan={Math.max(1, header.length)} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  No rows
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border bg-muted/20 px-3 py-2">
        <span className="min-w-0 truncate text-xs text-muted-foreground">{exportMessage || `${data.length} row${data.length === 1 ? '' : 's'}`}</span>
        <Button type="button" variant="outline" size="sm" className="gap-1.5" disabled={exporting} onClick={exportToXls}>
          <FileSpreadsheet size={14} />
          {exporting ? 'Exporting...' : 'Export XLS'}
        </Button>
      </div>
    </div>
  );
}
