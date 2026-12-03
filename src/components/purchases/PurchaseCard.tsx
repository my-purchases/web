import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Purchase, TagAssignment, TagGroup } from '@/db';
import { usePurchaseStore, useSettingsStore } from '@/stores';
import { formatDate, formatCurrency } from '@/utils';
import { ExternalLink, Check, Tag } from 'lucide-react';
import { TagAssigner } from '@/components/tags/TagAssigner';
import type { TagAssignmentModeState } from '@/components/tags/TagAssignmentBar';

interface PurchaseCardProps {
  purchase: Purchase;
  showTagAssigner?: boolean;
  tagMode?: TagAssignmentModeState;
  isTagged?: boolean;
  onTagToggle?: (targetId: string, targetType: 'purchase' | 'group') => void;
  tagGroups?: TagGroup[];
  tagAssignments?: TagAssignment[];
}

export const PurchaseCard = memo(function PurchaseCard({
  purchase,
  showTagAssigner = true,
  tagMode,
  isTagged,
  onTagToggle,
  tagGroups,
  tagAssignments,
}: PurchaseCardProps) {
  const { t } = useTranslation();
  const isSelected = usePurchaseStore((s) => s.selectedPurchaseIds.has(purchase.id));
  const toggleSelection = usePurchaseStore((s) => s.toggleSelection);
  const preferredCurrency = useSettingsStore((s) => s.preferredCurrency);
  const isTagMode = tagMode?.active && onTagToggle;

  const showConverted =
    preferredCurrency &&
    purchase.convertedPrice !== undefined &&
    purchase.convertedCurrency === preferredCurrency &&
    purchase.currency !== preferredCurrency;

  const handleCardClick = () => {
    if (isTagMode) {
      onTagToggle(purchase.id, 'purchase');
    }
  };

  return (
    <div
      onClick={handleCardClick}
      className={`group relative rounded-xl border bg-white p-4 transition-all dark:bg-gray-900 ${
        isTagMode
          ? isTagged
            ? 'border-primary-500 ring-2 ring-primary-500/20 cursor-pointer hover:ring-primary-500/40'
            : 'border-gray-200 dark:border-gray-800 cursor-pointer hover:border-primary-300 hover:bg-primary-50/30 dark:hover:border-primary-700 dark:hover:bg-primary-900/10'
          : isSelected
            ? 'border-primary-500 ring-2 ring-primary-500/20'
            : 'border-gray-200 dark:border-gray-800 hover:shadow-md'
      }`}
    >
      <div className="flex gap-4">
        {/* Selection checkbox / Tag indicator */}
        {isTagMode ? (
          <div
            className={`mt-1 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded transition-colors ${
              isTagged
                ? 'bg-primary-500 text-white'
                : 'border border-gray-300 dark:border-gray-600'
            }`}
          >
            {isTagged && <Tag className="h-3 w-3" />}
          </div>
        ) : (
          <button
            onClick={(e) => { e.stopPropagation(); toggleSelection(purchase.id); }}
            className={`mt-1 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded border transition-colors ${
              isSelected
                ? 'border-primary-500 bg-primary-500 text-white'
                : 'border-gray-300 hover:border-primary-400 dark:border-gray-600'
            }`}
          >
            {isSelected && <Check className="h-3 w-3" />}
          </button>
        )}

        {/* Image */}
        {purchase.imageUrl ? (
          <img
            src={purchase.imageUrl}
            alt={purchase.title}
            className="h-20 w-20 flex-shrink-0 rounded-lg object-cover bg-gray-100 dark:bg-gray-800"
            loading="lazy"
          />
        ) : (
          <div className="flex h-20 w-20 flex-shrink-0 items-center justify-center rounded-lg bg-gray-100 dark:bg-gray-800">
            <span className="text-2xl text-gray-400">📦</span>
          </div>
        )}

        {/* Content */}
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-medium text-gray-900 dark:text-white line-clamp-2">
              {purchase.title}
            </h3>
            <div className="flex-shrink-0 text-right">
              {showConverted ? (
                <>
                  <span className="block text-sm font-semibold text-gray-900 dark:text-white">
                    {formatCurrency(purchase.convertedPrice!, purchase.convertedCurrency!)}
                  </span>
                  <span className="block text-xs text-gray-400 dark:text-gray-500">
                    {formatCurrency(purchase.price, purchase.currency)}
                  </span>
                </>
              ) : (
                <span className="text-sm font-semibold text-gray-900 dark:text-white">
                  {formatCurrency(purchase.price, purchase.currency)}
                </span>
              )}
            </div>
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-gray-500 dark:text-gray-400">
            <span>{formatDate(purchase.purchaseDate)}</span>
            <span className="rounded-full bg-gray-100 px-2 py-0.5 font-medium dark:bg-gray-800">
              {purchase.providerId}
            </span>
            {purchase.categoryName && (
              <span>{purchase.categoryName}</span>
            )}
          </div>

          {/* Tags */}
          {showTagAssigner && (
            <div className="mt-2">
              <TagAssigner
                targetId={purchase.id}
                targetType="purchase"
                tagGroups={tagGroups}
                assignments={tagAssignments}
              />
            </div>
          )}
        </div>

        {/* External link */}
        {purchase.originalUrl && !isTagMode && (
          <a
            href={purchase.originalUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="mt-1 flex-shrink-0 text-gray-400 opacity-0 group-hover:opacity-100 hover:text-primary-500 transition-all"
            title={t('purchases.viewOriginal')}
          >
            <ExternalLink className="h-4 w-4" />
          </a>
        )}
      </div>
    </div>
  );
});
