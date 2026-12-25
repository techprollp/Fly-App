import React, { useMemo, useState } from 'react';
import { Check, CheckSquare, Pencil, Plus, Square, Trash2, X } from 'lucide-react';
import { FIELD_LIMITS, type NoteTaskEntry, type TaskPriority } from '../types/flybook';
import { createNoteTask, deleteNoteTask, toggleTaskCompleted, updateNoteTask } from '../lib/flybookService';
import { DayLockBanner } from './DayLockBanner';

interface Props {
  uid: string;
  selectedDate: string;
  isDayOpen: boolean;
  dualDbEnabled: boolean;
  notes: NoteTaskEntry[];
  onOpenDayPage: () => void;
}

export const NotesTasksView: React.FC<Props> = ({
  uid,
  selectedDate,
  isDayOpen,
  dualDbEnabled,
  notes,
  onOpenDayPage,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isTask, setIsTask] = useState(true);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [completed, setCompleted] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'done' | 'notes'>('all');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const dayItems = useMemo(
    () => notes.filter((n) => n.date === selectedDate),
    [notes, selectedDate]
  );

  const filtered = useMemo(() => {
    return dayItems.filter((n) => {
      if (filter === 'pending') return n.isTask && !n.completed;
      if (filter === 'done') return n.isTask && n.completed;
      if (filter === 'notes') return !n.isTask;
      return true;
    });
  }, [dayItems, filter]);

  const counts = useMemo(() => {
    const tasks = dayItems.filter((n) => n.isTask);
    const done = tasks.filter((n) => n.completed).length;
    return {
      total: dayItems.length,
      tasks: tasks.length,
      done,
      pending: tasks.length - done,
    };
  }, [dayItems]);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setContent('');
    setPriority('medium');
    setCompleted(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDayOpen) return;
    setError(null);
    setFeedback(null);
    if (!title.trim()) {
      setError('Enter a title for this task or note.');
      return;
    }
    setSaving(true);
    try {
      const payload = { date: selectedDate, title, content, isTask, completed, priority };
      if (editingId) {
        await updateNoteTask(uid, editingId, payload, dualDbEnabled);
        setFeedback('Updated.');
      } else {
        await createNoteTask(uid, payload, dualDbEnabled);
        setFeedback(isTask ? 'Task added and synced.' : 'Note saved and synced.');
      }
      resetForm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (n: NoteTaskEntry) => {
    if (!isDayOpen) return;
    setEditingId(n.id);
    setIsTask(n.isTask);
    setTitle(n.title);
    setContent(n.content || '');
    setPriority(n.priority);
    setCompleted(n.completed);
    setFeedback(null);
    setError(null);
  };

  const handleToggle = async (n: NoteTaskEntry) => {
    if (!isDayOpen || !n.isTask) return;
    try {
      await toggleTaskCompleted(uid, n.id, !n.completed, dualDbEnabled);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update task.');
    }
  };

  const handleDelete = async (id: string) => {
    if (!isDayOpen) return;
    try {
      await deleteNoteTask(uid, id, dualDbEnabled);
      setConfirmDeleteId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete.');
    }
  };

  return (
    <div className="space-y-6">
      {!isDayOpen && <DayLockBanner dateKey={selectedDate} onOpenDayPage={onOpenDayPage} />}

      <section className="grid grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Pending Tasks</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
            {counts.pending}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Completed</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#15803D] dark:text-emerald-400 tabular-nums">
            {counts.done}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Records</p>
          <p className="mt-1.5 font-mono text-xl font-semibold text-[#1B2A4A] dark:text-slate-100 tabular-nums">
            {counts.total}
          </p>
        </div>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26]">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={() => setIsTask(true)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                isTask
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Daily Task
            </button>
            <button
              type="button"
              disabled={!isDayOpen}
              onClick={() => setIsTask(false)}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors ${
                !isTask
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              Daily Note
            </button>
          </div>
          {editingId && (
            <button
              type="button"
              onClick={resetForm}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300"
            >
              <X className="h-3.5 w-3.5" /> Cancel
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
            <div className="sm:col-span-3">
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                {isTask ? 'Task Title' : 'Note Title'}
              </label>
              <input
                type="text"
                value={title}
                disabled={!isDayOpen}
                maxLength={FIELD_LIMITS.TITLE_MAX}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isTask ? 'e.g., Reconcile evening cash drawer' : 'e.g., Supplier meeting summary'}
                required
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                value={priority}
                disabled={!isDayOpen}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1.5">
              Details (Optional)
            </label>
            <textarea
              rows={3}
              value={content}
              disabled={!isDayOpen}
              maxLength={FIELD_LIMITS.CONTENT_MAX}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write instructions, remarks, or daily reminders..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1B2A4A] disabled:opacity-50"
            />
          </div>

          {error && <p className="text-xs text-[#B91C1C] dark:text-red-400">{error}</p>}
          {feedback && (
            <p className="inline-flex items-center gap-1.5 text-xs text-[#15803D] dark:text-emerald-400">
              <Check className="h-3.5 w-3.5" /> {feedback}
            </p>
          )}

          <button
            type="submit"
            disabled={!isDayOpen || saving}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] rounded-lg bg-[#1B2A4A] hover:bg-[#24365C] disabled:opacity-50 text-white text-sm font-medium px-5 transition-colors cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>{saving ? 'Saving...' : editingId ? 'Update' : isTask ? 'Add Task' : 'Save Note'}</span>
          </button>
        </form>
      </section>

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131A26] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800/80">
            {(['all', 'pending', 'done', 'notes'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors ${
                  filter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {filtered.length} shown
          </span>
        </div>

        {filtered.length === 0 ? (
          <p className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No tasks or notes match this view.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {filtered.map((n) => (
              <div
                key={n.id}
                className="px-5 py-4 flex items-start justify-between gap-4 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  {n.isTask ? (
                    <button
                      type="button"
                      disabled={!isDayOpen}
                      onClick={() => handleToggle(n)}
                      className="min-h-[32px] min-w-[32px] -ml-1 flex items-center justify-center rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white disabled:opacity-40"
                      aria-label={n.completed ? 'Mark incomplete' : 'Mark complete'}
                    >
                      {n.completed ? (
                        <CheckSquare className="h-5 w-5 text-[#15803D] dark:text-emerald-400" />
                      ) : (
                        <Square className="h-5 w-5" />
                      )}
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-slate-400 pt-1.5 shrink-0 w-7">Note</span>
                  )}

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm font-medium ${
                        n.isTask && n.completed
                          ? 'line-through text-slate-400 dark:text-slate-500'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {n.title}
                    </p>
                    {n.content && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 whitespace-pre-wrap leading-relaxed">
                        {n.content}
                      </p>
                    )}
                    <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
                      {n.isTask ? (n.completed ? 'Completed' : 'Pending') : 'Saved note'} ·{' '}
                      <span
                        className={
                          n.priority === 'high'
                            ? 'text-[#B91C1C] dark:text-red-400 font-medium'
                            : ''
                        }
                      >
                        {n.priority.charAt(0).toUpperCase() + n.priority.slice(1)} priority
                      </span>
                    </p>
                  </div>
                </div>

                {isDayOpen && (
                  <div className="flex items-center gap-1 shrink-0">
                    {confirmDeleteId === n.id ? (
                      <span className="inline-flex items-center gap-2 text-xs">
                        <button
                          type="button"
                          onClick={() => handleDelete(n.id)}
                          className="font-medium text-[#B91C1C] dark:text-red-400"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-slate-500"
                        >
                          Cancel
                        </button>
                      </span>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(n)}
                          className="p-2 rounded-md text-slate-500 hover:text-[#1B2A4A] dark:hover:text-white"
                          aria-label="Edit item"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(n.id)}
                          className="p-2 rounded-md text-slate-500 hover:text-[#B91C1C] dark:hover:text-red-400"
                          aria-label="Delete item"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
