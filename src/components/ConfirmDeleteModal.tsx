import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { EntryModal } from './EntryModal';

interface ConfirmDeleteModalProps {
  open: boolean;
  title?: string;
  itemLabel?: string;
  description?: string;
  confirmText?: string;
  deleting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmDeleteModal: React.FC<ConfirmDeleteModalProps> = ({
  open,
  title = 'Confirm Delete',
  itemLabel,
  description = 'This action cannot be undone.',
  confirmText = 'Delete',
  deleting = false,
  onCancel,
  onConfirm,
}) => {
  return (
    <EntryModal
      open={open}
      title={title}
      maxWidthClass="max-w-sm"
      onClose={deleting ? () => {} : onCancel}
    >
      <div className="p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="shrink-0 h-9 w-9 rounded-full bg-red-50 dark:bg-red-950/50 flex items-center justify-center text-[#B91C1C] dark:text-red-400">
            <AlertTriangle className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0 space-y-1">
            {itemLabel && (
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                Are you sure you want to delete <span className="font-semibold">&ldquo;{itemLabel}&rdquo;</span>?
              </p>
            )}
            {!itemLabel && (
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                Are you sure you want to delete this item?
              </p>
            )}
            <p className="text-xs text-slate-500 dark:text-slate-400">{description}</p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            disabled={deleting}
            onClick={onCancel}
            className="min-h-[38px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={deleting}
            onClick={onConfirm}
            className="min-h-[38px] px-4 rounded-lg bg-[#B91C1C] hover:bg-red-800 text-white text-xs font-medium disabled:opacity-50 cursor-pointer"
          >
            {deleting ? 'Deleting...' : confirmText}
          </button>
        </div>
      </div>
    </EntryModal>
  );
};
