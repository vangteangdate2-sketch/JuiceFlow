import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Briefcase,
  ChevronDown,
  Copy,
  Edit2,
  Home,
  MoreVertical,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useStore } from '../context/StoreContext';
import { useUndoToast } from '../context/UndoToastContext';
import { useFilterVisibility } from '../hooks/useFilterVisibility';
import type { Expense, ExpenseCategory, ExpenseScope, PaymentMethod } from '../types';
import { formatKhr, formatUsdRef, todayIso } from '../utils/format';
import { isLegacyInventoryPurchaseExpense, normalizePaymentMethod } from '../utils/inventoryEngine';
import { getPaymentTextColor } from '../utils/paymentColors';
import { CurrencyInput } from '../components/CurrencyInput';
import { FloatingActionBar } from '../components/FloatingActionBar';
import { InfoHint } from '../components/InfoHint';
import { ModalPortal } from '../components/ModalPortal';

const ALL_CATEGORIES: ExpenseCategory[] = [
  'ingredients',
  'packaging',
  'utilities',
  'equipment',
  'rent',
  'transport',
  'household',
  'travel',
  'other',
];

const BUSINESS_CATEGORY_PILLS: { id: ExpenseCategory; labelEn: string; labelKm: string }[] = [
  { id: 'packaging', labelEn: 'Packaging', labelKm: 'សម្ភារៈវេចខ្ចប់' },
  { id: 'utilities', labelEn: 'Utilities', labelKm: 'ទឹក និងភ្លើង' },
  { id: 'equipment', labelEn: 'Equipment', labelKm: 'ឧបករណ៍' },
  { id: 'rent', labelEn: 'Rent & Staff', labelKm: 'ឈ្នួលទីតាំង និងបុគ្គលិក' },
  { id: 'transport', labelEn: 'Transport', labelKm: 'ដឹកជញ្ជូន' },
  { id: 'other', labelEn: 'Other', labelKm: 'ផ្សេងៗ' },
];

const HOUSEHOLD_CATEGORY_PILLS: { id: ExpenseCategory; labelEn: string; labelKm: string }[] = [
  { id: 'household', labelEn: 'Household', labelKm: 'គ្រួសារ' },
  { id: 'travel', labelEn: 'Travel', labelKm: 'ធ្វើដំណើរ' },
  { id: 'other', labelEn: 'Other', labelKm: 'ផ្សេងៗ' },
];

interface QuickRepeatPreset {
  key: string;
  title: string;
  scope: ExpenseScope;
  category: ExpenseCategory;
  amountKhr: number;
  paymentMethod: PaymentMethod;
  vendor: string;
  count: number;
}

interface ExpensesViewProps {
  autoOpenAdd?: boolean;
  onAutoOpenHandled?: () => void;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({
  autoOpenAdd = false,
  onAutoOpenHandled,
}) => {
  const { settings, expenses, purchases, saveExpense, deleteExpense, t } = useStore();
  const isKm = settings.language === 'km';
  const usdRate = settings.posExchangeRate || settings.usdRate || 4000;

  const [scopeFilter, setScopeFilter] = useState<'all' | ExpenseScope>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [paymentFilter, setPaymentFilter] = useState<'all' | PaymentMethod>('all');
  const [search, setSearch] = useState('');
  const { filtersOpen, toggleFilters } = useFilterVisibility();
  const drawerFilterCount =
    (categoryFilter !== 'all' ? 1 : 0) + (paymentFilter !== 'all' ? 1 : 0);
  const hasActiveFilters =
    categoryFilter !== 'all' ||
    paymentFilter !== 'all' ||
    scopeFilter !== 'all' ||
    search.trim().length > 0;

  // Compact inline Add / Edit Expense form state
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [title, setTitle] = useState('');
  const [scope, setScope] = useState<ExpenseScope>('business');
  const [category, setCategory] = useState<ExpenseCategory>('packaging');
  const [currency, setCurrency] = useState<'KHR' | 'USD'>('KHR');
  const [amountKhr, setAmountKhr] = useState(0);
  const [expenseDate, setExpenseDate] = useState(todayIso());
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [vendor, setVendor] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const { showUndoToast, showNoticeToast } = useUndoToast();
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const [highlightedExpenseId, setHighlightedExpenseId] = useState<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  // Floating row action menu state (matches ProductsView)
  const [openMenuExpenseId, setOpenMenuExpenseId] = useState<string | null>(null);
  const [menuCoords, setMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    placement: 'down' | 'up';
  } | null>(null);
  const actionMenuRef = useRef<HTMLDivElement | null>(null);

  const closeRowActionMenu = () => {
    setOpenMenuExpenseId(null);
    setMenuCoords(null);
  };

  const toggleRowActionMenu = (expenseId: string, triggerEl: HTMLButtonElement) => {
    if (openMenuExpenseId === expenseId) {
      closeRowActionMenu();
      return;
    }
    const rect = triggerEl.getBoundingClientRect();
    const estimatedMenuHeight = 164;
    const spaceBelow = window.innerHeight - rect.bottom;
    const placement: 'down' | 'up' =
      spaceBelow < estimatedMenuHeight && rect.top > estimatedMenuHeight ? 'up' : 'down';
    const right = Math.max(12, window.innerWidth - rect.right);

    setOpenMenuExpenseId(expenseId);
    setMenuCoords(
      placement === 'down'
        ? { top: rect.bottom + 6, right, placement }
        : { bottom: window.innerHeight - rect.top + 6, right, placement }
    );
  };

  const activeMenuExpense = useMemo(
    () => (openMenuExpenseId ? expenses.find((e) => e.id === openMenuExpenseId) || null : null),
    [openMenuExpenseId, expenses]
  );

  useEffect(() => {
    if (!openMenuExpenseId) return;

    const handlePointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (actionMenuRef.current?.contains(target)) return;
      if (target.closest('[data-row-menu-trigger="true"]')) return;
      closeRowActionMenu();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeRowActionMenu();
      }
    };

    const handleScrollOrResize = () => {
      closeRowActionMenu();
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown, { passive: true });
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openMenuExpenseId]);

  const triggerHighlightExpense = (id: string) => {
    setHighlightedExpenseId(id);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedExpenseId((prev) => (prev === id ? null : prev));
      highlightTimerRef.current = null;
    }, 2800);
  };

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!formOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setEditing(null);
        setFormOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [formOpen]);

  const totals = useMemo(() => {
    const operating = expenses
      .filter((e) => e.scope === 'business' && !isLegacyInventoryPurchaseExpense(e))
      .reduce((sum, e) => sum + e.amountKhr, 0);
    const legacyStockPurchases = expenses
      .filter((e) => e.scope === 'business' && isLegacyInventoryPurchaseExpense(e))
      .reduce((sum, e) => sum + e.amountKhr, 0);
    const stockPurchasesTotal =
      legacyStockPurchases + purchases.reduce((sum, p) => sum + p.totalCostKhr, 0);
    const household = expenses
      .filter((e) => e.scope === 'household')
      .reduce((sum, e) => sum + e.amountKhr, 0);
    return { operating, stockPurchasesTotal, household };
  }, [expenses, purchases]);

  const scopeCounts = useMemo(() => {
    let business = 0;
    let household = 0;
    for (const e of expenses) {
      if (e.scope === 'household') household += 1;
      else business += 1;
    }
    return { all: expenses.length, business, household };
  }, [expenses]);

  // 4-5 most frequent past expenses for the "Quick Repeat Recent" horizontal strip
  const quickRepeatItems = useMemo<QuickRepeatPreset[]>(() => {
    const grouped = new Map<
      string,
      {
        title: string;
        scope: ExpenseScope;
        category: ExpenseCategory;
        amounts: number[];
        paymentMethod: PaymentMethod;
        vendor: string;
        count: number;
        latestDate: string;
      }
    >();

    for (const e of expenses) {
      const norm = e.title.trim().toLowerCase();
      if (!norm) continue;
      const existing = grouped.get(norm);
      if (!existing) {
        grouped.set(norm, {
          title: e.title.trim(),
          scope: e.scope,
          category: e.category,
          amounts: [e.amountKhr],
          paymentMethod: e.paymentMethod,
          vendor: e.vendor,
          count: 1,
          latestDate: e.expenseDate,
        });
      } else {
        existing.count += 1;
        existing.amounts.push(e.amountKhr);
        if (e.expenseDate >= existing.latestDate) {
          existing.latestDate = e.expenseDate;
          existing.category = e.category;
          existing.scope = e.scope;
          existing.paymentMethod = e.paymentMethod;
          existing.vendor = e.vendor || existing.vendor;
        }
      }
    }

    return Array.from(grouped.entries())
      .map(([key, g]) => {
        const sortedAmts = [...g.amounts].sort((a, b) => a - b);
        const typicalAmount = sortedAmts[Math.floor(sortedAmts.length / 2)] || 0;
        return {
          key,
          title: g.title,
          scope: g.scope,
          category: g.category === 'ingredients' ? 'other' : g.category,
          amountKhr: typicalAmount,
          paymentMethod: g.paymentMethod,
          vendor: g.vendor,
          count: g.count,
          latestDate: g.latestDate,
        };
      })
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.latestDate.localeCompare(a.latestDate);
      })
      .slice(0, 5);
  }, [expenses]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return expenses.filter((e) => {
      if (scopeFilter !== 'all' && e.scope !== scopeFilter) return false;
      if (categoryFilter !== 'all' && e.category !== categoryFilter) return false;
      if (paymentFilter !== 'all' && normalizePaymentMethod(e.paymentMethod) !== paymentFilter)
        return false;
      if (!q) return true;
      return (
        e.title.toLowerCase().includes(q) ||
        e.vendor.toLowerCase().includes(q) ||
        e.note.toLowerCase().includes(q) ||
        e.recordedBy.toLowerCase().includes(q)
      );
    });
  }, [expenses, scopeFilter, categoryFilter, paymentFilter, search]);

  const openNew = () => {
    setEditing(null);
    setTitle('');
    const nextScope: ExpenseScope = scopeFilter === 'household' ? 'household' : 'business';
    setScope(nextScope);
    setCategory(nextScope === 'household' ? 'household' : 'packaging');
    setCurrency('KHR');
    setAmountKhr(0);
    setExpenseDate(todayIso());
    setPaymentMethod('cash');
    setVendor('');
    setNote('');
    setFormOpen(true);
    window.requestAnimationFrame(() => titleInputRef.current?.focus());
  };

  useEffect(() => {
    if (!autoOpenAdd) return;
    setEditing(null);
    setTitle('');
    setScope('business');
    setCategory('packaging');
    setCurrency('KHR');
    setAmountKhr(0);
    setExpenseDate(todayIso());
    setPaymentMethod('cash');
    setVendor('');
    setNote('');
    setFormOpen(true);
    onAutoOpenHandled?.();
    window.requestAnimationFrame(() => titleInputRef.current?.focus());
  }, [autoOpenAdd, onAutoOpenHandled]);

  const applyQuickRepeat = (preset: QuickRepeatPreset) => {
    setEditing(null);
    setTitle(preset.title);
    setScope(preset.scope);
    setCategory(preset.category);
    setCurrency('KHR');
    setAmountKhr(Math.max(0, Math.round(preset.amountKhr || 0)));
    setExpenseDate(todayIso());
    setPaymentMethod(preset.paymentMethod);
    setVendor(preset.vendor);
    setNote('');
    setFormOpen(true);
    window.requestAnimationFrame(() => titleInputRef.current?.focus());
  };

  const openDuplicate = (exp: Expense) => {
    setEditing(null);
    setTitle(exp.title);
    setScope(exp.scope);
    setCategory(exp.category);
    setCurrency('KHR');
    setAmountKhr(Math.max(0, Math.round(exp.amountKhr || 0)));
    setExpenseDate(todayIso());
    setPaymentMethod(exp.paymentMethod);
    setVendor(exp.vendor || '');
    setNote(exp.note || '');
    setFormOpen(true);
    window.requestAnimationFrame(() => titleInputRef.current?.focus());
  };

  const openEdit = (exp: Expense) => {
    setEditing(exp);
    setTitle(exp.title);
    setScope(exp.scope);
    setCategory(exp.category);
    setCurrency('KHR');
    setAmountKhr(Math.max(0, Math.round(exp.amountKhr || 0)));
    setExpenseDate(exp.expenseDate);
    setPaymentMethod(exp.paymentMethod);
    setVendor(exp.vendor);
    setNote(exp.note);
    setFormOpen(true);
    window.requestAnimationFrame(() => titleInputRef.current?.focus());
  };

  const handleScopeChange = (nextScope: ExpenseScope) => {
    setScope(nextScope);
    if (nextScope === 'household' && category !== 'household' && category !== 'travel' && category !== 'other') {
      setCategory('household');
    } else if (nextScope === 'business' && (category === 'household' || category === 'travel')) {
      setCategory('utilities');
    }
  };

  const submitExpense = async (mode: 'close' | 'add_another' = 'close') => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle || saving) return;
    setSaving(true);
    try {
      const amountToSave = Math.max(0, Math.round(amountKhr));
      const savedId = await saveExpense({
        id: editing?.id,
        title: trimmedTitle,
        scope,
        category,
        isInventoryPurchase: editing ? editing.isInventoryPurchase : false,
        amountKhr: amountToSave,
        expenseDate,
        paymentMethod,
        vendor: vendor.trim(),
        note: note.trim(),
        linkedIngredientId: editing?.linkedIngredientId || '',
        recordedBy: editing?.recordedBy || settings.activeOperator,
      });
      triggerHighlightExpense(savedId);

      if (mode === 'add_another' && !editing) {
        showNoticeToast({
          message: isKm ? `បានរក្សាទុក "${trimmedTitle}"` : `Saved "${trimmedTitle}"`,
          detail: `${formatKhr(amountToSave)} · ${
            isKm ? 'រួចរាល់សម្រាប់ចំណាយបន្ទាប់' : 'Ready for next expense'
          }`,
        });
        // Reset per-entry fields while retaining smart defaults (scope, category, currency, paymentMethod, expenseDate)
        setTitle('');
        setAmountKhr(0);
        setVendor('');
        setNote('');
        window.requestAnimationFrame(() => titleInputRef.current?.focus());
        return;
      }

      setEditing(null);
      setTitle('');
      setAmountKhr(0);
      setVendor('');
      setNote('');
      setFormOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitExpense('close');
  };

  const handleDeleteWithUndo = async (exp: Expense) => {
    if (editing?.id === exp.id) {
      setEditing(null);
      setFormOpen(false);
    }
    await deleteExpense(exp.id);

    showUndoToast({
      message: isKm ? `បានលុប "${exp.title}"` : `Deleted "${exp.title}"`,
      detail: formatKhr(exp.amountKhr),
      onUndo: async () => {
        await saveExpense({
          id: exp.id,
          title: exp.title,
          scope: exp.scope,
          category: exp.category,
          isInventoryPurchase: exp.isInventoryPurchase,
          amountKhr: exp.amountKhr,
          expenseDate: exp.expenseDate,
          paymentMethod: exp.paymentMethod,
          vendor: exp.vendor,
          note: exp.note,
          linkedIngredientId: exp.linkedIngredientId,
          recordedBy: exp.recordedBy,
        });
      },
    });
  };

  const activeCategoryPills =
    scope === 'household' ? HOUSEHOLD_CATEGORY_PILLS : BUSINESS_CATEGORY_PILLS;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-stone-900 dark:text-[#F1F5F3] tracking-tight">
            {t.expenses.title}
          </h1>
          <InfoHint
            label={isKm ? 'អំពីការគ្រប់គ្រងចំណាយ' : 'About Expenses'}
            text={
              isKm
                ? `${t.expenses.subtitle} កត់ត្រាចំណាយប្រតិបត្តិការ (ឈ្នួល ទឹកភ្លើង ដឹកជញ្ជូន គ្រួសារ) នៅទីនេះ។ ចំណែកការទិញបញ្ចូលស្តុក សូមកត់ត្រានៅទំព័រស្តុកទំនិញ ដើម្បីកុំឱ្យរាប់ត្រួតលើថ្លៃដើម (COGS)។`
                : `${t.expenses.subtitle} Record operating costs (rent, utilities, transport, household) here; log stock & ingredient restocks in Inventory so quantities update automatically without double-counting COGS.`
            }
          />
        </div>
      </div>

      {/* 3-Column Summary Strip (2-col paired cards on <768px, 3-col divided strip on >=768px) */}
      <div className="md:bg-white md:dark:bg-[#131D18] md:border md:border-stone-200 md:dark:border-[#24352C] md:rounded-xl grid grid-cols-1 sm:grid-cols-3 md:divide-y-0 md:divide-x md:divide-stone-200 md:dark:divide-[#24352C] max-md:grid-cols-2 max-md:gap-2.5">
        <div className="p-5 max-md:p-3.5 max-md:bg-white max-md:dark:bg-[#131D18] max-md:border max-md:border-stone-200 max-md:dark:border-[#24352C] max-md:rounded-xl min-w-0">
          <div className="flex flex-wrap items-center gap-x-1">
            <p className="text-xs max-md:text-[11px] font-medium text-stone-500 dark:text-[#94A39B] max-md:truncate">
              {isKm ? 'ចំណាយប្រតិបត្តិការ (P&L)' : 'Operating Expenses (P&L)'}
            </p>
            <InfoHint
              compact
              label={isKm ? 'ចំណាយប្រតិបត្តិការ (P&L)' : 'Operating Expenses (P&L)'}
              text={
                isKm
                  ? 'ចំណាយប្រចាំថ្ងៃរបស់ហាង (ឈ្នួលទីតាំង ទឹកភ្លើង វេចខ្ចប់ ដឹកជញ្ជូន) ដែលដកចេញផ្ទាល់ក្នុងរបាយការណ៍ចំណេញ/ខាត។'
                  : 'Recurring shop overhead (rent, utilities, packaging, transport) deducted directly on the Accrual P&L.'
              }
            />
          </div>
          <p className="mt-1.5 font-mono-num tabular-nums text-2xl max-md:text-lg max-md:leading-tight font-semibold text-stone-900 dark:text-[#F1F5F3] truncate">
            {formatKhr(totals.operating)}
          </p>
          <p className="mt-1 text-xs max-md:text-[11px] text-stone-400 dark:text-[#94A39B] font-mono-num tabular-nums truncate">
            {formatUsdRef(totals.operating, usdRate)}
          </p>
        </div>

        <div className="p-5 max-md:p-3.5 max-md:bg-white max-md:dark:bg-[#131D18] max-md:border max-md:border-stone-200 max-md:dark:border-[#24352C] max-md:rounded-xl min-w-0">
          <div className="flex flex-wrap items-center gap-x-1">
            <p className="text-xs max-md:text-[11px] font-medium text-stone-500 dark:text-[#94A39B] max-md:truncate">
              {isKm ? 'ទិញបញ្ចូលស្តុក (សម្រាប់លំហូរសាច់ប្រាក់)' : 'Inventory Purchases (Cash Flow Only)'}
            </p>
            <InfoHint
              compact
              label={
                isKm ? 'ទិញបញ្ចូលស្តុក (សម្រាប់លំហូរសាច់ប្រាក់)' : 'Inventory Purchases (Cash Flow Only)'
              }
              text={
                isKm
                  ? 'ប្រាក់ចំណាយទិញទំនិញវេចខ្ចប់ស្រាប់ និងវត្ថុធាតុដើម។ គិតក្នុងលំហូរសាច់ប្រាក់តែប៉ុណ្ណោះ ដើម្បីកុំឱ្យរាប់ត្រួតលើថ្លៃដើមទំនិញលក់ (COGS)។'
                  : 'Cash spent restocking Retail Packaged items and Raw Ingredients. Tracked in Cash Flow only so it never double-counts against COGS.'
              }
            />
          </div>
          <p className="mt-1.5 font-mono-num tabular-nums text-2xl max-md:text-lg max-md:leading-tight font-semibold text-stone-900 dark:text-[#F1F5F3] truncate">
            {formatKhr(totals.stockPurchasesTotal)}
          </p>
          <p className="mt-1 text-xs max-md:text-[11px] text-stone-400 dark:text-[#94A39B] font-mono-num tabular-nums truncate">
            {formatUsdRef(totals.stockPurchasesTotal, usdRate)}
          </p>
        </div>

        <div className="p-5 max-md:p-3.5 max-md:col-span-2 max-md:bg-white max-md:dark:bg-[#131D18] max-md:border max-md:border-stone-200 max-md:dark:border-[#24352C] max-md:rounded-xl min-w-0">
          <div className="flex flex-wrap items-center gap-x-1">
            <p className="text-xs max-md:text-[11px] font-medium text-stone-500 dark:text-[#94A39B] max-md:truncate">
              {t.expenses.householdTotal}
            </p>
            <InfoHint
              compact
              label={t.expenses.householdTotal}
              text={
                isKm
                  ? 'ចំណាយផ្ទាល់ខ្លួន និងគ្រួសារ ត្រូវបានបំបែកដាច់ពីប្រាក់ចំណេញអាជីវកម្មហាង។'
                  : 'Personal and family spending tracked separately so it never distorts shop profitability.'
              }
            />
          </div>
          <div className="max-md:flex max-md:items-baseline max-md:justify-between max-md:gap-2">
            <p className="mt-1.5 font-mono-num tabular-nums text-2xl max-md:text-lg max-md:leading-tight font-semibold text-stone-900 dark:text-[#F1F5F3] truncate">
              {formatKhr(totals.household)}
            </p>
            <p className="mt-1 text-xs max-md:text-[11px] text-stone-400 dark:text-[#94A39B] font-mono-num tabular-nums shrink-0">
              {formatUsdRef(totals.household, usdRate)}
            </p>
          </div>
        </div>
      </div>

      {/* ================================================================== */}
      {/* UNBOXED SINGLE-STRIP TOOLBAR (Matches Products & Inventory)        */}
      {/* ================================================================== */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left Side: Search, Filters toggle & conditional Reset */}
          <div className="flex items-center gap-2.5 flex-1 min-w-[260px]">
            <div className="relative flex-1 max-w-md min-w-[160px]">
              <Search className="w-4 h-4 text-stone-400 dark:text-[#6E8278] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={isKm ? 'ស្វែងរក...' : 'Search'}
                className="w-full h-11 pl-9 pr-10 text-sm bg-white/80 dark:bg-[#131D18] text-stone-900 dark:text-[#F1F5F3] placeholder:text-stone-400 dark:placeholder:text-[#6E8278] border border-slate-200/80 dark:border-emerald-950/80 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43]/30 dark:focus-visible:ring-[#10B981]/40 focus-visible:border-[#0F5C43] dark:focus-visible:border-[#10B981] transition-all duration-150"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="w-9 h-9 inline-flex items-center justify-center text-stone-400 hover:text-stone-700 dark:hover:text-[#F1F5F3] absolute right-1 top-1/2 -translate-y-1/2 rounded-md transition-colors"
                  aria-label={isKm ? 'សម្អាតការស្វែងរក' : 'Clear search'}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={toggleFilters}
              aria-expanded={filtersOpen}
              aria-controls="expenses-category-filters"
              className={`inline-flex items-center gap-1.5 h-11 px-3 text-xs sm:text-sm font-medium rounded-lg border transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0 ${
                filtersOpen || drawerFilterCount > 0
                  ? 'bg-stone-100/90 dark:bg-[#18251F] border-slate-300/90 dark:border-emerald-800/60 text-stone-900 dark:text-[#F1F5F3]'
                  : 'bg-transparent border-slate-200/80 dark:border-emerald-950/80 text-stone-600 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3] hover:bg-stone-100/70 dark:hover:bg-[#18251F]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-[#0F5C43] dark:text-[#34D399] shrink-0" />
              <span>{isKm ? 'តម្រង' : 'Filters'}</span>
              {drawerFilterCount > 0 && (
                <span className="inline-flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full text-[11px] font-mono-num font-semibold bg-[#0F5C43]/12 text-[#0F5C43] dark:bg-[#10B981]/20 dark:text-[#6EE7B7]">
                  {drawerFilterCount}
                </span>
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 text-stone-400 dark:text-[#94A39B] transition-transform duration-150 motion-reduce:transition-none ${
                  filtersOpen ? 'rotate-180' : ''
                }`}
              />
            </button>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={() => {
                  setCategoryFilter('all');
                  setPaymentFilter('all');
                  setScopeFilter('all');
                  setSearch('');
                }}
                className="inline-flex items-center justify-center h-11 px-2 text-xs font-medium text-stone-500 hover:text-stone-900 dark:text-[#94A39B] dark:hover:text-[#F1F5F3] transition-colors active:scale-[0.97] whitespace-nowrap shrink-0"
              >
                {isKm ? 'កំណត់ឡើងវិញ' : 'Reset'}
              </button>
            )}
          </div>

          {/* Right Side: Compact Segmented Scope Tabs & Primary Action */}
          <div className="flex items-center gap-2 flex-wrap max-md:w-full">
            <div className="min-w-0 max-w-full overflow-x-auto no-scrollbar max-md:flex-1">
              <div
                role="tablist"
                aria-label={t.expenses.scopeLabel}
                className="inline-flex flex-nowrap items-center gap-0.5 h-11 p-1 bg-stone-100/90 dark:bg-[#131D18] border border-slate-200/60 dark:border-emerald-950/60 rounded-xl"
              >
                {(
                  [
                    {
                      id: 'all',
                      label: t.expenses.scopeAll,
                      count: scopeCounts.all,
                      icon: null,
                      iconClass: '',
                    },
                    {
                      id: 'business',
                      label: t.expenses.scopeBusiness,
                      count: scopeCounts.business,
                      icon: Briefcase,
                      iconClass: 'text-emerald-600 dark:text-emerald-400',
                    },
                    {
                      id: 'household',
                      label: t.expenses.scopeHousehold,
                      count: scopeCounts.household,
                      icon: Home,
                      iconClass: 'text-sky-600 dark:text-sky-400',
                    },
                  ] as const
                ).map((tab) => {
                  const active = scopeFilter === tab.id;
                  const TabIcon = tab.icon;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setScopeFilter(tab.id)}
                      className={`h-9 px-3 inline-flex items-center gap-1.5 text-xs sm:text-sm rounded-lg transition-all duration-150 ease-out active:scale-[0.97] whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white dark:bg-[#1F3028] text-stone-900 dark:text-[#F1F5F3] font-semibold shadow-2xs'
                          : 'text-stone-500 dark:text-[#94A39B] font-medium hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                      }`}
                    >
                      {TabIcon && <TabIcon className={`w-3.5 h-3.5 shrink-0 ${tab.iconClass}`} />}
                      <span>{tab.label}</span>
                      <span className="font-mono-num text-[11px] opacity-65">{tab.count}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={openNew}
              className="inline-flex items-center justify-center gap-1.5 h-11 px-3 text-xs font-semibold text-white bg-[#0F5C43] hover:bg-[#0B4734] dark:bg-[#10B981] dark:text-[#042419] dark:hover:bg-[#34D399] rounded-lg shadow-2xs transition-all duration-150 ease-out active:scale-[0.97] whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t.expenses.addExpense}</span>
            </button>
          </div>
        </div>

        {/* Collapsible Category Filter Drawer (Unboxed, Hairline Top Divider) */}
        <div
          id="expenses-category-filters"
          className={`grid transition-all duration-200 ease-out motion-reduce:transition-none ${
            filtersOpen
              ? 'grid-rows-[1fr] opacity-100 pt-3 border-t border-slate-200/60 dark:border-emerald-950/50'
              : '!mt-0 grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden space-y-2.5">
            <div className="flex items-center gap-2.5 min-w-0 max-md:w-full">
              <span className="text-[11px] font-semibold text-stone-500 dark:text-[#94A39B] w-16 shrink-0">
                {t.expenses.categoryLabel}
              </span>
              <div className="flex flex-nowrap items-center gap-2 overflow-x-auto no-scrollbar min-w-0 flex-1 py-0.5 max-md:pr-2">
                <button
                  type="button"
                  onClick={() => setCategoryFilter('all')}
                  aria-pressed={categoryFilter === 'all'}
                  className={`inline-flex items-center gap-1.5 h-11 px-4 text-xs font-medium rounded-full transition-all duration-150 ease-out active:scale-[0.97] whitespace-nowrap shrink-0 border ${
                    categoryFilter === 'all'
                      ? 'bg-[#0F5C43] text-white border-[#0F5C43] dark:bg-[#10B981] dark:text-[#042419] dark:border-[#10B981]'
                      : 'bg-white/80 dark:bg-[#131D18] text-stone-600 dark:text-[#A8B8B0] border-slate-200/80 dark:border-emerald-950/80 hover:bg-stone-100/80 dark:hover:bg-[#18251F] hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                  }`}
                >
                  <span>{t.common.all}</span>
                </button>
                {ALL_CATEGORIES.map((c) => {
                  const active = categoryFilter === c;
                  return (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCategoryFilter(c)}
                      aria-pressed={active}
                      className={`inline-flex items-center gap-1.5 h-11 px-4 text-xs font-medium rounded-full transition-all duration-150 ease-out active:scale-[0.97] whitespace-nowrap shrink-0 border ${
                        active
                          ? 'bg-[#0F5C43] text-white border-[#0F5C43] dark:bg-[#10B981] dark:text-[#042419] dark:border-[#10B981]'
                          : 'bg-white/80 dark:bg-[#131D18] text-stone-600 dark:text-[#A8B8B0] border-slate-200/80 dark:border-emerald-950/80 hover:bg-stone-100/80 dark:hover:bg-[#18251F] hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                      }`}
                    >
                      <span>{t.expenseCategories[c]}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2.5 min-w-0 max-md:w-full">
              <span className="text-[11px] font-semibold text-stone-500 dark:text-[#94A39B] w-16 shrink-0">
                {t.common.payment}
              </span>
              <div
                role="tablist"
                aria-label={t.common.payment}
                className="flex flex-nowrap items-center gap-1 overflow-x-auto no-scrollbar min-w-0 flex-1 py-0.5 max-md:pr-2"
              >
                {(['all', 'cash', 'khqr', 'aba', 'acleda'] as const).map((pm) => {
                  const active = paymentFilter === pm;
                  const colorClass =
                    pm === 'all'
                      ? active
                        ? 'text-stone-900 dark:text-[#F1F5F3]'
                        : 'text-stone-500 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                      : getPaymentTextColor(pm);
                  return (
                    <button
                      key={pm}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setPaymentFilter(pm)}
                      className={`h-10 px-3 text-xs border-b-2 transition-all duration-150 ease-out active:scale-[0.97] whitespace-nowrap shrink-0 bg-transparent ${colorClass} ${
                        active
                          ? 'border-current font-semibold'
                          : 'border-transparent font-medium opacity-75 hover:opacity-100'
                      }`}
                    >
                      {pm === 'all' ? t.common.all : t.paymentMethods[pm]}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================== */}
      {/* EXPENSES TABLE                                                     */}
      {/* ================================================================== */}
      <div className="bg-white dark:bg-[#131D18] border border-stone-200 dark:border-[#24352C] rounded-xl overflow-hidden">

        {filtered.length === 0 ? (
          <p className="p-10 text-center text-sm text-stone-500 dark:text-[#94A39B]">
            {t.expenses.emptyExpenses}
          </p>
        ) : (
          <>
            {/* Mobile Minimalist Expense Card List (< 768px ONLY, eliminates horizontal clipping) */}
            <div className="md:hidden divide-y divide-stone-100 dark:divide-[#1F3028]">
              {filtered.map((exp) => {
                const isInvPurchase = isLegacyInventoryPurchaseExpense(exp);
                const isHighlighted = highlightedExpenseId === exp.id;
                const scopeTag =
                  exp.scope === 'household'
                    ? t.expenses.scopeHousehold
                    : isInvPurchase
                      ? isKm
                        ? 'ទិញស្តុក'
                        : 'Stock Purchase'
                      : t.expenses.scopeBusiness;
                return (
                  <div
                    key={exp.id}
                    className={`px-3.5 py-3 flex items-center justify-between gap-2.5 transition-colors ${
                      isHighlighted
                        ? 'bg-emerald-50/90 dark:bg-[#064E3B]/45 ring-2 ring-inset ring-[#10B981]/60'
                        : ''
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-stone-900 dark:text-[#F1F5F3] truncate">
                        {exp.title}
                      </p>
                      <div className="mt-1 flex items-center gap-1.5 min-w-0">
                        <span
                          className={`inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-semibold shrink-0 whitespace-nowrap ${
                            exp.scope === 'household'
                              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-700/40'
                              : isInvPurchase
                                ? 'bg-emerald-50 dark:bg-[#064E3B]/60 text-emerald-800 dark:text-[#6EE7B7] border border-emerald-200/70 dark:border-[#10B981]/35'
                                : 'bg-stone-100 dark:bg-[#18251F] text-stone-700 dark:text-[#D5DFDA] border border-stone-200/70 dark:border-[#24352C]'
                          }`}
                        >
                          {t.expenseCategories[exp.category]}
                        </span>
                        <span className="text-[11px] text-stone-500 dark:text-[#94A39B] truncate">
                          {scopeTag} ·{' '}
                          <span
                            className={`font-medium text-xs ${getPaymentTextColor(
                              exp.paymentMethod
                            )}`}
                          >
                            {t.paymentMethods[normalizePaymentMethod(exp.paymentMethod)]}
                          </span>{' '}
                          · <span className="font-mono-num">{exp.expenseDate}</span>
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 flex items-center gap-1.5">
                      <div className="text-right font-mono-num tabular-nums">
                        <span className="block text-sm font-semibold text-stone-900 dark:text-[#F1F5F3] whitespace-nowrap">
                          {formatKhr(exp.amountKhr)}
                        </span>
                        <span className="block text-[11px] text-stone-400 dark:text-[#94A39B] whitespace-nowrap">
                          {formatUsdRef(exp.amountKhr, usdRate)}
                        </span>
                      </div>
                      <button
                        type="button"
                        data-row-menu-trigger="true"
                        aria-haspopup="menu"
                        aria-expanded={openMenuExpenseId === exp.id}
                        aria-label={
                          isKm
                            ? `សកម្មភាពសម្រាប់ ${exp.title}`
                            : `Actions for ${exp.title}`
                        }
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleRowActionMenu(exp.id, e.currentTarget);
                        }}
                        className={`w-10 h-10 inline-flex items-center justify-center rounded-xl border transition-all duration-150 active:scale-95 shrink-0 ${
                          openMenuExpenseId === exp.id
                            ? 'bg-[#E6F2ED] border-[#0F5C43]/40 text-[#0F5C43] dark:bg-[#064E3B] dark:border-[#10B981]/50 dark:text-[#6EE7B7]'
                            : 'bg-white dark:bg-[#18251F] border-stone-200 dark:border-[#24352C] text-stone-600 dark:text-[#D5DFDA]'
                        }`}
                      >
                        <MoreVertical className="w-4 h-4 shrink-0" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Tablet & Desktop Horizontal Table (>= 768px, unchanged) */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-200 dark:border-[#24352C] text-xs text-stone-500 dark:text-[#94A39B] bg-stone-50/70 dark:bg-[#18251F]/80">
                  <th className="py-3 px-5 font-medium">{t.common.date}</th>
                  <th className="py-3 px-4 font-medium">{t.expenses.titleLabel}</th>
                  <th className="py-3 px-4 font-medium">{t.expenses.categoryLabel}</th>
                  <th className="py-3 px-4 font-medium">{t.common.payment}</th>
                  <th className="py-3 px-4 font-medium">{t.common.operator}</th>
                  <th className="py-3 px-4 font-medium text-right">{t.common.amountKhr}</th>
                  <th className="py-3 px-5 font-medium text-right">{t.common.actions}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-[#1F3028] text-sm">
                {filtered.map((exp) => {
                  const isInvPurchase = isLegacyInventoryPurchaseExpense(exp);
                  const isHighlighted = highlightedExpenseId === exp.id;
                  return (
                    <tr
                      key={exp.id}
                      className={`transition-colors ${
                        isHighlighted
                          ? 'bg-emerald-50/90 dark:bg-[#064E3B]/45 ring-2 ring-inset ring-[#10B981]/60'
                          : 'hover:bg-stone-50/60 dark:hover:bg-[#18251F]/70'
                      }`}
                    >
                      <td className="py-3.5 px-5 font-mono-num text-xs text-stone-600 dark:text-[#94A39B] whitespace-nowrap">
                        {exp.expenseDate}
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <p className="font-medium text-stone-900 dark:text-[#F1F5F3]">
                          {exp.title}
                        </p>
                        <p className="text-xs text-stone-500 dark:text-[#94A39B] truncate mt-0.5">
                          {[
                            exp.vendor,
                            exp.note,
                            isInvPurchase
                              ? isKm
                                ? 'ទិញបញ្ចូលស្តុក (លំហូរសាច់ប្រាក់តែប៉ុណ្ណោះ)'
                                : 'Inventory purchase (cash flow only)'
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 text-xs whitespace-nowrap">
                        <span className="text-stone-800 dark:text-[#F1F5F3]">
                          {t.expenseCategories[exp.category]}
                        </span>
                        <span className="text-stone-400 dark:text-[#94A39B]"> · </span>
                        <span
                          className={
                            exp.scope === 'household'
                              ? 'text-amber-700 dark:text-amber-300 font-medium'
                              : isInvPurchase
                                ? 'text-emerald-700 dark:text-[#34D399] font-medium'
                                : 'text-stone-500 dark:text-[#94A39B]'
                          }
                        >
                          {exp.scope === 'household'
                            ? t.expenses.scopeHousehold
                            : isInvPurchase
                              ? isKm
                                ? 'ទិញបញ្ចូលស្តុក'
                                : 'Stock Purchase'
                              : t.expenses.scopeBusiness}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span
                          className={`font-medium text-xs ${getPaymentTextColor(
                            exp.paymentMethod
                          )}`}
                        >
                          {t.paymentMethods[normalizePaymentMethod(exp.paymentMethod)]}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-stone-600 dark:text-[#94A39B] whitespace-nowrap">
                        {exp.recordedBy}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono-num whitespace-nowrap">
                        <span className="font-semibold text-stone-900 dark:text-[#F1F5F3] block">
                          {formatKhr(exp.amountKhr)}
                        </span>
                        <span className="text-[11px] text-stone-400 dark:text-[#94A39B]">
                          {formatUsdRef(exp.amountKhr, usdRate)}
                        </span>
                      </td>
                      <td className="w-14 py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          data-row-menu-trigger="true"
                          aria-haspopup="menu"
                          aria-expanded={openMenuExpenseId === exp.id}
                          aria-label={
                            isKm
                              ? `សកម្មភាពសម្រាប់ ${exp.title}`
                              : `Actions for ${exp.title}`
                          }
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleRowActionMenu(exp.id, e.currentTarget);
                          }}
                          className={`w-10 h-10 inline-flex items-center justify-center rounded-xl border transition-all duration-150 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43] dark:focus-visible:ring-[#10B981] ${
                            openMenuExpenseId === exp.id
                              ? 'bg-[#E6F2ED] border-[#0F5C43]/40 text-[#0F5C43] dark:bg-[#064E3B] dark:border-[#10B981]/50 dark:text-[#6EE7B7]'
                              : 'bg-white dark:bg-[#18251F] border-stone-200 dark:border-[#24352C] text-stone-600 dark:text-[#D5DFDA] hover:bg-stone-100 dark:hover:bg-[#1F3028] hover:text-stone-900 dark:hover:text-[#F1F5F3] hover:border-stone-300 dark:hover:border-[#344E41]'
                          }`}
                        >
                          <MoreVertical className="w-4 h-4 shrink-0" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            </div>
          </>
        )}
      </div>

      {/* ================================================================== */}
      {/* FOCUSED ADD / EDIT EXPENSE MODAL (Preserves Underlying Scroll)     */}
      {/* ================================================================== */}
      {formOpen && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/35 dark:bg-black/60 backdrop-blur-sm transition-opacity duration-200 animate-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setEditing(null);
                setFormOpen(false);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="expense-modal-title"
              className="w-full max-w-2xl max-h-[92vh] sm:max-h-[90vh] flex flex-col bg-white dark:bg-[#111916] border border-slate-200/80 dark:border-emerald-950/60 rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl animate-modal"
            >
            {/* Modal Header */}
            <div className="px-5 py-4 border-b border-stone-200 dark:border-[#24352C] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2
                  id="expense-modal-title"
                  className="font-display text-lg font-bold text-stone-900 dark:text-[#F1F5F3] truncate"
                >
                  {editing ? t.expenses.editExpense : t.expenses.addExpense}
                </h2>
                {editing && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-500/40 shrink-0">
                    {isKm ? 'កំពុងកែប្រែ' : 'Editing'}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                {/* Compact Scope Switch */}
                <div className="inline-flex items-center gap-1 p-1 bg-stone-100 dark:bg-[#0F1814] border border-stone-200/80 dark:border-[#24352C] rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleScopeChange('business')}
                    className={`h-9 px-3 text-xs font-semibold rounded-lg transition-all duration-200 ease-out active:scale-[0.97] whitespace-nowrap ${
                      scope === 'business'
                        ? 'bg-white dark:bg-[#10B981] text-stone-900 dark:text-[#042419] shadow-xs'
                        : 'text-stone-600 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                    }`}
                  >
                    {t.expenses.scopeBusiness}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleScopeChange('household')}
                    className={`h-9 px-3 text-xs font-semibold rounded-lg transition-all duration-200 ease-out active:scale-[0.97] whitespace-nowrap ${
                      scope === 'household'
                        ? 'bg-white dark:bg-amber-500 text-stone-900 dark:text-stone-950 shadow-xs'
                        : 'text-stone-600 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3]'
                    }`}
                  >
                    {t.expenses.scopeHousehold}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(false);
                  }}
                  aria-label={t.common.close}
                  className="w-11 h-11 inline-flex items-center justify-center rounded-lg text-stone-500 dark:text-[#94A39B] hover:text-stone-900 dark:hover:text-[#F1F5F3] hover:bg-stone-100 dark:hover:bg-[#18251F] transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0">
              <div className="overflow-y-auto flex-1">
                {/* Quick Repeat Recent Strip — only appears when adding and user has real past expenses */}
                {!editing && quickRepeatItems.length > 0 && (
                  <div className="px-5 py-3.5 bg-stone-50/75 dark:bg-[#16231C] border-b border-stone-200 dark:border-[#24352C] space-y-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <Sparkles className="w-4 h-4 text-[#0F5C43] dark:text-[#34D399] shrink-0" />
                      <span className="text-xs font-bold uppercase tracking-wider text-stone-700 dark:text-[#D5DFDA]">
                        {isKm ? 'ចំណាយញឹកញាប់ថ្មីៗ' : 'Quick Repeat Recent'}
                      </span>
                      <InfoHint
                        compact
                        label={isKm ? 'អំពីចំណាយញឹកញាប់' : 'About Quick Repeat'}
                        text={
                          isKm
                            ? 'ចុចមួយដងដើម្បីបំពេញការពិពណ៌នា ប្រភេទ និងចំនួនទឹកប្រាក់ពីចំណាយដែលអ្នកធ្លាប់កត់ត្រា។'
                            : 'Tap any past expense you recorded to pre-fill its description, category, and typical amount in one tap.'
                        }
                      />
                    </div>

                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5 -mx-1 px-1">
                      {quickRepeatItems.map((preset) => (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => applyQuickRepeat(preset)}
                          className="h-11 px-3.5 inline-flex items-center gap-2 rounded-full bg-white dark:bg-[#0F1814] border border-stone-200 dark:border-[#24352C] hover:border-[#0F5C43] dark:hover:border-[#10B981] text-xs font-semibold text-stone-800 dark:text-[#F1F5F3] transition-all duration-150 active:scale-[0.97] whitespace-nowrap shrink-0"
                        >
                          <span>{`+ ${preset.title}`}</span>
                          {preset.amountKhr > 0 && (
                            <span className="font-mono-num text-[11px] font-medium text-stone-500 dark:text-[#94A39B]">
                              {formatKhr(preset.amountKhr)}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="p-5 space-y-4">
                  {/* Category Pills Row */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-1">
                      <span className="text-xs font-semibold text-stone-700 dark:text-[#D5DFDA]">
                        {t.expenses.categoryLabel}
                      </span>
                      <InfoHint
                        compact
                        label={t.expenses.categoryLabel}
                        text={
                          isKm
                            ? 'ជ្រើសប្រភេទចំណាយប្រតិបត្តិការ (វេចខ្ចប់ ទឹកភ្លើង ឧបករណ៍ ឈ្នួលទីតាំង ដឹកជញ្ជូន)។ ការទិញបញ្ចូលវត្ថុធាតុដើម សូមកត់ត្រានៅទំព័រស្តុកទំនិញ។'
                            : 'Choose an operating expense category (packaging, utilities, equipment, rent, transport). Log ingredient restocks under Inventory.'
                        }
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {activeCategoryPills.map((pill) => {
                        const active = category === pill.id;
                        return (
                          <button
                            key={pill.id}
                            type="button"
                            onClick={() => setCategory(pill.id)}
                            className={`h-11 px-3.5 rounded-full text-xs font-semibold border transition-all duration-150 active:scale-[0.97] whitespace-nowrap ${
                              active
                                ? 'bg-[#0F5C43] text-white border-[#0F5C43] dark:bg-[#10B981] dark:text-[#042419] dark:border-[#10B981]'
                                : 'bg-stone-50 dark:bg-[#0F1814] text-stone-700 dark:text-[#D5DFDA] border-stone-200 dark:border-[#24352C] hover:border-stone-300 dark:hover:border-[#344B3F]'
                            }`}
                          >
                            {isKm ? pill.labelKm : pill.labelEn}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Clean 2-Column Input Grid (h-11 touch-friendly inputs) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {/* Description / Title */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {t.expenses.titleLabel}
                      </label>
                      <input
                        ref={titleInputRef}
                        type="text"
                        required
                        maxLength={120}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder={
                          isKm ? 'ឧ. ទឹកកក កែវ និងទុយោ...' : 'e.g. Ice Delivery, Cups & Straws...'
                        }
                        className="w-full h-11 px-3.5 text-sm bg-white dark:bg-[#0F1814] text-stone-900 dark:text-[#F1F5F3] placeholder:text-stone-400 dark:placeholder:text-[#94A39B]/70 border border-stone-200 dark:border-[#24352C] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43] dark:focus-visible:ring-[#10B981]"
                      />
                    </div>

                    {/* Amount with KHR / USD Currency Toggle */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {isKm ? 'ចំនួនទឹកប្រាក់' : 'Amount'}
                      </label>
                      <CurrencyInput
                        valueKhr={amountKhr}
                        onChangeKhr={setAmountKhr}
                        exchangeRate={usdRate}
                        currency={currency}
                        onCurrencyChange={setCurrency}
                        placeholderKhr="0"
                        placeholderUsd="0.00"
                      />
                    </div>

                    {/* Payment Method */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {t.common.payment}
                      </label>
                      <div
                        className="grid grid-cols-4 gap-1.5"
                        role="radiogroup"
                        aria-label={t.common.payment}
                      >
                        {(['cash', 'khqr', 'aba', 'acleda'] as PaymentMethod[]).map((pm) => {
                          const active = paymentMethod === pm;
                          return (
                            <button
                              key={pm}
                              type="button"
                              role="radio"
                              aria-checked={active}
                              onClick={() => setPaymentMethod(pm)}
                              className={`h-11 px-2 text-xs rounded-lg border transition-all duration-150 active:scale-[0.97] whitespace-nowrap truncate ${getPaymentTextColor(
                                pm
                              )} ${
                                active
                                  ? 'font-semibold bg-stone-50/90 dark:bg-[#18251F] border-current ring-1 ring-inset ring-current/25'
                                  : 'font-medium bg-white dark:bg-[#0F1814] border-stone-200 dark:border-[#24352C] opacity-80 hover:opacity-100 hover:bg-stone-50 dark:hover:bg-[#18251F]'
                              }`}
                            >
                              {t.paymentMethods[pm]}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Date */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {t.common.date}
                      </label>
                      <input
                        type="date"
                        value={expenseDate}
                        onChange={(e) => setExpenseDate(e.target.value)}
                        className="w-full h-11 px-3.5 text-sm font-mono-num bg-white dark:bg-[#0F1814] text-stone-900 dark:text-[#F1F5F3] border border-stone-200 dark:border-[#24352C] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43] dark:focus-visible:ring-[#10B981]"
                      />
                    </div>

                    {/* Vendor */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {t.expenses.vendorLabel}
                      </label>
                      <input
                        type="text"
                        maxLength={100}
                        value={vendor}
                        onChange={(e) => setVendor(e.target.value)}
                        placeholder={isKm ? 'អ្នកផ្គត់ផ្គង់ / ហាង (ជម្រើស)' : 'Vendor / shop (optional)'}
                        className="w-full h-11 px-3.5 text-sm bg-white dark:bg-[#0F1814] text-stone-900 dark:text-[#F1F5F3] placeholder:text-stone-400 dark:placeholder:text-[#94A39B]/70 border border-stone-200 dark:border-[#24352C] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43] dark:focus-visible:ring-[#10B981]"
                      />
                    </div>

                    {/* Note */}
                    <div>
                      <label className="block text-xs font-semibold text-stone-700 dark:text-[#D5DFDA] mb-1.5">
                        {t.common.note}
                      </label>
                      <input
                        type="text"
                        maxLength={200}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder={isKm ? 'កំណត់ចំណាំខ្លីៗ (ជម្រើស)' : 'Quick note (optional)'}
                        className="w-full h-11 px-3.5 text-sm bg-white dark:bg-[#0F1814] text-stone-900 dark:text-[#F1F5F3] placeholder:text-stone-400 dark:placeholder:text-[#94A39B]/70 border border-stone-200 dark:border-[#24352C] rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C43] dark:focus-visible:ring-[#10B981]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Sticky Modal Footer */}
              <div className="px-5 py-3.5 border-t border-stone-200 dark:border-[#24352C] bg-white dark:bg-[#131D18] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditing(null);
                    setFormOpen(false);
                  }}
                  className="h-12 px-4 text-sm font-medium text-stone-700 dark:text-[#D5DFDA] hover:bg-stone-100 dark:hover:bg-[#1F3028] rounded-lg transition-colors whitespace-nowrap"
                >
                  {t.common.cancel}
                </button>
                {!editing && (
                  <button
                    type="button"
                    disabled={saving || !title.trim()}
                    onClick={() => void submitExpense('add_another')}
                    className="h-11 px-3 inline-flex items-center justify-center text-xs font-semibold text-[#0F5C43] dark:text-[#6EE7B7] bg-emerald-50/80 dark:bg-[#064E3B] border border-emerald-200 dark:border-[#10B981]/50 hover:bg-emerald-100/70 dark:hover:bg-[#065F46] disabled:opacity-45 rounded-lg transition-all duration-150 active:scale-[0.97] whitespace-nowrap"
                  >
                    {isKm ? '+ រក្សាទុក និងបន្ថែមទៀត' : '+ Save & Add Another'}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || !title.trim()}
                  className="h-12 px-5 text-sm font-semibold text-white bg-[#0F5C43] hover:bg-[#0B4734] dark:bg-[#10B981] dark:text-[#042419] dark:hover:bg-[#34D399] rounded-lg transition-all duration-150 active:scale-[0.97] disabled:opacity-50 whitespace-nowrap"
                >
                  {editing ? t.common.save : isKm ? '+ រក្សាទុកចំណាយ' : '+ Save Expense'}
                </button>
              </div>
            </form>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* Floating Row Action Menu Popover (Viewport-Aware, Never Clipped) */}
      {activeMenuExpense && menuCoords && (
        <div
          ref={actionMenuRef}
          key={activeMenuExpense.id}
          role="menu"
          aria-label={
            isKm
              ? `សកម្មភាពសម្រាប់ ${activeMenuExpense.title}`
              : `Actions for ${activeMenuExpense.title}`
          }
          style={{
            top: menuCoords.top,
            bottom: menuCoords.bottom,
            right: menuCoords.right,
          }}
          className={`fixed z-50 min-w-[168px] p-1.5 rounded-xl bg-white/95 dark:bg-[#131D18]/95 backdrop-blur-md border border-stone-200/90 dark:border-[#24352C] shadow-xl animate-popover ${
            menuCoords.placement === 'up' ? 'origin-bottom-right' : 'origin-top-right'
          }`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = activeMenuExpense;
              closeRowActionMenu();
              openEdit(target);
            }}
            className="w-full h-11 px-3.5 inline-flex items-center gap-2.5 rounded-lg text-sm font-medium text-stone-700 dark:text-[#E2ECE7] hover:bg-stone-100 dark:hover:bg-[#1F3028] hover:text-stone-950 dark:hover:text-white transition-colors"
          >
            <Edit2 className="w-4 h-4 text-stone-500 dark:text-[#94A39B] shrink-0" />
            <span>{t.common.edit}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = activeMenuExpense;
              closeRowActionMenu();
              openDuplicate(target);
            }}
            className="w-full h-11 px-3.5 inline-flex items-center gap-2.5 rounded-lg text-sm font-medium text-stone-700 dark:text-[#E2ECE7] hover:bg-stone-100 dark:hover:bg-[#1F3028] hover:text-stone-950 dark:hover:text-white transition-colors"
          >
            <Copy className="w-4 h-4 text-stone-500 dark:text-[#94A39B] shrink-0" />
            <span>{isKm ? 'ចម្លងបន្ថែម' : 'Duplicate'}</span>
          </button>

          <div
            role="separator"
            className="my-1 border-t border-stone-100 dark:border-[#1F3028]"
          />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const target = activeMenuExpense;
              closeRowActionMenu();
              void handleDeleteWithUndo(target);
            }}
            className="w-full h-11 px-3.5 inline-flex items-center gap-2.5 rounded-lg text-sm font-medium text-red-700 dark:text-[#F87171] hover:bg-red-50 dark:hover:bg-red-950/50 transition-colors"
          >
            <Trash2 className="w-4 h-4 shrink-0" />
            <span>{t.common.delete}</span>
          </button>
        </div>
      )}

      {/* Bottom-Right Floating Action Button + Scroll-to-Top Pill */}
      <FloatingActionBar
        label={t.expenses.addExpense}
        topLabel={isKm ? 'ឡើងលើ' : 'Top'}
        onAction={openNew}
        hidden={formOpen}
      />
    </div>
  );
};
