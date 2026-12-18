/** 数据表档案的编辑/同步统一走全局弹框，避免散落在架构图和档案页 */
export const OPEN_TABLE_DIALOG = 'trace-open-table-dialog';
export const OPEN_DB_SYNC_DIALOG = 'trace-open-db-sync-dialog';
export const DATA_TABLES_CHANGED = 'trace-data-tables-changed';

export function openTableDialog(tableName?: string) {
  window.dispatchEvent(new CustomEvent<string | undefined>(OPEN_TABLE_DIALOG, { detail: tableName }));
}

export function openDbSyncDialog() {
  window.dispatchEvent(new Event(OPEN_DB_SYNC_DIALOG));
}
