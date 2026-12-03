import { useMemo, useState, useEffect, useDeferredValue } from 'react';
import { useTranslation } from 'react-i18next';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db';
import type { Purchase, TagAssignment, TagGroup } from '@/db';
import { usePurchaseStore } from '@/stores';
import { PurchaseCard } from './PurchaseCard';
import { PurchaseGroupCard } from './PurchaseGroupCard';
import { ShoppingBag, ChevronLeft, ChevronRight, Check, Minus } from 'lucide-react';
import type { TagAssignmentModeState } from '@/components/tags/TagAssignmentBar';

const PAGE_SIZE = 100;
const EMPTY_TAG_GROUPS: TagGroup[] = [];
const EMPTY_ASSIGNMENTS: TagAssignment[] = [];

interface PurchaseListProps {
  tagMode?: TagAssignmentModeState;
  assignedTargetIds?: Set<string>;
  onTagToggle?: (targetId: string, targetType: 'purchase' | 'group') => void;
}

export function PurchaseList({ tagMode, assignedTargetIds, onTagToggle }: PurchaseListProps) {
  const { t } = useTranslation();
  const filters = usePurchaseStore((s) => s.filters);
  const sortDirection = usePurchaseStore((s) => s.sortDirection);
  const selectedPurchaseIds = usePurchaseStore((s) => s.selectedPurchaseIds);
  const selectAll = usePurchaseStore((s) => s.selectAll);
  const clearSelection = usePurchaseStore((s) => s.clearSelection);
  const deferredSearchQuery = useDeferredValue(filters.searchQuery);

  // Live queries from IndexedDB
  const allPurchases = useLiveQuery(() => db.purchases.toArray(), []);
  const allGroups = useLiveQuery(() => db.purchaseGroups.toArray(), []);
  const allTagGroups = useLiveQuery(() => db.tagGroups.toArray(), []);
  const allTagAssignments = useLiveQuery(() => db.tagAssignments.toArray(), []);

  // Index tag assignments once for O(1) filtering & per-card prop passing
  const { assignmentsByTarget, tagValuesByTarget, taggedTargetIds } = useMemo(() => {
    const byTarget = new Map<string, TagAssignment[]>();
    const valuesByTarget = new Map<string, Map<string, Set<string>>>();
    const tagged = new Set<string>();

    if (allTagAssignments) {
      for (const assignment of allTagAssignments) {
        let list = byTarget.get(assignment.targetId);
        if (!list) {
          list = [];
          byTarget.set(assignment.targetId, list);
        }
        list.push(assignment);

        if (assignment.selectedValues.length > 0) {
          tagged.add(assignment.targetId);
          let groupMap = valuesByTarget.get(assignment.targetId);
          if (!groupMap) {
            groupMap = new Map();
            valuesByTarget.set(assignment.targetId, groupMap);
          }
          groupMap.set(assignment.tagGroupId, new Set(assignment.selectedValues));
        }
      }
    }

    return {
      assignmentsByTarget: byTarget,
      tagValuesByTarget: valuesByTarget,
      taggedTargetIds: tagged,
    };
  }, [allTagAssignments]);

  // Index purchases by id for O(1) group member lookup
  const purchaseById = useMemo(() => {
    const map = new Map<string, Purchase>();
    if (allPurchases) {
      for (const p of allPurchases) {
        map.set(p.id, p);
      }
    }
    return map;
  }, [allPurchases]);

  // Filter purchases (sorting happens once on the combined listing)
  const filteredPurchases = useMemo(() => {
    if (!allPurchases) return [];

    const providerSet = filters.providerIds.length > 0 ? new Set(filters.providerIds) : null;
    const query = deferredSearchQuery.trim().toLowerCase();
    const tagFilterEntries = Object.entries(filters.tagFilters);
    const hasTagFilters = tagFilterEntries.length > 0;

    return allPurchases.filter((p) => {
      if (providerSet && !providerSet.has(p.providerId)) {
        return false;
      }

      if (
        query &&
        !p.title.toLowerCase().includes(query) &&
        !p.categoryName?.toLowerCase().includes(query) &&
        !p.providerId.toLowerCase().includes(query)
      ) {
        return false;
      }

      if (filters.untaggedOnly && taggedTargetIds.has(p.id)) {
        return false;
      }

      if (hasTagFilters) {
        const targetTags = tagValuesByTarget.get(p.id);
        if (!targetTags) return false;
        for (const [tagGroupId, selectedValues] of tagFilterEntries) {
          const assignedValues = targetTags.get(tagGroupId);
          if (!assignedValues || !selectedValues.some((v) => assignedValues.has(v))) {
            return false;
          }
        }
      }

      return true;
    });
  }, [
    allPurchases,
    deferredSearchQuery,
    filters.providerIds,
    filters.tagFilters,
    filters.untaggedOnly,
    tagValuesByTarget,
    taggedTargetIds,
  ]);

  // Compute groups with derived data
  const groupsWithData = useMemo(() => {
    if (!allGroups || !allPurchases) return [];

    return allGroups.map((group) => {
      const memberPurchases: Purchase[] = [];
      let totalPrice = 0;
      let latestDate = '';
      let latestTimestamp = -Infinity;

      for (const pid of group.purchaseIds) {
        const p = purchaseById.get(pid);
        if (!p) continue;
        memberPurchases.push(p);
        totalPrice += p.price;
        const ts = Date.parse(p.purchaseDate) || 0;
        if (ts > latestTimestamp) {
          latestTimestamp = ts;
          latestDate = p.purchaseDate;
        }
      }

      if (memberPurchases.length === 0) {
        latestDate = group.createdAt;
        latestTimestamp = Date.parse(group.createdAt) || 0;
      }

      // Use first member's currency, fallback to PLN
      const currency = memberPurchases[0]?.currency ?? 'PLN';

      return {
        group,
        memberPurchases,
        totalPrice,
        latestDate,
        latestTimestamp,
        currency,
      };
    });
  }, [allGroups, allPurchases, purchaseById]);

  // Get purchase IDs that are part of groups (to avoid showing them separately)
  const groupedPurchaseIds = useMemo(() => {
    if (!allGroups) return new Set<string>();
    return new Set(allGroups.flatMap((g) => g.purchaseIds));
  }, [allGroups]);

  // Ungrouped purchases (not part of any group)
  const ungroupedPurchases = useMemo(() => {
    if (groupedPurchaseIds.size === 0) return filteredPurchases;
    return filteredPurchases.filter((p) => !groupedPurchaseIds.has(p.id));
  }, [filteredPurchases, groupedPurchaseIds]);

  // Build combined listing: groups + ungrouped purchases, sorted once by timestamp
  const listingItems = useMemo(() => {
    type ListingItem =
      | { type: 'purchase'; purchase: Purchase; timestamp: number }
      | { type: 'group'; groupData: typeof groupsWithData[0]; timestamp: number };

    const items: ListingItem[] = [];

    for (const purchase of ungroupedPurchases) {
      items.push({
        type: 'purchase',
        purchase,
        timestamp: Date.parse(purchase.purchaseDate) || 0,
      });
    }

    for (const groupData of groupsWithData) {
      items.push({
        type: 'group',
        groupData,
        timestamp: groupData.latestTimestamp,
      });
    }

    items.sort((a, b) =>
      sortDirection === 'desc' ? b.timestamp - a.timestamp : a.timestamp - b.timestamp,
    );

    return items;
  }, [ungroupedPurchases, groupsWithData, sortDirection]);

  const totalCount = (allPurchases?.length ?? 0);

  // ─── Pagination ───────────────────────────────────────────
  const [currentPage, setCurrentPage] = useState(1);

  const totalPages = Math.max(1, Math.ceil(listingItems.length / PAGE_SIZE));

  // Reset to page 1 when filters/sort change
  useEffect(() => {
    setCurrentPage(1);
  }, [filters, sortDirection]);

  // Clamp page if items shrink (e.g. after deletion)
  useEffect(() => {
    if (currentPage > totalPages) setCurrentPage(totalPages);
  }, [currentPage, totalPages]);

  const pagedItems = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return listingItems.slice(start, start + PAGE_SIZE);
  }, [listingItems, currentPage]);

  const showPagination = listingItems.length > PAGE_SIZE;

  // ─── Select all ───────────────────────────────────────────
  const allFilteredIds = useMemo(
    () => filteredPurchases.map((p) => p.id),
    [filteredPurchases],
  );

  const selectedCount = useMemo(() => {
    let count = 0;
    for (const id of allFilteredIds) {
      if (selectedPurchaseIds.has(id)) count++;
    }
    return count;
  }, [allFilteredIds, selectedPurchaseIds]);

  const isAllSelected = allFilteredIds.length > 0 && selectedCount === allFilteredIds.length;
  const isPartiallySelected = selectedCount > 0 && selectedCount < allFilteredIds.length;
  const isTagMode = tagMode?.active;

  const handleSelectAll = () => {
    if (isAllSelected) {
      clearSelection();
    } else {
      selectAll(allFilteredIds);
    }
  };

  return (
    <div className="space-y-4">
      {/* Count indicator */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          {!isTagMode && allFilteredIds.length > 0 && (
            <button
              onClick={handleSelectAll}
              className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border transition-colors ${
                isAllSelected
                  ? 'border-primary-500 bg-primary-500 text-white'
                  : isPartiallySelected
                    ? 'border-primary-500 bg-primary-500 text-white'
                    : 'border-gray-300 hover:border-primary-400 dark:border-gray-600'
              }`}
              title={isAllSelected ? t('purchases.deselectAll') : t('purchases.selectAll')}
            >
              {isAllSelected && <Check className="h-3 w-3" />}
              {isPartiallySelected && !isAllSelected && <Minus className="h-3 w-3" />}
            </button>
          )}
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {t('purchases.totalItems', { count: totalCount })}
            {filteredPurchases.length !== totalCount &&
              ` (${filteredPurchases.length} ${t('common.filter').toLowerCase()})`}
          </p>
        </div>
        {showPagination && (
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {t('common.page')} {currentPage} {t('common.of')} {totalPages}
          </p>
        )}
      </div>

      {/* Listing */}
      {listingItems.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center">
          <ShoppingBag className="h-12 w-12 text-gray-300 dark:text-gray-600" />
          <p className="mt-4 text-gray-500 dark:text-gray-400">
            {totalCount === 0 ? t('purchases.noData') : t('common.noResults')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {pagedItems.map((item) => {
            if (item.type === 'purchase') {
              return (
                <PurchaseCard
                  key={item.purchase.id}
                  purchase={item.purchase}
                  tagMode={tagMode}
                  isTagged={assignedTargetIds?.has(item.purchase.id)}
                  onTagToggle={onTagToggle}
                  tagGroups={allTagGroups ?? EMPTY_TAG_GROUPS}
                  tagAssignments={assignmentsByTarget.get(item.purchase.id) ?? EMPTY_ASSIGNMENTS}
                />
              );
            }
            return (
              <PurchaseGroupCard
                key={item.groupData.group.id}
                group={item.groupData.group}
                memberPurchases={item.groupData.memberPurchases}
                totalPrice={item.groupData.totalPrice}
                latestDate={item.groupData.latestDate}
                currency={item.groupData.currency}
                tagMode={tagMode}
                isTagged={assignedTargetIds?.has(item.groupData.group.id)}
                onTagToggle={onTagToggle}
                tagGroups={allTagGroups ?? EMPTY_TAG_GROUPS}
                tagAssignments={assignmentsByTarget.get(item.groupData.group.id) ?? EMPTY_ASSIGNMENTS}
              />
            );
          })}
        </div>
      )}

      {/* Pagination controls */}
      {showPagination && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
            disabled={currentPage <= 1}
            className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            <ChevronLeft className="h-4 w-4" />
            {t('common.previous')}
          </button>

          {/* Page number buttons */}
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1)
              .filter((page) => {
                // Show first, last, current, and neighbours
                if (page === 1 || page === totalPages) return true;
                if (Math.abs(page - currentPage) <= 1) return true;
                return false;
              })
              .reduce<(number | 'ellipsis')[]>((acc, page, idx, arr) => {
                if (idx > 0 && page - (arr[idx - 1] as number) > 1) {
                  acc.push('ellipsis');
                }
                acc.push(page);
                return acc;
              }, [])
              .map((item, idx) =>
                item === 'ellipsis' ? (
                  <span
                    key={`e-${idx}`}
                    className="px-1 text-sm text-gray-400 dark:text-gray-500"
                  >
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    onClick={() => setCurrentPage(item)}
                    className={`min-w-[36px] rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                      item === currentPage
                        ? 'bg-primary-100 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300'
                        : 'text-gray-600 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800'
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}
          </div>

          <button
            onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
            disabled={currentPage >= totalPages}
            className="flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium text-gray-600 transition-colors hover:bg-gray-100 disabled:pointer-events-none disabled:opacity-40 dark:text-gray-400 dark:hover:bg-gray-800"
          >
            {t('common.next')}
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
