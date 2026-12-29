import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, Plus, Trash2 } from 'lucide-react';
import type { QuestionUiColumnDescriptor, ValueHelpDescriptor } from 'trm-commons';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ValueHelp, type ValueHelpSource } from '../ValueHelp';

type Row = Record<string, unknown>;

function inquirerValueHelpSource(valueHelp: ValueHelpDescriptor, row: Row, parentRows: Row[]): ValueHelpSource {
  return {
    valueKey: valueHelp.key,
    columns: valueHelp.columns?.map(column => ({ key: column.name, label: column.label || column.name })),
    load: ({ search, offset, limit }) =>
      window.electronAPI.inquirerValueHelp({
        valueHelpId: valueHelp.id,
        ctx: { search: search || undefined, offset, limit, row, parentRows },
      }),
  };
}

function toStringValue(value: unknown): string {
  return value === undefined || value === null ? '' : String(value);
}

function TableCell({
  column,
  row,
  parentRows,
  onChange,
  onSelectRow,
}: {
  column: QuestionUiColumnDescriptor;
  row: Row;
  parentRows: Row[];
  onChange: (value: unknown) => void;
  onSelectRow: (row: Row) => void;
}): JSX.Element {
  const value = row[column.name];
  switch (column.type) {
    case 'boolean':
      return (
        <input
          type="checkbox"
          checked={value === true}
          onChange={event => onChange(event.target.checked)}
          className="h-4 w-4 accent-primary"
        />
      );
    case 'number':
      return (
        <Input
          type="number"
          value={toStringValue(value)}
          placeholder={column.placeholder}
          onChange={event => onChange(event.target.value === '' ? undefined : Number(event.target.value))}
        />
      );
    case 'select': {
      const index = column.options?.findIndex(option => Object.is(option.value, value)) ?? -1;
      return (
        <Select
          value={index >= 0 ? String(index) : ''}
          onValueChange={v => onChange(column.options?.[Number(v)]?.value)}
        >
          <SelectTrigger className="w-full">
            <SelectValue placeholder={column.placeholder || 'Select...'} />
          </SelectTrigger>
          <SelectContent>
            {column.options?.map((option, i) => (
              <SelectItem key={i} value={String(i)}>
                {option.name ?? String(option.value)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    }
    default:
      if (column.valueHelp) {
        return (
          <ValueHelp
            value={toStringValue(value)}
            onChange={onChange}
            onSelectRow={onSelectRow}
            source={inquirerValueHelpSource(column.valueHelp, row, parentRows)}
            allowInput
            placeholder={column.placeholder}
          />
        );
      }
      return (
        <Input
          value={toStringValue(value)}
          placeholder={column.placeholder}
          maxLength={column.maxLength}
          onChange={event => onChange(event.target.value)}
        />
      );
  }
}

/**
 * Editable table with addable rows, rendered for questions with a `table` ui.
 */
export function TableQuestion({
  columns,
  value,
  onChange,
  addLabel,
  parentRows = [],
}: {
  columns: QuestionUiColumnDescriptor[];
  value: unknown;
  onChange: (rows: Row[]) => void;
  addLabel?: string;
  parentRows?: Row[];
}): JSX.Element {
  const [expanded, setExpanded] = useState<number[]>([]);
  const rows: Row[] = Array.isArray(value) ? (value as Row[]) : [];
  const flatColumns = columns.filter(column => column.type !== 'table');
  const tableColumns = columns.filter(column => column.type === 'table');

  const updateCell = (rowIndex: number, columnName: string, cellValue: unknown) => {
    onChange(rows.map((row, i) => (i === rowIndex ? { ...row, [columnName]: cellValue } : row)));
  };

  const applyValueHelpRow = (rowIndex: number, selectedRow: Row) => {
    const selectedValues = Object.fromEntries(
      columns
        .filter(column => Object.prototype.hasOwnProperty.call(selectedRow, column.name))
        .map(column => [column.name, selectedRow[column.name]])
    );
    onChange(rows.map((row, i) => (i === rowIndex ? { ...row, ...selectedValues } : row)));
  };

  const addRow = () => {
    onChange([...rows, {}]);
  };

  const removeRow = (rowIndex: number) => {
    setExpanded([]);
    onChange(rows.filter((_, i) => i !== rowIndex));
  };

  const toggleExpanded = (rowIndex: number) => {
    setExpanded(prev => (prev.includes(rowIndex) ? prev.filter(i => i !== rowIndex) : [...prev, rowIndex]));
  };

  const totalColumns = flatColumns.length + tableColumns.length + 1;

  return (
    <div className="w-full space-y-2">
      <div className="overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-card">
            <tr className="border-b border-border bg-muted/30 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {flatColumns.map(column => (
                <th key={column.name} className="px-3 py-2.5 text-left">
                  {column.label || column.name}
                  {column.required && <span className="ml-0.5 text-destructive">*</span>}
                </th>
              ))}
              {tableColumns.map(column => (
                <th key={column.name} className="px-3 py-2.5 text-left">
                  {column.label || column.name}
                </th>
              ))}
              <th className="w-10 px-2 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <Fragment key={rowIndex}>
                <tr className="border-b border-border/60 last:border-b-0 align-middle">
                  {flatColumns.map(column => (
                    <td key={column.name} className="px-2 py-1.5">
                      <TableCell
                        column={column}
                        row={row}
                        parentRows={parentRows}
                        onChange={cellValue => updateCell(rowIndex, column.name, cellValue)}
                        onSelectRow={selectedRow => applyValueHelpRow(rowIndex, selectedRow)}
                      />
                    </td>
                  ))}
                  {tableColumns.map(column => {
                    const nestedRows = Array.isArray(row[column.name]) ? (row[column.name] as Row[]) : [];
                    return (
                      <td key={column.name} className="px-2 py-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="gap-1 text-muted-foreground"
                          onClick={() => toggleExpanded(rowIndex)}
                        >
                          {expanded.includes(rowIndex) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          {nestedRows.length}
                        </Button>
                      </td>
                    );
                  })}
                  <td className="px-2 py-1.5 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="Remove row"
                      onClick={() => removeRow(rowIndex)}
                    >
                      <Trash2 size={14} />
                    </Button>
                  </td>
                </tr>
                {expanded.includes(rowIndex) && tableColumns.map(column => (
                  <tr key={column.name} className="border-b border-border/60 bg-muted/20">
                    <td colSpan={totalColumns} className="px-4 py-3">
                      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                        {column.label || column.name}
                      </p>
                      <TableQuestion
                        columns={column.columns || []}
                        value={row[column.name]}
                        onChange={nestedRows => updateCell(rowIndex, column.name, nestedRows)}
                        parentRows={[...parentRows, row]}
                      />
                    </td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={totalColumns} className="px-4 py-6 text-center text-sm text-muted-foreground">
                  No rows.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Button type="button" variant="outline" size="sm" className="gap-1" onClick={addRow}>
        <Plus size={14} />
        {addLabel || 'Add row'}
      </Button>
    </div>
  );
}
