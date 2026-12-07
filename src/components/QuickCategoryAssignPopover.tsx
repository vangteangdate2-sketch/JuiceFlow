import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Plus } from 'lucide-react';
import type { CategoryItem, CategoryScope } from '../types';
import {
  getCategoriesForScope,
  getCategoryDisplayName,
  UNCATEGORIZED_ID,
} from '../utils/categories';
import { ModalPortal } from './ModalPortal';

export interface QuickCategoryAssignPopoverProps {
  open: boolean;
  anchorRect: DOMRect | null;
  categories: CategoryItem[];
  scope: CategoryScope;
  currentCategoryId?: string;
  isKm: boolean;
  newCategoryPlaceholder: string;
  addNewCategoryLabel: string;
  saveLabel: string;
  onAssign: (categoryId: string) => Promise<void> | void;
  onCreateAndAssign: (name: string) => Promise<{ ok: boolean; error?: string }>;
  onClose: () => void;
}

/**
 * Helper to identify whether a resolved CategoryItem should display the
 * clickable "+ Assign" trigger instead of static "Uncategorized" text.
 */
export function isUncategorizedCategory(cat?: CategoryItem | null): boolean {
  if (!cat) return true;
  if (cat.id === UNCATEGORIZED_ID) return true;
  const normEn = (cat.name || '').trim().toLowerCase();
  const normKm = (cat.nameVi || '').trim().toLowerCase();
  return (
    normEn === '' ||
    normEn === 'uncategorized' ||
    normKm === 'គ្មានប្រភេទ' ||
    normKm === 'មិនទាន់ចាត់ប្រភេទ'
  );
}

/**
 * Portaled inline category assignment popover anchored to a row's "+ Assign" trigger.
 * Never clipped by overflow-x-auto or overflow-hidden table containers.
 */
export const QuickCategoryAssignPopover: React.FC<QuickCategoryAssignPopoverProps> = ({
  open,
  anchorRect,
  categories,
  scope,
  currentCategoryId,
  isKm,
  newCategoryPlaceholder,
  addNewCategoryLabel,
  saveLabel,
  onAssign,
  onCreateAndAssign,
  onClose,
}) => {
  const popoverRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number; ready: boolean }>({
    top: 0,
    left: 0,
    ready: false,
  });

  const scopedCategories = useMemo(
    () =>
      getCategoriesForScope(categories, scope).filter((cat) => !isUncategorizedCategory(cat)),
    [categories, scope]
  );

  // Reset internal form state whenever opened for a fresh item
  useEffect(() => {
    if (!open) {
      setCreating(false);
      setNewName('');
      setErrorMsg(null);
      setSubmitting(false);
      setPosition((prev) => ({ ...prev, ready: false }));
    }
  }, [open, anchorRect]);

  // Focus input automatically when expanding "+ New Category"
  useEffect(() => {
    if (open && creating) {
      const raf = window.requestAnimationFrame(() => inputRef.current?.focus());
      return () => window.cancelAnimationFrame(raf);
    }
  }, [open, creating]);

  // Viewport-aware placement (flips above trigger if near bottom edge, clamps X)
  useLayoutEffect(() => {
    if (!open || !anchorRect) return;
    const width = 236;
    const measuredHeight = popoverRef.current?.offsetHeight || 260;
    const margin = 12;
    const gap = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left = anchorRect.left;
    if (left + width > vw - margin) {
      left = vw - width - margin;
    }
    if (left < margin) {
      left = margin;
    }

    const spaceBelow = vh - anchorRect.bottom - margin;
    const spaceAbove = anchorRect.top - margin;
    const top =
      spaceBelow >= measuredHeight || spaceBelow >= spaceAbove
        ? Math.min(anchorRect.bottom + gap, vh - measuredHeight - margin)
        : Math.max(margin, anchorRect.top - measuredHeight - gap);

    setPosition({ top: Math.max(margin, top), left, ready: true });
  }, [open, anchorRect, creating, scopedCategories.length, errorMsg]);

  // Dismiss on outside pointer click, Escape key, resize, or external page scroll
  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (popoverRef.current?.contains(target)) return;
      if (target.closest('[data-category-assign-trigger="true"]')) return;
      onClose();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };

    const handleScroll = (e: Event) => {
      const target = e.target as Node | null;
      if (target && popoverRef.current?.contains(target)) return;
      onClose();
    };

    const handleResize = () => onClose();

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, onClose]);

  if (!open || !anchorRect) return null;

  const handleSelectCategory = async (categoryId: string) => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await onAssign(categoryId);
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const res = await onCreateAndAssign(trimmed);
      if (!res.ok) {
        setErrorMsg(
          res.error || (isKm ? 'មិនអាចបង្កើតប្រភេទបានទេ។' : 'Could not create category.')
        );
        return;
      }
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalPortal lockScroll={false}>
      <div
        ref={popoverRef}
        role="dialog"
        aria-label={isKm ? 'កំណត់ប្រភេទ' : 'Assign category'}
        onClick={(e) => e.stopPropagation()}
        style={{
          top: `${position.top}px`,
          left: `${position.left}px`,
          opacity: position.ready ? 1 : 0,
        }}
        className="fixed z-50 w-[236px] rounded-xl border border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#131D18] shadow-xl shadow-stone-900/10 dark:shadow-black/50 overflow-hidden transition-opacity duration-100"
      >
        {/* Existing categories list */}
        <div className="max-h-56 overflow-y-auto py-1.5">
          {scopedCategories.length === 0 ? (
            <p className="px-3 py-2 text-xs text-stone-500 dark:text-[#94A39B]">
              {isKm ? 'មិនទាន់មានប្រភេទទេ' : 'No categories yet'}
            </p>
          ) : (
            scopedCategories.map((cat) => {
              const isSelected = cat.id === currentCategoryId;
              const label = getCategoryDisplayName(cat, isKm);
              return (
                <button
                  key={cat.id}
                  type="button"
                  disabled={submitting}
                  onClick={() => void handleSelectCategory(cat.id)}
                  className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors disabled:opacity-50 ${
                    isSelected
                      ? 'bg-emerald-50/80 dark:bg-[#0D382B]/70 text-emerald-700 dark:text-emerald-300 font-medium'
                      : 'text-stone-800 dark:text-[#E7EFEA] hover:bg-stone-100/80 dark:hover:bg-[#1A2922]'
                  }`}
                >
                  <span className="truncate">{label}</span>
                  {isSelected && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })
          )}
        </div>

        {/* Quick "+ New Category" footer */}
        <div className="border-t border-stone-100 dark:border-[#1F3028] p-2 bg-stone-50/60 dark:bg-[#101814]">
          {!creating ? (
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setCreating(true);
                setErrorMsg(null);
              }}
              className="w-full px-2 py-1.5 rounded-lg text-left text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50/80 dark:hover:bg-[#0D382B]/50 inline-flex items-center gap-1.5 transition-colors"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{addNewCategoryLabel.replace(/^\+\s*/, '')}</span>
            </button>
          ) : (
            <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-1.5">
              <input
                ref={inputRef}
                type="text"
                maxLength={64}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder={newCategoryPlaceholder}
                className="w-full h-8 px-2.5 text-xs rounded-lg border border-stone-200 dark:border-[#2A3F34] bg-white dark:bg-[#18251F] text-stone-900 dark:text-[#F1F5F3] placeholder:text-stone-400 dark:placeholder:text-[#6B7E74] focus:outline-none focus:ring-2 focus:ring-emerald-500/40 focus:border-emerald-500"
              />
              {errorMsg && (
                <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-snug px-0.5">
                  {errorMsg}
                </p>
              )}
              <div className="flex items-center justify-end gap-1.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    setCreating(false);
                    setNewName('');
                    setErrorMsg(null);
                  }}
                  className="px-2 py-1 text-[11px] font-medium text-stone-500 dark:text-[#94A39B] hover:text-stone-800 dark:hover:text-[#F1F5F3] rounded-md transition-colors"
                >
                  {isKm ? 'បោះបង់' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  disabled={submitting || !newName.trim()}
                  className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-[#0F5C43] dark:bg-[#10B981] text-white dark:text-[#042419] hover:opacity-95 disabled:opacity-45 inline-flex items-center gap-1 transition-opacity"
                >
                  {submitting && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                  <span>{saveLabel}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
