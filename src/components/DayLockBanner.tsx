import React from 'react';
import { Lock } from 'lucide-react';
import { formatDateHuman } from '../lib/dateUtils';

interface Props {
  dateKey: string;
  onOpenDayPage: () => void;
}

export const DayLockBanner: React.FC<Props> = ({ dateKey, onOpenDayPage }) => {
  return (
    <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
      <div className="flex items-start sm:items-center gap-2.5 text-sm text-[#B91C1C] dark:text-red-300">
        <Lock className="h-4 w-4 shrink-0 mt-0.5 sm:mt-0" />
        <span>
          <strong>{formatDateHuman(dateKey)} is closed.</strong> Adding, editing, and deleting records are locked for this date.
        </span>
      </div>
      <button
        type="button"
        onClick={onOpenDayPage}
        className="self-start sm:self-auto px-3.5 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-800 bg-white dark:bg-red-950/60 text-[#B91C1C] dark:text-red-200 hover:bg-red-50 dark:hover:bg-red-900/40 transition-colors whitespace-nowrap shrink-0"
      >
        Open This Day
      </button>
    </div>
  );
};
