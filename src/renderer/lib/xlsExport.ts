export function randomLetters(length: number): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz';
  return Array.from({ length }, () => alphabet[Math.floor(Math.random() * alphabet.length)]).join('');
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildXlsContent(header: string[], data: string[][]): string {
  const headerRow = header.map(column => `<th>${escapeHtml(column)}</th>`).join('');
  const bodyRows = data
    .map(row => `<tr>${header.map((_, index) => `<td>${escapeHtml(row[index] || '')}</td>`).join('')}</tr>`)
    .join('');

  return `<!doctype html><html><head><meta charset="utf-8"></head><body><table><thead><tr>${headerRow}</tr></thead><tbody>${bodyRows}</tbody></table></body></html>`;
}

export function createXlsFileName(): string {
  return `${randomLetters(10)}.xls`;
}

export interface XlsSheet {
  name: string;
  header: string[];
  rows: Array<{ cells: string[]; indent?: number }>;
}

const MAX_XLS_INDENT = 15;

function xlsSheetNames(sheets: XlsSheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((sheet, index) => {
    const base = sheet.name.replace(/[\[\]:*?/\\]/g, ' ').trim().slice(0, 31) || `Sheet${index + 1}`;
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) {
      name = `${base.slice(0, 31 - String(i).length - 1)} ${i}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function xlsCell(value: string, styleId?: string): string {
  const style = styleId ? ` ss:StyleID="${styleId}"` : '';
  const type = /^-?\d+(\.\d+)?$/.test(value) ? 'Number' : 'String';
  return `<Cell${style}><Data ss:Type="${type}">${escapeHtml(value)}</Data></Cell>`;
}

/** Excel 2003 XML workbook (opened by Excel as .xls), one worksheet per sheet; row indent is applied to the first column. */
export function buildXlsWorkbookContent(sheets: XlsSheet[]): string {
  const indentStyles = Array.from({ length: MAX_XLS_INDENT }, (_, i) => `<Style ss:ID="i${i + 1}"><Alignment ss:Indent="${i + 1}"/></Style>`).join('');
  const names = xlsSheetNames(sheets);
  const worksheets = sheets.map((sheet, index) => {
    const headerRow = `<Row>${sheet.header.map(column => xlsCell(column, 'h')).join('')}</Row>`;
    const bodyRows = sheet.rows.map(row => {
      const indent = Math.min(MAX_XLS_INDENT, Math.max(0, row.indent ?? 0));
      return `<Row>${sheet.header.map((_, i) => xlsCell(row.cells[i] || '', i === 0 && indent > 0 ? `i${indent}` : undefined)).join('')}</Row>`;
    }).join('');
    return `<Worksheet ss:Name="${escapeHtml(names[index])}"><Table>${headerRow}${bodyRows}</Table><WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><SplitHorizontal>1</SplitHorizontal><TopRowBottomPane>1</TopRowBottomPane></WorksheetOptions></Worksheet>`;
  }).join('');

  return `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Styles><Style ss:ID="h"><Font ss:Bold="1"/></Style>${indentStyles}</Styles>${worksheets}</Workbook>`;
}
