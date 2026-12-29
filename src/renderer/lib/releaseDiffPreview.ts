import type { ReleaseDiffReport } from '../../shared/releaseDiff';

/**
 * Illustrative report shown blurred behind the Pro prompt of the Compare page.
 * Static sample data (made-up Z objects), never the compared package's content.
 */
export const RELEASE_DIFF_PREVIEW: ReleaseDiffReport = {
  format: 'trm.transport-log-diff',
  version: 2,
  summary: { objects: { modified: 2, added: 1, removed: 1 }, changedEntries: 2 },
  objects: [
    { id: 'R3TR/CLAS/ZCL_ORDER_SERVICE', type: 'CLAS', name: 'ZCL_ORDER_SERVICE', status: 'modified', entryIds: ['src'] },
    { id: 'R3TR/TABU/ZORDER_CONFIG', type: 'TABU', name: 'ZORDER_CONFIG', status: 'modified', entryIds: ['tab'] },
    { id: 'R3TR/PROG/ZORDER_REPORT', type: 'PROG', name: 'ZORDER_REPORT', status: 'added', entryIds: [] },
    { id: 'R3TR/PROG/ZORDER_LEGACY', type: 'PROG', name: 'ZORDER_LEGACY', status: 'removed', entryIds: [] },
  ],
  entries: [
    {
      id: 'src', objectId: 'R3TR/CLAS/ZCL_ORDER_SERVICE', kind: 'source', name: 'methods/VALIDATE.abap', status: 'modified',
      hunks: [{
        oldStart: 12, oldLines: 4, newStart: 12, newLines: 5, lines: [
          { kind: 'context', oldLine: 12, newLine: 12, text: '  METHOD validate.' },
          { kind: 'delete', oldLine: 13, newLine: null, text: '    IF is_order-amount > 0.' },
          { kind: 'add', oldLine: null, newLine: 13, text: '    IF is_order-amount > 0 AND is_order-currency IS NOT INITIAL.' },
          { kind: 'add', oldLine: null, newLine: 14, text: '      rv_valid = abap_true.' },
          { kind: 'context', oldLine: 14, newLine: 15, text: '    ENDIF.' },
          { kind: 'context', oldLine: 15, newLine: 16, text: '  ENDMETHOD.' },
        ],
      }],
    },
    {
      id: 'tab', objectId: 'R3TR/TABU/ZORDER_CONFIG', kind: 'table', name: 'ZORDER_CONFIG', status: 'modified', keyMode: 'primary-key',
      rows: [{ status: 'modified', key: { PARAM: 'MAX_ITEMS' }, fields: [{ field: 'VALUE', before: '50', after: '100' }] }],
    },
  ],
};
