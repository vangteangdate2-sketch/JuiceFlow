import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import type { CategoryScope } from '../types';

interface CategoryScopeOption {
  value: CategoryScope;
  label: string;
  labelKm: string;
}

const SCOPE_OPTIONS: CategoryScopeOption[] = [
  { value: 'product', label: 'Products & POS', labelKm: 'ផលិតផល និង POS' },
  { value: 'inventory', label: 'Inventory', labelKm: 'ស្តុកទំនិញ' },
  { value: 'both', label: 'Both', labelKm: 'ទាំងពីរ' },
];

interface CategoryScopeDropdownProps {
  id?: string;
  value: CategoryScope;
  onChange: (scope: CategoryScope) => void;
  isKm: boolean;
  disabled?: boolean;
  align?: 'left' | 'right';
}

export const CategoryScopeDropdown: React.FC<CategoryScopeDropdownProps> = ({
  id,
  value,
  onChange,
  isKm,
  disabled = false,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const selectedOption =
    SCOPE_OPTIONS.find((opt) => opt.value === value) || SCOPE_OPTIONS[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={isKm ? 'វិសាលភាពប្រភេទ' : 'Category scope'}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full h-11 px-3.5 inline-flex items-center justify-between gap-2.5 text-sm border border-slate-200/80 dark:border-emerald-950/70 rounded-xl bg-slate-50/70 dark:bg-[#0b130f]/80 text-slate-900 dark:text-[#F1F5F3] hover:border-slate-300 dark:hover:border-emerald-800/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0D5C3E]/25 dark:focus-visible:ring-emerald-400/25 focus-visible:border-[#0D5C3E] dark:focus-visible:border-emerald-500 disabled:opacity-50 transition-colors whitespace-nowrap"
      >
        <span className="font-medium text-sm whitespace-nowrap">
          {isKm ? selectedOption.labelKm : selectedOption.label}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 dark:text-emerald-400/60 shrink-0 transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={isKm ? 'វិសាលភាពប្រភេទ' : 'Category scope'}
          className={`animate-popover absolute z-30 mt-1.5 min-w-full w-max max-w-[calc(100vw-2rem)] rounded-xl border border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#131D18] shadow-lg p-1.5 space-y-1 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          {SCOPE_OPTIONS.map((opt) => {
            const isSelected = opt.value === value;
            const optLabel = isKm ? opt.labelKm : opt.label;
            return (
              <button
                key={opt.value}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`w-full min-h-[40px] px-3 py-1.5 rounded-lg flex items-center justify-between gap-3 text-left text-sm font-medium whitespace-nowrap transition-colors ${
                  isSelected
                    ? 'bg-stone-100 dark:bg-[#1F3028] text-slate-900 dark:text-[#F1F5F3]'
                    : 'text-slate-700 dark:text-[#D5DFDA] hover:bg-stone-50 dark:hover:bg-[#18251F]'
                }`}
              >
                <span>{optLabel}</span>
                {isSelected && (
                  <Check className="w-4 h-4 text-[#0D5C3E] dark:text-[#34D399] shrink-0" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
