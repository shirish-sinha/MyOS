export interface MigrationUiStatus {
  migrated: boolean;
  needsMigration: boolean;
  details?: Record<string, unknown> | null;
}

export function canStartLegacyImport(status: MigrationUiStatus): boolean {
  return !status.migrated && status.needsMigration && !status.details;
}
