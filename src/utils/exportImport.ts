import { db } from '@/db';
import type { Purchase, PurchaseGroup, TagGroup, TagAssignment, CurrencyRate } from '@/db';
import { tracker, AnalyticsEvents } from '@/analytics';
import { downloadJson } from '@/utils';

// ─── Export Data Types ──────────────────────────────────────

export interface ExportData {
  version: 1;
  exportedAt: string;
  purchases?: Purchase[];
  purchaseGroups?: PurchaseGroup[];
  tagGroups?: TagGroup[];
  tagAssignments?: TagAssignment[];
  currencyRates?: CurrencyRate[];
  settings?: {
    language: string;
    theme: string;
    preferredCurrency?: string;
  };
}

export interface ExportOptions {
  purchases: boolean;
  tags: boolean;
  groups: boolean;
  settings: boolean;
}

// ─── Export ─────────────────────────────────────────────────

export async function exportData(options: ExportOptions): Promise<ExportData> {
  tracker.trackEvent(AnalyticsEvents.EXPORT_STARTED, { options });
  console.info('[Export] Starting export with options:', options);

  const data: ExportData = {
    version: 1,
    exportedAt: new Date().toISOString(),
  };

  if (options.purchases) {
    data.purchases = await db.purchases.toArray();
    data.currencyRates = await db.currencyRates.toArray();
    console.info('[Export] Purchases:', data.purchases.length, 'Currency rates:', data.currencyRates.length);
  }

  if (options.groups) {
    data.purchaseGroups = await db.purchaseGroups.toArray();
    console.info('[Export] Groups:', data.purchaseGroups.length);
  }

  if (options.tags) {
    data.tagGroups = await db.tagGroups.toArray();
    data.tagAssignments = await db.tagAssignments.toArray();
    console.info('[Export] Tag groups:', data.tagGroups.length, 'Assignments:', data.tagAssignments.length);
  }

  if (options.settings) {
    data.settings = {
      language: localStorage.getItem('my-purchases-language') ?? 'en',
      theme: localStorage.getItem('my-purchases-theme') ?? 'system',
      preferredCurrency: localStorage.getItem('my-purchases-currency') ?? undefined,
    };
  }

  tracker.trackEvent(AnalyticsEvents.EXPORT_COMPLETED);
  return data;
}

export async function exportToFile(options: ExportOptions): Promise<void> {
  const data = await exportData(options);
  const dateStr = new Date().toISOString().split('T')[0];
  downloadJson(data, `my-purchases-export-${dateStr}.json`);
}

// ─── Import ─────────────────────────────────────────────────

export type ImportMode = 'merge' | 'overwrite';

export interface ImportResult {
  purchasesImported: number;
  groupsImported: number;
  tagGroupsImported: number;
  tagAssignmentsImported: number;
  currencyRatesImported: number;
}

export function validateExportData(data: unknown): data is ExportData {
  if (!data || typeof data !== 'object') return false;
  const obj = data as Record<string, unknown>;
  return obj.version === 1 && typeof obj.exportedAt === 'string';
}

export async function importData(
  data: ExportData,
  mode: ImportMode,
): Promise<ImportResult> {
  tracker.trackEvent(AnalyticsEvents.IMPORT_STARTED, { mode });
  console.info('[Import] Starting import, mode:', mode);

  const result: ImportResult = {
    purchasesImported: 0,
    groupsImported: 0,
    tagGroupsImported: 0,
    tagAssignmentsImported: 0,
    currencyRatesImported: 0,
  };

  await db.transaction(
    'rw',
    [db.purchases, db.purchaseGroups, db.tagGroups, db.tagAssignments, db.currencyRates],
    async () => {
      if (mode === 'overwrite') {
        console.info('[Import] Clearing existing data (overwrite mode)');
        await db.purchases.clear();
        await db.purchaseGroups.clear();
        await db.tagGroups.clear();
        await db.tagAssignments.clear();
        await db.currencyRates.clear();
      }

      if (data.purchases?.length) {
        if (mode === 'merge') {
          const existingIds = new Set(await db.purchases.toCollection().primaryKeys());
          const newPurchases = data.purchases.filter((p) => !existingIds.has(p.id));
          if (newPurchases.length > 0) {
            await db.purchases.bulkAdd(newPurchases);
          }
          result.purchasesImported = newPurchases.length;
        } else {
          await db.purchases.bulkAdd(data.purchases);
          result.purchasesImported = data.purchases.length;
        }
        console.info('[Import] Purchases imported:', result.purchasesImported);
      }

      if (data.purchaseGroups?.length) {
        if (mode === 'merge') {
          const existingIds = new Set(await db.purchaseGroups.toCollection().primaryKeys());
          const newGroups = data.purchaseGroups.filter((g) => !existingIds.has(g.id));
          if (newGroups.length > 0) {
            await db.purchaseGroups.bulkAdd(newGroups);
          }
          result.groupsImported = newGroups.length;
        } else {
          await db.purchaseGroups.bulkAdd(data.purchaseGroups);
          result.groupsImported = data.purchaseGroups.length;
        }
        console.info('[Import] Groups imported:', result.groupsImported);
      }

      if (data.tagGroups?.length) {
        if (mode === 'merge') {
          const existingGroups = new Map(
            (await db.tagGroups.toArray()).map((g) => [g.id, g]),
          );
          const toAdd: TagGroup[] = [];
          const toUpdate: TagGroup[] = [];

          for (const tagGroup of data.tagGroups) {
            const existing = existingGroups.get(tagGroup.id);
            if (!existing) {
              toAdd.push(tagGroup);
              existingGroups.set(tagGroup.id, tagGroup);
            } else {
              const existingValues = new Set(existing.values);
              const mergedValues = [...existing.values];
              let changed = false;
              for (const val of tagGroup.values) {
                if (!existingValues.has(val)) {
                  existingValues.add(val);
                  mergedValues.push(val);
                  changed = true;
                }
              }
              if (changed) {
                const updated = {
                  ...existing,
                  values: mergedValues,
                  updatedAt: tagGroup.updatedAt > existing.updatedAt ? tagGroup.updatedAt : existing.updatedAt,
                };
                toUpdate.push(updated);
                existingGroups.set(tagGroup.id, updated);
              }
            }
          }

          if (toAdd.length > 0) await db.tagGroups.bulkAdd(toAdd);
          if (toUpdate.length > 0) await db.tagGroups.bulkPut(toUpdate);
          result.tagGroupsImported = toAdd.length;
        } else {
          await db.tagGroups.bulkAdd(data.tagGroups);
          result.tagGroupsImported = data.tagGroups.length;
        }
        console.info('[Import] Tag groups imported:', result.tagGroupsImported);
      }

      if (data.tagAssignments?.length) {
        if (mode === 'merge') {
          const existingAssignments = await db.tagAssignments.toArray();
          const existingIds = new Set(existingAssignments.map((a) => a.id));
          const byTargetAndGroup = new Map(
            existingAssignments.map((a) => [`${a.targetId}|${a.tagGroupId}`, a]),
          );

          const toAdd: TagAssignment[] = [];
          const toUpdate: TagAssignment[] = [];

          for (const assignment of data.tagAssignments) {
            const pairKey = `${assignment.targetId}|${assignment.tagGroupId}`;
            const existing = byTargetAndGroup.get(pairKey);

            if (!existing && !existingIds.has(assignment.id)) {
              toAdd.push(assignment);
              existingIds.add(assignment.id);
              byTargetAndGroup.set(pairKey, assignment);
            } else if (existing) {
              const existingValues = new Set(existing.selectedValues);
              const mergedValues = [...existing.selectedValues];
              let changed = false;
              for (const val of assignment.selectedValues) {
                if (!existingValues.has(val)) {
                  existingValues.add(val);
                  mergedValues.push(val);
                  changed = true;
                }
              }
              if (changed) {
                const updated = { ...existing, selectedValues: mergedValues };
                toUpdate.push(updated);
                byTargetAndGroup.set(pairKey, updated);
              }
            }
          }

          if (toAdd.length > 0) await db.tagAssignments.bulkAdd(toAdd);
          if (toUpdate.length > 0) await db.tagAssignments.bulkPut(toUpdate);
          result.tagAssignmentsImported = toAdd.length;
        } else {
          await db.tagAssignments.bulkAdd(data.tagAssignments);
          result.tagAssignmentsImported = data.tagAssignments.length;
        }
        console.info('[Import] Tag assignments imported:', result.tagAssignmentsImported);
      }

      if (data.currencyRates?.length) {
        if (mode === 'merge') {
          const existingIds = new Set(await db.currencyRates.toCollection().primaryKeys());
          const newRates = data.currencyRates.filter((r) => !existingIds.has(r.id));
          if (newRates.length > 0) {
            await db.currencyRates.bulkAdd(newRates);
          }
          result.currencyRatesImported = newRates.length;
        } else {
          await db.currencyRates.bulkAdd(data.currencyRates);
          result.currencyRatesImported = data.currencyRates.length;
        }
        console.info('[Import] Currency rates imported:', result.currencyRatesImported);
      }
    },
  );

  if (data.settings) {
    if (data.settings.language) {
      localStorage.setItem('my-purchases-language', data.settings.language);
    }
    if (data.settings.theme) {
      localStorage.setItem('my-purchases-theme', data.settings.theme);
    }
    if (data.settings.preferredCurrency) {
      localStorage.setItem('my-purchases-currency', data.settings.preferredCurrency);
    }
    console.info('[Import] Settings imported');
  }

  tracker.trackEvent(AnalyticsEvents.IMPORT_COMPLETED, { result });
  console.info('[Import] Import completed:', result);
  return result;
}
