import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  Droplets,
  ExternalLink,
  Eye,
  EyeOff,
  Fingerprint,
  GitMerge,
  Link2,
  Loader2,
  Lock,
  LogOut,
  Moon,
  Pencil,
  Plus,
  QrCode,
  RotateCcw,
  Sun,
  Trash2,
  Upload,
  X,
  Zap,
} from 'lucide-react';
import {
  detectDuplicateItems,
  useStore,
  type MergeDuplicatesResult,
} from '../context/StoreContext';
import { useHints } from '../context/HintsContext';
import { useTheme } from '../hooks/useTheme';
import type { AppFontSize, BiometricSecurityConfig, CategoryColorKey, CategoryScope } from '../types';
import {
  getCategoryDisplayName,
  getCategoryDotClass,
  pickNextCategoryColor,
  resolveCategoryColor,
  resolveIngredientCategoryId,
  resolveProductCategoryId,
  UNCATEGORIZED_ID,
} from '../utils/categories';
import {
  DEFAULT_SECURITY_CONFIG,
  enrollBiometricCredential,
  hashPin,
  isBiometricSupported,
} from '../lib/biometric';
import { FIREBASE_PROJECT_ID } from '../lib/firebase';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { GoogleSignInButton } from '../components/GoogleSignInButton';
import { CategoryColorPickerDropdown } from '../components/CategoryColorPickerDropdown';
import { ModalPortal } from '../components/ModalPortal';
import {
  addCashPreset,
  DEFAULT_CASH_PRESETS,
  MAX_CASH_PRESETS,
  removeCashPreset,
  updateCashPreset,
} from '../utils/cashTender';
import {
  clearSavedShopQrImage,
  getSavedShopQrImage,
  processShopQrUpload,
  saveShopQrImage,
} from '../services/paymentApi';

interface SettingsViewProps {
  security: BiometricSecurityConfig;
  onUpdateSecurity: (next: BiometricSecurityConfig) => void;
  onLockNow: () => void;
}

const INPUT_CLASS =
  'w-full h-11 px-3.5 rounded-xl text-sm bg-slate-50/70 dark:bg-[#0b130f]/80 border border-slate-200/80 dark:border-emerald-950/70 text-slate-900 dark:text-[#F1F5F3] placeholder:text-slate-400 dark:placeholder:text-emerald-500/35 focus:outline-none focus:ring-2 focus:ring-[#0D5C3E]/25 dark:focus:ring-emerald-400/25 focus:border-[#0D5C3E] dark:focus:border-emerald-500 transition-colors';

const OUTLINE_BTN_CLASS =
  'h-11 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-medium border border-slate-200/80 dark:border-emerald-950/70 bg-white dark:bg-[#15221c] text-slate-700 dark:text-[#D5DFDA] hover:bg-slate-50 dark:hover:bg-[#1b2b24] hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0';

const PRIMARY_BTN_CLASS =
  'h-11 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#0D5C3E] hover:bg-[#0A4A32] dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-[#042419] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className="min-h-[44px] min-w-[44px] inline-flex items-center justify-end shrink-0 focus-visible:outline-none group disabled:opacity-50"
  >
    <span
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-[#0D5C3E] dark:group-focus-visible:ring-emerald-400 group-focus-visible:ring-offset-2 dark:group-focus-visible:ring-offset-[#111c18] ${
        checked ? 'bg-[#0D5C3E] dark:bg-emerald-500' : 'bg-slate-200 dark:bg-emerald-950/90'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-xs transition-transform duration-150 ${
          checked ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </span>
  </button>
);

interface SectionGroupProps {
  title: string;
  rightSlot?: React.ReactNode;
  children: React.ReactNode;
}

const SectionGroup: React.FC<SectionGroupProps> = ({ title, rightSlot, children }) => (
  <section className="space-y-2.5">
    <div className="flex items-center justify-between gap-3 px-1">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-emerald-400/70">
        {title}
      </h2>
      {rightSlot}
    </div>
    <div className="rounded-2xl border border-slate-200/70 dark:border-emerald-950/60 bg-white/80 dark:bg-[#111c18]/80 divide-y divide-slate-200/60 dark:divide-emerald-950/50">
      {children}
    </div>
  </section>
);

export const SettingsView: React.FC<SettingsViewProps> = ({
  security,
  onUpdateSecurity,
  onLockNow,
}) => {
  const {
    settings,
    categories,
    products,
    ingredients,
    user,
    cloudSynced,
    syncing,
    rememberMe,
    setRememberMe,
    cashPresets,
    setCashPresets,
    fontSize,
    setFontSize,
    t,
    setLanguage,
    setActiveOperator,
    updateSettings,
    addCategory,
    updateCategory,
    deleteCategory,
    startQuickCloudSync,
    signInWithGoogle,
    signOutGoogle,
    joinWorkspaceByCode,
    exportJsonBackup,
    importJsonBackup,
    resetDemoData,
    mergeDuplicateItems,
  } = useStore();

  const { hideHintsOutsideSettings, setHideHintsOutsideSettings } = useHints();
  const { theme, setTheme } = useTheme();

  const isKm = settings.language === 'km';
  const showHelperHints = !hideHintsOutsideSettings;

  const familyMembers =
    Array.isArray(settings.familyMembers) && settings.familyMembers.length > 0
      ? settings.familyMembers
      : [settings.activeOperator || 'Family'];

  // Unified subtle "Saved" inline badge (180ms fade)
  const [savedVisible, setSavedVisible] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  const flashSavedBadge = useCallback(() => {
    setSavedVisible(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setSavedVisible(false);
      savedTimerRef.current = null;
    }, 2000);
  }, []);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  // Shop Profile form state
  const [shopName, setShopName] = useState(settings.name);
  const [shopLocation, setShopLocation] = useState(settings.location);

  // Currency & POS form state
  const [usdRate, setUsdRate] = useState(String(settings.usdRate));
  const [posExchangeRate, setPosExchangeRate] = useState(
    String(settings.posExchangeRate ?? 4000)
  );
  const [lowStockDefault, setLowStockDefault] = useState(String(settings.lowStockDefault));
  const [allowNegativeStock, setAllowNegativeStock] = useState(Boolean(settings.allowNegativeStock));
  const [enableOpenFoodFactsLookup, setEnableOpenFoodFactsLookup] = useState(
    settings.enableOpenFoodFactsLookup !== false
  );
  const [rateFormError, setRateFormError] = useState<string | null>(null);
  const [pendingRateConfirm, setPendingRateConfirm] = useState<{
    posExchangeRate: number;
    usdRate: number;
    lowStockDefault: number;
    posChanged: boolean;
    usdChanged: boolean;
  } | null>(null);
  const [savingRates, setSavingRates] = useState(false);

  // Quick-Cash Presets state
  const [newPresetInput, setNewPresetInput] = useState('');
  const [editingPreset, setEditingPreset] = useState<number | null>(null);
  const [editPresetInput, setEditPresetInput] = useState('');
  const [presetError, setPresetError] = useState('');

  // Family members state
  const [newMember, setNewMember] = useState('');

  // Category manager state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryScope, setNewCategoryScope] = useState<CategoryScope>('product');
  const [newCategoryColor, setNewCategoryColor] = useState<CategoryColorKey>(() =>
    pickNextCategoryColor(categories)
  );
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [editCatName, setEditCatName] = useState('');
  const [editCatScope, setEditCatScope] = useState<CategoryScope>('product');
  const [editCatColor, setEditCatColor] = useState<CategoryColorKey>('emerald');
  const [deletingCatId, setDeletingCatId] = useState<string | null>(null);
  const [reassignTargetId, setReassignTargetId] = useState<string>(UNCATEGORIZED_ID);
  const [catBusy, setCatBusy] = useState(false);
  const [catFeedback, setCatFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Cloud workspace pairing
  const [showWorkspaceCode, setShowWorkspaceCode] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [joinCode, setJoinCode] = useState(() => {
    if (typeof window === 'undefined') return '';
    const param = new URLSearchParams(window.location.search).get('join');
    return param ? param.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16) : '';
  });
  const [hasUrlInvite] = useState(() => {
    if (typeof window === 'undefined') return false;
    return Boolean(new URLSearchParams(window.location.search).get('join'));
  });
  const [joining, setJoining] = useState(false);
  const [startingQuickSync, setStartingQuickSync] = useState(false);
  const [joinStatus, setJoinStatus] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [authError, setAuthError] = useState('');
  const [setupHintMode, setSetupHintMode] = useState<'none' | 'domain' | 'anon'>('none');

  // Biometric & PIN
  const [bioAvailable, setBioAvailable] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [showPin, setShowPin] = useState(false);
  const [bioMessage, setBioMessage] = useState('');

  // Backup / Reset & Duplicate Maintenance
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [backupNotice, setBackupNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [mergingDuplicates, setMergingDuplicates] = useState(false);
  const [mergeFeedback, setMergeFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);

  useEffect(() => {
    setShopName(settings.name);
    setShopLocation(settings.location);
    setUsdRate(String(settings.usdRate));
    setPosExchangeRate(String(settings.posExchangeRate ?? 4000));
    setLowStockDefault(String(settings.lowStockDefault));
    setAllowNegativeStock(Boolean(settings.allowNegativeStock));
    setEnableOpenFoodFactsLookup(settings.enableOpenFoodFactsLookup !== false);
  }, [
    settings.name,
    settings.location,
    settings.usdRate,
    settings.posExchangeRate,
    settings.lowStockDefault,
    settings.allowNegativeStock,
    settings.enableOpenFoodFactsLookup,
  ]);

  useEffect(() => {
    isBiometricSupported().then(setBioAvailable);
  }, []);

  const shopProfileDirty =
    shopName.trim() !== (settings.name || '').trim() ||
    shopLocation.trim() !== (settings.location || '').trim();

  const currencyRatesDirty =
    String(settings.posExchangeRate ?? 4000) !== posExchangeRate.trim() ||
    String(settings.usdRate) !== usdRate.trim() ||
    String(settings.lowStockDefault) !== lowStockDefault.trim();

  const formatRateNumber = (val: number) =>
    val.toLocaleString('en-US', { maximumFractionDigits: 4 });

  useEffect(() => {
    if (!pendingRateConfirm) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !savingRates) {
        setPendingRateConfirm(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pendingRateConfirm, savingRates]);

  const handleSaveShopProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettings({
      name: shopName.trim() || 'JuiceFlow',
      location: shopLocation.trim(),
    });
    flashSavedBadge();
  };

  const handleSaveCurrencyRates = async (e: React.FormEvent) => {
    e.preventDefault();
    setRateFormError(null);

    const trimmedPos = posExchangeRate.trim();
    const trimmedUsd = usdRate.trim();
    const trimmedLow = lowStockDefault.trim();

    const parsedPos = Number(trimmedPos);
    const parsedUsd = Number(trimmedUsd);
    const parsedLow = Number(trimmedLow);

    if (!trimmedPos || !Number.isFinite(parsedPos) || parsedPos < 1 || parsedPos > 100000) {
      setRateFormError(
        isKm
          ? 'សូមបញ្ចូលអត្រាប្តូរប្រាក់ POS ចន្លោះពី 1 ដល់ 100,000 ៛។'
          : 'Please enter a valid POS exchange rate between 1 and 100,000 ៛.'
      );
      return;
    }
    if (!trimmedUsd || !Number.isFinite(parsedUsd) || parsedUsd < 1 || parsedUsd > 100000) {
      setRateFormError(
        isKm
          ? 'សូមបញ្ចូលអត្រាប្តូរប្រាក់យោងចន្លោះពី 1 ដល់ 100,000 ៛។'
          : 'Please enter a valid Reference exchange rate between 1 and 100,000 ៛.'
      );
      return;
    }
    if (trimmedLow === '' || !Number.isFinite(parsedLow) || parsedLow < 0) {
      setRateFormError(
        isKm
          ? 'សូមបញ្ចូលកម្រិតជូនដំណឹងស្តុកជិតអស់ឱ្យបានត្រឹមត្រូវ។'
          : 'Please enter a valid default low-stock alert threshold.'
      );
      return;
    }

    const posChanged = parsedPos !== (settings.posExchangeRate ?? 4000);
    const usdChanged = parsedUsd !== settings.usdRate;

    if (posChanged || usdChanged) {
      setPendingRateConfirm({
        posExchangeRate: parsedPos,
        usdRate: parsedUsd,
        lowStockDefault: parsedLow,
        posChanged,
        usdChanged,
      });
      return;
    }

    setSavingRates(true);
    try {
      await updateSettings({
        usdRate: parsedUsd,
        posExchangeRate: parsedPos,
        lowStockDefault: parsedLow,
      });
      flashSavedBadge();
    } finally {
      setSavingRates(false);
    }
  };

  const handleConfirmSaveRates = async () => {
    if (!pendingRateConfirm || savingRates) return;
    setSavingRates(true);
    try {
      await updateSettings({
        usdRate: pendingRateConfirm.usdRate,
        posExchangeRate: pendingRateConfirm.posExchangeRate,
        lowStockDefault: pendingRateConfirm.lowStockDefault,
      });
      setPendingRateConfirm(null);
      flashSavedBadge();
    } finally {
      setSavingRates(false);
    }
  };

  const handleToggleAllowNegativeStock = async (next: boolean) => {
    setAllowNegativeStock(next);
    await updateSettings({ allowNegativeStock: next });
    flashSavedBadge();
  };

  const handleToggleOpenFoodFacts = async (next: boolean) => {
    setEnableOpenFoodFactsLookup(next);
    await updateSettings({ enableOpenFoodFactsLookup: next });
    flashSavedBadge();
  };

  // Optional static Shop Counter KHQR image stored locally under `juiceflow_shop_qr`
  const [shopQrImage, setShopQrImage] = useState<string | null>(() => getSavedShopQrImage());
  const [shopQrBusy, setShopQrBusy] = useState(false);
  const [shopQrError, setShopQrError] = useState('');
  const shopQrInputRef = useRef<HTMLInputElement | null>(null);

  const handleShopQrFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setShopQrError('');
    setShopQrBusy(true);
    try {
      const processed = await processShopQrUpload(file);
      const saved = saveShopQrImage(processed);
      if (!saved) {
        setShopQrError(
          isKm
            ? 'មិនអាចរក្សាទុករូបភាពបានទេ។ សូមសាកល្បងរូបភាពតូចជាងនេះ។'
            : 'Could not save image to browser storage. Try a smaller image.'
        );
        return;
      }
      setShopQrImage(processed);
      flashSavedBadge();
    } catch (err) {
      setShopQrError(
        err instanceof Error
          ? err.message
          : isKm
            ? 'មិនអាចដំណើរការរូបភាពបានទេ។'
            : 'Unable to process image.'
      );
    } finally {
      setShopQrBusy(false);
    }
  };

  const handleRemoveShopQr = () => {
    clearSavedShopQrImage();
    setShopQrImage(null);
    setShopQrError('');
    flashSavedBadge();
  };

  // Quick-Cash Presets handlers
  const isDefaultCashPresets = useMemo(() => {
    if (cashPresets.length !== DEFAULT_CASH_PRESETS.length) return false;
    return cashPresets.every((amt, i) => amt === DEFAULT_CASH_PRESETS[i]);
  }, [cashPresets]);

  const handleAddPreset = () => {
    const res = addCashPreset(cashPresets, newPresetInput);
    if (!res.ok) {
      setPresetError(
        isKm
          ? 'សូមបញ្ចូលចំនួនទឹកប្រាក់ KHR ត្រឹមត្រូវ និងមិនស្ទួន។'
          : res.error || 'Invalid preset amount.'
      );
      return;
    }
    setCashPresets(res.presets);
    setNewPresetInput('');
    setPresetError('');
    flashSavedBadge();
  };

  const handleStartEditPreset = (amount: number) => {
    setEditingPreset(amount);
    setEditPresetInput(String(amount));
    setPresetError('');
  };

  const handleSaveEditPreset = (oldAmount: number) => {
    const res = updateCashPreset(cashPresets, oldAmount, editPresetInput);
    if (!res.ok) {
      setPresetError(
        isKm
          ? 'ចំនួនទឹកប្រាក់ KHR មិនត្រឹមត្រូវ ឬមានរួចហើយ។'
          : res.error || 'Invalid preset amount.'
      );
      return;
    }
    setCashPresets(res.presets);
    setEditingPreset(null);
    setEditPresetInput('');
    setPresetError('');
    flashSavedBadge();
  };

  const handleRemovePreset = (amount: number) => {
    setCashPresets(removeCashPreset(cashPresets, amount));
    if (editingPreset === amount) {
      setEditingPreset(null);
      setEditPresetInput('');
    }
    setPresetError('');
    flashSavedBadge();
  };

  const handleResetDefaultPresets = () => {
    setCashPresets([...DEFAULT_CASH_PRESETS]);
    setEditingPreset(null);
    setEditPresetInput('');
    setPresetError('');
    flashSavedBadge();
  };

  // Family member handlers
  const handleAddFamilyMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newMember.trim();
    if (!trimmed || familyMembers.includes(trimmed)) return;
    const next = [...familyMembers, trimmed].slice(0, 10);
    await updateSettings({ familyMembers: next });
    setNewMember('');
    flashSavedBadge();
  };

  const handleRemoveFamilyMember = async (name: string) => {
    if (familyMembers.length <= 1) return;
    const next = familyMembers.filter((m) => m !== name);
    await updateSettings({
      familyMembers: next,
      activeOperator: settings.activeOperator === name ? next[0] : settings.activeOperator,
    });
    flashSavedBadge();
  };

  // Category manager handlers
  const categoryUsageMap = useMemo(() => {
    const map = new Map<string, { products: number; ingredients: number }>();
    for (const cat of categories) {
      map.set(cat.id, { products: 0, ingredients: 0 });
    }
    for (const p of products) {
      const cid = resolveProductCategoryId(p, categories);
      const entry = map.get(cid) || { products: 0, ingredients: 0 };
      entry.products += 1;
      map.set(cid, entry);
    }
    for (const ing of ingredients) {
      const cid = resolveIngredientCategoryId(ing, categories);
      const entry = map.get(cid) || { products: 0, ingredients: 0 };
      entry.ingredients += 1;
      map.set(cid, entry);
    }
    return map;
  }, [categories, products, ingredients]);

  const showCategoryFeedback = (type: 'ok' | 'err', text: string) => {
    setCatFeedback({ type, text });
    window.setTimeout(() => {
      setCatFeedback((prev) => (prev?.text === text ? null : prev));
    }, 3000);
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCategoryName.trim() || catBusy) return;
    setCatBusy(true);
    try {
      const res = await addCategory({
        name: newCategoryName.trim(),
        scope: newCategoryScope,
        color: newCategoryColor,
      });
      if (!res.ok) {
        showCategoryFeedback(
          'err',
          res.error || (isKm ? 'មិនអាចបន្ថែមប្រភេទបានទេ។' : 'Could not add category.')
        );
        return;
      }
      setNewCategoryName('');
      if (res.category) {
        setNewCategoryColor(pickNextCategoryColor([...categories, res.category]));
      }
      flashSavedBadge();
    } finally {
      setCatBusy(false);
    }
  };

  const handleSaveEditCategory = async (catId: string) => {
    if (!editCatName.trim() || catBusy) return;
    setCatBusy(true);
    try {
      const res = await updateCategory(catId, {
        name: editCatName.trim(),
        scope: editCatScope,
        color: editCatColor,
      });
      if (!res.ok) {
        showCategoryFeedback(
          'err',
          res.error || (isKm ? 'មិនអាចកែប្រែប្រភេទបានទេ។' : 'Could not update category.')
        );
        return;
      }
      setEditingCatId(null);
      flashSavedBadge();
    } finally {
      setCatBusy(false);
    }
  };

  const handleConfirmDeleteCategory = async (catId: string) => {
    if (catBusy) return;
    setCatBusy(true);
    try {
      const targetId = reassignTargetId === catId ? UNCATEGORIZED_ID : reassignTargetId;
      const res = await deleteCategory(catId, targetId);
      if (!res.ok) {
        showCategoryFeedback(
          'err',
          res.error || (isKm ? 'មិនអាចលុបប្រភេទបានទេ។' : 'Could not delete category.')
        );
        return;
      }
      setDeletingCatId(null);
      setReassignTargetId(UNCATEGORIZED_ID);
      flashSavedBadge();
    } finally {
      setCatBusy(false);
    }
  };

  const formatScopeLabel = (scope: CategoryScope) => {
    if (scope === 'product') return isKm ? 'ផលិតផល និង POS' : 'Products & POS';
    if (scope === 'inventory') return isKm ? 'ស្តុកទំនិញ' : 'Inventory';
    return isKm ? 'ទាំងពីរ' : 'Both';
  };

  // Cloud sync handlers
  const handleStartQuickSync = async () => {
    if (startingQuickSync) return;
    setAuthError('');
    setJoinStatus(null);
    setSetupHintMode('none');
    setStartingQuickSync(true);
    try {
      const res = await startQuickCloudSync();
      if (!res.ok) {
        setAuthError(res.error || 'Unable to start quick cloud sync.');
        if (res.errorCode === 'auth/operation-not-allowed') {
          setSetupHintMode('anon');
        }
      } else {
        flashSavedBadge();
      }
    } finally {
      setStartingQuickSync(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError('');
    setJoinStatus(null);
    setSetupHintMode('none');
    const res = await signInWithGoogle();
    if (!res.ok) {
      setAuthError(res.error || 'Google sign-in failed.');
      if (res.errorCode === 'auth/unauthorized-domain') {
        setSetupHintMode('domain');
      }
    } else {
      flashSavedBadge();
    }
  };

  const handleJoinWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!joinCode.trim() || joining) return;
    setJoinStatus(null);
    setAuthError('');
    setSetupHintMode('none');
    setJoining(true);
    try {
      const res = await joinWorkspaceByCode(joinCode);
      if (res.ok) {
        if (!res.redirected) {
          setJoinStatus({ type: 'ok', text: t.settings.joinSuccess });
          setJoinCode('');
          flashSavedBadge();
        }
      } else {
        setJoinStatus({ type: 'err', text: res.error || t.settings.joinError });
        if (res.errorCode === 'auth/unauthorized-domain') {
          setSetupHintMode('domain');
        } else if (res.errorCode === 'auth/operation-not-allowed') {
          setSetupHintMode('anon');
        }
      }
    } finally {
      setJoining(false);
    }
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(settings.inviteCode);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyInviteLink = async () => {
    try {
      const url = `${window.location.origin}${window.location.pathname}?join=${encodeURIComponent(
        settings.inviteCode
      )}`;
      await navigator.clipboard.writeText(url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleCopyCurrentDomain = async () => {
    try {
      await navigator.clipboard.writeText(window.location.hostname);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  // Biometric & PIN handlers
  const handleEnrollBiometric = async () => {
    setBioMessage('');
    const result = await enrollBiometricCredential(settings.activeOperator || 'JuiceFlow Family');
    if (result.ok && result.credentialId) {
      onUpdateSecurity({
        ...security,
        enabled: true,
        biometricEnrolled: true,
        credentialId: result.credentialId,
      });
      flashSavedBadge();
    } else {
      setBioMessage(result.error || t.settings.biometricUnavailable);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pinInput.replace(/\D/g, '');
    if (cleaned.length < 4 || cleaned.length > 6) return;
    const { hash, salt } = await hashPin(cleaned);
    onUpdateSecurity({
      ...security,
      enabled: true,
      pinHash: hash,
      pinSalt: salt,
    });
    setPinInput('');
    setShowPin(false);
    setBioMessage('');
    flashSavedBadge();
  };

  const handleDisableLock = () => {
    onUpdateSecurity({ ...DEFAULT_SECURITY_CONFIG });
    setBioMessage('');
    flashSavedBadge();
  };

  // Backup / Duplicates / Reset handlers
  const duplicateAudit = useMemo(
    () => detectDuplicateItems(products, ingredients),
    [products, ingredients]
  );

  const handleMergeDuplicates = async () => {
    if (mergingDuplicates) return;
    setMergingDuplicates(true);
    setMergeFeedback(null);
    try {
      const res: MergeDuplicatesResult = await mergeDuplicateItems();
      if (!res.ok) {
        setMergeFeedback({
          type: 'err',
          text:
            res.error ||
            (isKm ? 'មិនអាចបញ្ចូលទិន្នន័យស្ទួនបានទេ។' : 'Could not merge duplicate items.'),
        });
        return;
      }
      const totalRemoved = res.removedProducts + res.removedIngredients;
      if (totalRemoved === 0) {
        setMergeFeedback({
          type: 'ok',
          text: isKm ? 'មិនមានទិន្នន័យស្ទួនទេ។' : 'No duplicates found.',
        });
      } else {
        setMergeFeedback({
          type: 'ok',
          text: isKm
            ? `បានបញ្ចូលទិន្នន័យស្ទួន ${totalRemoved} ដោយសុវត្ថិភាព។`
            : `Merged ${totalRemoved} duplicate ${totalRemoved === 1 ? 'record' : 'records'}.`,
        });
        flashSavedBadge();
      }
    } finally {
      setMergingDuplicates(false);
    }
  };

  const handleDownloadBackup = () => {
    const json = exportJsonBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `juiceflow-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = importJsonBackup(String(reader.result || ''));
      if (res.ok) {
        setBackupNotice({ type: 'ok', text: t.settings.savedSuccess });
        flashSavedBadge();
      } else {
        setBackupNotice({ type: 'err', text: res.error || 'Import failed' });
      }
      window.setTimeout(() => setBackupNotice(null), 3500);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const cloudStatusLabel = syncing
    ? t.common.syncing
    : cloudSynced
      ? t.common.onlineSynced
      : t.common.localMode;

  const maskedWorkspaceCode = settings.inviteCode
    ? '•'.repeat(Math.max(6, settings.inviteCode.length))
    : '••••••••';

  return (
    <div className="max-w-3xl mx-auto space-y-8 pb-28">
      {/* Clean Page Header with subtle 180ms Saved Badge */}
      <header className="flex items-start justify-between gap-4 pt-1">
        <div className="min-w-0">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-[#F1F5F3]">
            {t.settings.title}
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-emerald-400/70 leading-relaxed">
            {t.settings.subtitle}
          </p>
        </div>

        <div
          role="status"
          aria-live="polite"
          className={`shrink-0 inline-flex items-center gap-1.5 px-3 h-8 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 transition-all duration-200 ${
            savedVisible
              ? 'opacity-100 translate-y-0'
              : 'opacity-0 -translate-y-0.5 pointer-events-none'
          }`}
        >
          <Check className="w-3.5 h-3.5" />
          <span>{t.settings.savedBadge}</span>
        </div>
      </header>

      {/* 1. Shop & Receipt Profile */}
      <SectionGroup title={t.settings.sectionShopProfile}>
        <form onSubmit={handleSaveShopProfile} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-shop-name"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80 mb-1.5"
              >
                {t.settings.shopName}
              </label>
              <input
                id="settings-shop-name"
                type="text"
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                placeholder="JuiceFlow"
                className={INPUT_CLASS}
              />
            </div>

            <div>
              <label
                htmlFor="settings-shop-location"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80 mb-1.5"
              >
                {t.settings.shopLocation}
              </label>
              <input
                id="settings-shop-location"
                type="text"
                value={shopLocation}
                onChange={(e) => setShopLocation(e.target.value)}
                placeholder={isKm ? 'ភ្នំពេញ, កម្ពុជា' : 'Phnom Penh, Cambodia'}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span className="text-xs text-slate-500 dark:text-emerald-400/60 font-mono-num">
              {isKm ? 'ល្វែងម៉ោង' : 'Timezone'} · {settings.timezone || 'Asia/Phnom_Penh'}
            </span>
            <button
              type="submit"
              disabled={!shopProfileDirty}
              className={shopProfileDirty ? PRIMARY_BTN_CLASS : OUTLINE_BTN_CLASS}
            >
              {t.common.save}
            </button>
          </div>
        </form>

        {/* Active Operator & Family Members */}
        <div className="p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                {isKm ? 'អ្នកប្រើប្រាស់សកម្ម និងសមាជិក' : 'Active Operator & Team'}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60 mt-0.5">
                {isKm ? 'ជ្រើសរើសអ្នកកត់ត្រាការលក់បច្ចុប្បន្ន' : 'Select who is recording sales'}
              </p>
            </div>
            <span className="text-xs text-slate-500 dark:text-emerald-400/60 font-mono-num">
              {familyMembers.length}/10
            </span>
          </div>

          <div className="flex flex-wrap gap-2">
            {familyMembers.map((member) => {
              const isActive = settings.activeOperator === member;
              return (
                <div
                  key={member}
                  className={`inline-flex items-center rounded-xl border transition-colors ${
                    isActive
                      ? 'border-[#0D5C3E]/50 dark:border-emerald-500/50 bg-[#0D5C3E]/8 dark:bg-emerald-500/15'
                      : 'border-slate-200/80 dark:border-emerald-950/70 bg-slate-50/70 dark:bg-[#0b130f]/60'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setActiveOperator(member);
                      flashSavedBadge();
                    }}
                    className={`h-10 px-3.5 inline-flex items-center gap-1.5 text-sm font-medium rounded-xl transition-colors ${
                      isActive
                        ? 'text-[#0D5C3E] dark:text-emerald-300'
                        : 'text-slate-700 dark:text-[#D5DFDA] hover:text-slate-950 dark:hover:text-white'
                    }`}
                  >
                    {isActive && <Check className="w-3.5 h-3.5 shrink-0" />}
                    <span>{member}</span>
                  </button>
                  {familyMembers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveFamilyMember(member)}
                      aria-label={`${isKm ? 'លុប' : 'Remove'} ${member}`}
                      className="w-9 h-10 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 dark:text-emerald-500/50 dark:hover:text-rose-400 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          <form onSubmit={handleAddFamilyMember} className="flex items-center gap-2.5">
            <input
              type="text"
              value={newMember}
              onChange={(e) => setNewMember(e.target.value)}
              placeholder={t.settings.addMemberPlaceholder}
              className={INPUT_CLASS}
            />
            <button
              type="submit"
              disabled={!newMember.trim() || familyMembers.length >= 10}
              className="h-11 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-200/80 dark:border-emerald-950/70 bg-white dark:bg-[#15221c] text-slate-700 dark:text-[#D5DFDA] hover:bg-slate-50 dark:hover:bg-[#1b2b24] hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{t.common.add}</span>
            </button>
          </form>
        </div>
      </SectionGroup>

      {/* 2. Currency & POS Preferences */}
      <SectionGroup title={t.settings.sectionCurrencyPos}>
        {/* Primary Currency */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {t.settings.primaryCurrency}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'រូបិយប័ណ្ណគោលសម្រាប់គណនេយ្យ' : 'Canonical accounting currency'}
            </p>
          </div>
          <span className="text-sm font-semibold font-mono-num text-slate-700 dark:text-emerald-300 shrink-0">
            KHR · ៛
          </span>
        </div>

        {/* Exchange Rates & Low Stock */}
        <form onSubmit={handleSaveCurrencyRates} className="p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="settings-pos-rate"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80 mb-1.5"
              >
                {t.settings.posExchangeRateLabel}
              </label>
              <input
                id="settings-pos-rate"
                type="number"
                inputMode="decimal"
                min={1}
                step="any"
                value={posExchangeRate}
                onChange={(e) => {
                  setPosExchangeRate(e.target.value);
                  if (rateFormError) setRateFormError(null);
                }}
                className={`${INPUT_CLASS} font-mono-num`}
              />
            </div>

            <div>
              <label
                htmlFor="settings-usd-rate"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80 mb-1.5"
              >
                {t.settings.usdRateLabel}
              </label>
              <input
                id="settings-usd-rate"
                type="number"
                inputMode="decimal"
                min={1}
                step="any"
                value={usdRate}
                onChange={(e) => {
                  setUsdRate(e.target.value);
                  if (rateFormError) setRateFormError(null);
                }}
                className={`${INPUT_CLASS} font-mono-num`}
              />
            </div>

            <div>
              <label
                htmlFor="settings-low-stock"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80 mb-1.5"
              >
                {t.settings.lowStockDefault}
              </label>
              <input
                id="settings-low-stock"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={lowStockDefault}
                onChange={(e) => {
                  setLowStockDefault(e.target.value);
                  if (rateFormError) setRateFormError(null);
                }}
                className={`${INPUT_CLASS} font-mono-num`}
              />
            </div>
          </div>

          {rateFormError && (
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">
              {rateFormError}
            </p>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={!currencyRatesDirty || savingRates}
              className={currencyRatesDirty ? PRIMARY_BTN_CLASS : OUTLINE_BTN_CLASS}
            >
              {t.common.save}
            </button>
          </div>
        </form>

        {/* POS Quick-Cash Presets */}
        <div className="p-5 space-y-3.5">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                {isKm ? 'ប៊ូតុងសាច់ប្រាក់រហ័ស POS' : 'POS Quick-Cash Presets'}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60 mt-0.5">
                {isKm ? 'ចុចដើម្បីកែ ឬលុបកម្រិតទឹកប្រាក់រៀល' : 'Tap any amount to edit or remove'}
              </p>
            </div>
            {!isDefaultCashPresets && (
              <button
                type="button"
                onClick={handleResetDefaultPresets}
                className="min-h-[44px] px-2.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-emerald-400/70 dark:hover:text-emerald-300 transition-colors"
              >
                {isKm ? 'លំនាំដើម' : 'Reset'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            {cashPresets.map((amount) =>
              editingPreset === amount ? (
                <div
                  key={amount}
                  className="inline-flex items-center gap-1 p-1 rounded-xl border border-[#0D5C3E]/50 dark:border-emerald-500/50 bg-slate-50 dark:bg-[#0b130f]"
                >
                  <input
                    type="number"
                    inputMode="numeric"
                    value={editPresetInput}
                    onChange={(e) => setEditPresetInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveEditPreset(amount);
                      } else if (e.key === 'Escape') {
                        setEditingPreset(null);
                      }
                    }}
                    aria-label={isKm ? 'កែចំនួនទឹកប្រាក់រហ័ស' : 'Edit quick-cash amount'}
                    className="w-24 h-9 px-2.5 rounded-lg text-sm font-mono-num bg-white dark:bg-[#15221c] text-slate-900 dark:text-[#F1F5F3] border border-slate-200 dark:border-emerald-950/70 focus:outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => handleSaveEditPreset(amount)}
                    aria-label={t.common.save}
                    className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingPreset(null)}
                    aria-label={t.common.cancel}
                    className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/60 dark:hover:bg-emerald-950/60"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <div
                  key={amount}
                  className="inline-flex items-center rounded-xl border border-slate-200/80 dark:border-emerald-950/70 bg-slate-50/70 dark:bg-[#0b130f]/60"
                >
                  <button
                    type="button"
                    onClick={() => handleStartEditPreset(amount)}
                    className="h-10 pl-3.5 pr-2 text-sm font-medium font-mono-num text-slate-800 dark:text-[#E2EBE7] hover:text-[#0D5C3E] dark:hover:text-emerald-300 transition-colors"
                  >
                    {amount.toLocaleString('en-US')} ៛
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRemovePreset(amount)}
                    aria-label={`${isKm ? 'លុប' : 'Remove'} ${amount}`}
                    className="w-8 h-10 inline-flex items-center justify-center text-slate-400 hover:text-rose-600 dark:text-emerald-500/45 dark:hover:text-rose-400 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )
            )}
          </div>

          {cashPresets.length < MAX_CASH_PRESETS && (
            <div className="flex items-center gap-2.5">
              <input
                type="number"
                inputMode="numeric"
                min={100}
                step={500}
                value={newPresetInput}
                onChange={(e) => {
                  setNewPresetInput(e.target.value);
                  if (presetError) setPresetError('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddPreset();
                  }
                }}
                placeholder={isKm ? 'បន្ថែមទឹកប្រាក់ (ឧ. 20000)' : 'Add KHR preset (e.g. 20000)'}
                className={`${INPUT_CLASS} font-mono-num`}
              />
              <button
                type="button"
                onClick={handleAddPreset}
                disabled={!newPresetInput.trim()}
                className="h-11 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-200/80 dark:border-emerald-950/70 bg-white dark:bg-[#15221c] text-slate-700 dark:text-[#D5DFDA] hover:bg-slate-50 dark:hover:bg-[#1b2b24] hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>{t.common.add}</span>
              </button>
            </div>
          )}

          {presetError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{presetError}</p>
          )}
        </div>

        {/* Allow Negative Stock Toggle */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'អនុញ្ញាតលក់ពេលស្តុកអស់' : 'Allow Negative Stock'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'បន្តការលក់ POS ក្នុងម៉ោងមមាញឹក' : 'Allow POS checkout at zero stock'}
            </p>
          </div>
          <ToggleSwitch
            checked={allowNegativeStock}
            onChange={handleToggleAllowNegativeStock}
            ariaLabel={isKm ? 'អនុញ្ញាតលក់ពេលស្តុកអស់' : 'Allow Negative Stock'}
          />
        </div>

        {/* Open Food Facts Barcode Lookup Toggle */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'ស្វែងរកបាកូដដោយស្វ័យប្រវត្តិ' : 'Barcode Auto-Lookup'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'ទាញឈ្មោះទំនិញពី Open Food Facts' : 'Auto-fill unknown barcodes via Open Food Facts'}
            </p>
          </div>
          <ToggleSwitch
            checked={enableOpenFoodFactsLookup}
            onChange={handleToggleOpenFoodFacts}
            ariaLabel={isKm ? 'ស្វែងរកបាកូដដោយស្វ័យប្រវត្តិ' : 'Barcode Auto-Lookup'}
          />
        </div>

        {/* Optional Shop Counter KHQR Image Uploader */}
        <div className="px-5 py-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                {t.settings.shopQrTitle}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60 mt-0.5">
                {t.settings.shopQrDesc}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={shopQrInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleShopQrFileChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={shopQrBusy}
                onClick={() => shopQrInputRef.current?.click()}
                className="h-11 px-3.5 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-semibold border border-slate-200/80 dark:border-emerald-950/70 bg-white dark:bg-[#15221c] text-slate-700 dark:text-[#D5DFDA] hover:bg-slate-50 dark:hover:bg-[#1b2b24] hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                {shopQrBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{shopQrImage ? t.settings.shopQrReplace : t.settings.shopQrUpload}</span>
              </button>
              {shopQrImage && (
                <button
                  type="button"
                  onClick={handleRemoveShopQr}
                  className="h-11 px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold border border-rose-200/80 dark:border-rose-500/30 bg-white dark:bg-[#15221c] text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{t.settings.shopQrRemove}</span>
                </button>
              )}
            </div>
          </div>

          {shopQrImage && (
            <div className="flex items-center gap-3.5 p-3 rounded-xl border border-slate-200/70 dark:border-emerald-950/60 bg-slate-50/70 dark:bg-[#0b130f]/70">
              <div className="w-16 h-16 rounded-lg bg-white p-1.5 border border-slate-200/80 shrink-0 flex items-center justify-center overflow-hidden">
                <img
                  src={shopQrImage}
                  alt={t.settings.shopQrTitle}
                  className="w-full h-full object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                  <span>{isKm ? 'បានរក្សាទុករូប KHQR នៅលើឧបករណ៍នេះ' : 'Counter KHQR ready for POS checkout'}</span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-emerald-400/60 mt-0.5">
                  {isKm
                    ? 'នឹងបង្ហាញដោយស្វ័យប្រវត្តិពេលជ្រើសរើស KHQR, ABA Pay ឬ ACLEDA'
                    : 'Shown automatically when checking out with KHQR, ABA Pay, or ACLEDA.'}
                </p>
              </div>
            </div>
          )}

          {shopQrError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{shopQrError}</p>
          )}
        </div>
      </SectionGroup>

      {/* 3. Appearance & Language */}
      <SectionGroup title={t.settings.sectionAppearance}>
        {/* Language Segmented Pill */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'ភាសា' : 'Language'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'អេក្រង់ វិក្កយបត្រ និងរបាយការណ៍' : 'Interface, receipts & reports'}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label={isKm ? 'ជ្រើសរើសភាសា' : 'Select Language'}
            className="h-11 p-1 inline-flex items-center rounded-xl bg-slate-100/90 dark:bg-[#0b130f] border border-slate-200/70 dark:border-emerald-950/60 shrink-0"
          >
            <button
              type="button"
              role="radio"
              aria-checked={!isKm}
              onClick={() => {
                if (isKm) {
                  setLanguage('en');
                  flashSavedBadge();
                }
              }}
              className={`h-9 min-w-[60px] px-3 rounded-lg text-xs font-semibold transition-all duration-150 ${
                !isKm
                  ? 'bg-white dark:bg-[#192922] text-slate-900 dark:text-[#F1F5F3] shadow-xs'
                  : 'text-slate-500 dark:text-emerald-400/60 hover:text-slate-900 dark:hover:text-emerald-200'
              }`}
            >
              EN
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={isKm}
              onClick={() => {
                if (!isKm) {
                  setLanguage('km');
                  flashSavedBadge();
                }
              }}
              className={`h-9 min-w-[60px] px-3 rounded-lg text-xs font-semibold transition-all duration-150 ${
                isKm
                  ? 'bg-white dark:bg-[#192922] text-slate-900 dark:text-[#F1F5F3] shadow-xs'
                  : 'text-slate-500 dark:text-emerald-400/60 hover:text-slate-900 dark:hover:text-emerald-200'
              }`}
            >
              ខ្មែរ
            </button>
          </div>
        </div>

        {/* Theme Segmented Pill */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'ពណ៌ផ្ទៃអេក្រង់' : 'Theme'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'ប្តូររវាងភ្លឺ និងងងឹត' : 'Switch between light & dark'}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label={isKm ? 'ជ្រើសរើសពណ៌ផ្ទៃ' : 'Select Theme'}
            className="h-11 p-1 inline-flex items-center rounded-xl bg-slate-100/90 dark:bg-[#0b130f] border border-slate-200/70 dark:border-emerald-950/60 shrink-0"
          >
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'light'}
              onClick={() => {
                if (theme !== 'light') {
                  setTheme('light');
                  flashSavedBadge();
                }
              }}
              className={`h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-all duration-150 ${
                theme === 'light'
                  ? 'bg-white dark:bg-[#192922] text-slate-900 dark:text-[#F1F5F3] shadow-xs'
                  : 'text-slate-500 dark:text-emerald-400/60 hover:text-slate-900 dark:hover:text-emerald-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              <span>{isKm ? 'ភ្លឺ' : 'Light'}</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={theme === 'dark'}
              onClick={() => {
                if (theme !== 'dark') {
                  setTheme('dark');
                  flashSavedBadge();
                }
              }}
              className={`h-9 px-3 rounded-lg inline-flex items-center gap-1.5 text-xs font-semibold transition-all duration-150 ${
                theme === 'dark'
                  ? 'bg-white dark:bg-[#192922] text-slate-900 dark:text-[#F1F5F3] shadow-xs'
                  : 'text-slate-500 dark:text-emerald-400/60 hover:text-slate-900 dark:hover:text-emerald-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              <span>{isKm ? 'ងងឹត' : 'Dark'}</span>
            </button>
          </div>
        </div>

        {/* Helper Hints Toggle */}
        <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'បង្ហាញជំនួយណែនាំ' : 'Show Helper Hints'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {isKm ? 'បង្ហាញរូបសញ្ញាជំនួយក្នុងផ្ទាំងផ្សេងៗ' : 'Display contextual tips across tabs'}
            </p>
          </div>
          <ToggleSwitch
            checked={showHelperHints}
            onChange={(next) => {
              setHideHintsOutsideSettings(!next);
              flashSavedBadge();
            }}
            ariaLabel={isKm ? 'បង្ហាញជំនួយណែនាំ' : 'Show Helper Hints'}
          />
        </div>
      </SectionGroup>

      {/* 3b. Display & Text Size */}
      <SectionGroup title={t.settings.sectionDisplayText}>
        <div className="min-h-[56px] px-5 py-3.5 flex flex-wrap sm:flex-nowrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {t.settings.fontSizeLabel}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {t.settings.fontSizeDesc}
            </p>
          </div>

          <div
            role="radiogroup"
            aria-label={t.settings.fontSizeLabel}
            className="h-11 p-1 inline-flex items-center rounded-xl bg-slate-100/90 dark:bg-[#0b130f] border border-slate-200/70 dark:border-emerald-950/60 shrink-0"
          >
            {(
              [
                { value: 'compact', label: t.settings.fontSizeCompact },
                { value: 'default', label: t.settings.fontSizeDefault },
                { value: 'large', label: t.settings.fontSizeLarge },
              ] as const satisfies ReadonlyArray<{ value: AppFontSize; label: string }>
            ).map((option) => {
              const active = fontSize === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => {
                    if (fontSize !== option.value) {
                      setFontSize(option.value);
                      flashSavedBadge();
                    }
                  }}
                  className={`h-9 min-w-[60px] px-3 rounded-lg text-xs font-semibold transition-all duration-150 ${
                    active
                      ? 'bg-white dark:bg-[#192922] text-slate-900 dark:text-[#F1F5F3] shadow-xs'
                      : 'text-slate-500 dark:text-emerald-400/60 hover:text-slate-900 dark:hover:text-emerald-200'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Live Miniature Product Preview Strip */}
        <div className="px-5 py-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400 dark:text-emerald-400/55">
              {t.settings.fontSizePreviewLabel}
            </span>
            <span className="text-[11px] font-mono-num tabular-nums text-slate-400 dark:text-emerald-400/55">
              {fontSize === 'compact' ? '14px · 87.5%' : fontSize === 'large' ? '18px · 112.5%' : '16px · 100%'}
            </span>
          </div>

          <div className="rounded-xl border border-slate-200/70 dark:border-emerald-950/60 bg-slate-50/75 dark:bg-[#0b130f]/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0 flex-1">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/60 dark:border-emerald-800/40 text-[#0D5C3E] dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Droplets className="w-4 h-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-[#F1F5F3] truncate">
                  {t.settings.fontSizePreviewSampleName}
                </div>
                <div className="text-xs text-slate-500 dark:text-emerald-400/60 font-mono-num tabular-nums truncate">
                  {t.settings.fontSizePreviewSampleMeta}
                </div>
              </div>
            </div>

            <div className="text-right shrink-0">
              <div className="text-sm font-bold font-mono-num tabular-nums text-[#0D5C3E] dark:text-emerald-400">
                2,000 ៛
              </div>
              <div className="text-xs font-mono-num tabular-nums text-slate-500 dark:text-emerald-400/60">
                $0.50
              </div>
            </div>
          </div>
        </div>
      </SectionGroup>

      {/* 4. Categories */}
      <SectionGroup
        title={t.settings.sectionCategories}
        rightSlot={
          <span className="text-xs font-mono-num text-slate-400 dark:text-emerald-400/60">
            {categories.length}
          </span>
        }
      >
        {/* Add Category Inline Form */}
        <form onSubmit={handleAddCategory} className="p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:flex-wrap lg:flex-nowrap items-stretch sm:items-center gap-2.5">
            <div className="flex-1 min-w-[170px]">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder={isKm ? 'ឈ្មោះប្រភេទថ្មី (ឧ. ទឹកផ្លែឈើ)' : 'New category name...'}
                className={INPUT_CLASS}
              />
            </div>
            <div className="relative sm:w-auto shrink-0">
              <select
                value={newCategoryScope}
                onChange={(e) => setNewCategoryScope(e.target.value as CategoryScope)}
                aria-label={isKm ? 'វិសាលភាពប្រភេទ' : 'Category scope'}
                className={`${INPUT_CLASS} appearance-none pr-9 sm:w-auto`}
              >
                <option value="product">{isKm ? 'ផលិតផល និង POS' : 'Products & POS'}</option>
                <option value="inventory">{isKm ? 'ស្តុកទំនិញ' : 'Inventory'}</option>
                <option value="both">{isKm ? 'ទាំងពីរ' : 'Both'}</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-emerald-400/60"
              />
            </div>
            <div className="sm:w-auto shrink-0">
              <CategoryColorPickerDropdown
                value={newCategoryColor}
                onChange={setNewCategoryColor}
                isKm={isKm}
                disabled={catBusy}
              />
            </div>
            <div className="shrink-0">
              <button
                type="submit"
                disabled={!newCategoryName.trim() || catBusy}
                className="w-full sm:w-auto h-11 px-4 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold border border-slate-200/80 dark:border-emerald-950/70 bg-white dark:bg-[#15221c] text-slate-700 dark:text-[#D5DFDA] hover:bg-slate-50 dark:hover:bg-[#1b2b24] hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{t.common.add}</span>
              </button>
            </div>
          </div>

          {catFeedback && (
            <p
              className={`text-xs ${
                catFeedback.type === 'err'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {catFeedback.text}
            </p>
          )}
        </form>

        {/* Flat Hairline Category Rows */}
        {categories.map((cat) => {
          const isEditing = editingCatId === cat.id;
          const isDeleting = deletingCatId === cat.id;
          const usage = categoryUsageMap.get(cat.id) || { products: 0, ingredients: 0 };
          const totalItems = usage.products + usage.ingredients;
          const colorKey = resolveCategoryColor(cat.id, cat.color);
          const isProtected = cat.id === UNCATEGORIZED_ID;

          if (isEditing) {
            return (
              <div key={cat.id} className="px-5 py-3.5 space-y-2.5 bg-slate-50/60 dark:bg-[#0d1612]/60">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                  <div className="sm:col-span-5">
                    <input
                      type="text"
                      value={editCatName}
                      onChange={(e) => setEditCatName(e.target.value)}
                      className={INPUT_CLASS}
                      autoFocus
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={editCatScope}
                      onChange={(e) => setEditCatScope(e.target.value as CategoryScope)}
                      className={INPUT_CLASS}
                    >
                      <option value="product">{isKm ? 'ផលិតផល និង POS' : 'Products & POS'}</option>
                      <option value="inventory">{isKm ? 'ស្តុកទំនិញ' : 'Inventory'}</option>
                      <option value="both">{isKm ? 'ទាំងពីរ' : 'Both'}</option>
                    </select>
                  </div>
                  <div className="sm:col-span-2">
                    <CategoryColorPickerDropdown
                      value={editCatColor}
                      onChange={setEditCatColor}
                      isKm={isKm}
                      disabled={catBusy}
                      align="right"
                    />
                  </div>
                  <div className="sm:col-span-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={!editCatName.trim() || catBusy}
                      onClick={() => handleSaveEditCategory(cat.id)}
                      aria-label={t.common.save}
                      className="h-11 w-11 inline-flex items-center justify-center rounded-xl bg-[#0D5C3E] dark:bg-emerald-500 text-white dark:text-[#042419] disabled:opacity-50"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingCatId(null)}
                      aria-label={t.common.cancel}
                      className="h-11 w-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-emerald-950/70 text-slate-600 dark:text-emerald-300/70"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          if (isDeleting) {
            return (
              <div
                key={cat.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60 dark:bg-[#0d1612]/60"
              >
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                    {isKm
                      ? `លុប "${getCategoryDisplayName(cat, isKm)}"?`
                      : `Delete "${getCategoryDisplayName(cat, isKm)}"?`}
                  </div>
                  {totalItems > 0 && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-slate-500 dark:text-emerald-400/65 shrink-0">
                        {isKm ? 'ផ្ទេរទំនិញទៅ' : 'Move items to'}
                      </span>
                      <select
                        value={reassignTargetId}
                        onChange={(e) => setReassignTargetId(e.target.value)}
                        className="h-9 px-2.5 rounded-lg text-xs bg-white dark:bg-[#15221c] border border-slate-200 dark:border-emerald-950/70 text-slate-900 dark:text-[#F1F5F3]"
                      >
                        {categories
                          .filter((other) => other.id !== cat.id)
                          .map((other) => (
                            <option key={other.id} value={other.id}>
                              {getCategoryDisplayName(other, isKm)}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDeletingCatId(null)}
                    className={OUTLINE_BTN_CLASS}
                  >
                    {t.common.cancel}
                  </button>
                  <button
                    type="button"
                    disabled={catBusy}
                    onClick={() => handleConfirmDeleteCategory(cat.id)}
                    className="h-11 px-4 rounded-xl text-sm font-medium border border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300 bg-rose-50/70 dark:bg-rose-950/30 hover:bg-rose-100/80 dark:hover:bg-rose-950/50 transition-colors"
                  >
                    {t.common.delete}
                  </button>
                </div>
              </div>
            );
          }

          return (
            <div
              key={cat.id}
              className="min-h-[56px] px-5 py-2.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                <span
                  className={`w-2.5 h-2.5 rounded-full shrink-0 ${getCategoryDotClass(colorKey)}`}
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3] truncate">
                    {getCategoryDisplayName(cat, isKm)}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-emerald-400/60 truncate">
                    {formatScopeLabel(cat.scope)} ·{' '}
                    <span className="font-mono-num">
                      {totalItems} {isKm ? 'មុខ' : totalItems === 1 ? 'item' : 'items'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(cat.id);
                    setEditCatName(cat.name);
                    setEditCatScope(cat.scope);
                    setEditCatColor(colorKey);
                    setDeletingCatId(null);
                  }}
                  aria-label={`${isKm ? 'កែប្រែ' : 'Edit'} ${cat.name}`}
                  className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100/80 dark:text-emerald-400/60 dark:hover:text-white dark:hover:bg-emerald-950/50 transition-colors"
                >
                  <Pencil className="w-4 h-4" />
                </button>
                {!isProtected && (
                  <button
                    type="button"
                    onClick={() => {
                      setDeletingCatId(cat.id);
                      setReassignTargetId(UNCATEGORIZED_ID);
                      setEditingCatId(null);
                    }}
                    aria-label={`${isKm ? 'លុប' : 'Delete'} ${cat.name}`}
                    className="w-10 h-10 inline-flex items-center justify-center rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50/70 dark:text-emerald-400/60 dark:hover:text-rose-400 dark:hover:bg-rose-950/30 transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </SectionGroup>

      {/* 5. Cloud Sync & Security */}
      <SectionGroup
        title={t.settings.sectionCloudSecurity}
        rightSlot={
          <span className="text-xs font-medium text-slate-500 dark:text-emerald-400/70">
            {cloudStatusLabel}
          </span>
        }
      >
        {/* Cloud Sync Block */}
        {!user ? (
          <>
            <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                  {t.settings.rememberMeLabel}
                </div>
                <p className="text-xs text-slate-500 dark:text-emerald-400/60">
                  {isKm ? 'រក្សាការចូលគណនីដោយស្វ័យប្រវត្តិ' : 'Stay signed in across reloads'}
                </p>
              </div>
              <ToggleSwitch
                checked={rememberMe}
                onChange={(next) => {
                  setRememberMe(next);
                  flashSavedBadge();
                }}
                ariaLabel={t.settings.rememberMeLabel}
              />
            </div>

            <div className="p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleStartQuickSync}
                  disabled={startingQuickSync}
                  className={PRIMARY_BTN_CLASS}
                >
                  {startingQuickSync ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Zap className="w-4 h-4" />
                  )}
                  <span>{t.settings.quickSyncBtn}</span>
                </button>
                <GoogleSignInButton
                  onClick={handleGoogleSignIn}
                  label={t.settings.signInGoogle}
                  className="!rounded-xl !border-slate-200/80 dark:!border-emerald-950/70"
                />
              </div>

              <form onSubmit={handleJoinWorkspace} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))
                  }
                  placeholder={t.settings.joinWorkspacePlaceholder}
                  className={`${INPUT_CLASS} font-mono-num uppercase tracking-wider`}
                />
                <button
                  type="submit"
                  disabled={!joinCode.trim() || joining}
                  className={OUTLINE_BTN_CLASS}
                >
                  {joining ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>{t.settings.joinDirectBtn}</span>
                  )}
                </button>
              </form>

              {hasUrlInvite && joinCode && (
                <p className="text-xs text-emerald-700 dark:text-emerald-400">
                  {t.settings.inviteDetectedHint}
                </p>
              )}

              {authError && <p className="text-xs text-rose-600 dark:text-rose-400">{authError}</p>}
              {joinStatus && (
                <p
                  className={`text-xs ${
                    joinStatus.type === 'err'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {joinStatus.text}
                </p>
              )}
            </div>
          </>
        ) : (
          <>
            {/* Connected Account Row */}
            <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3] truncate">
                  {user.isAnonymous
                    ? t.settings.deviceSyncSession
                    : user.displayName || user.email || t.settings.deviceSyncSession}
                </div>
                {!user.isAnonymous && user.email && (
                  <p className="text-xs text-slate-500 dark:text-emerald-400/60 truncate">
                    {user.email}
                  </p>
                )}
              </div>
              <button type="button" onClick={signOutGoogle} className={OUTLINE_BTN_CLASS}>
                <LogOut className="w-4 h-4" />
                <span>{t.settings.signOut}</span>
              </button>
            </div>

            {/* Family Workspace Code with Inline Eye/EyeOff Icon */}
            <div className="p-5 space-y-3">
              <label
                htmlFor="settings-workspace-code"
                className="block text-xs font-medium text-slate-600 dark:text-emerald-300/80"
              >
                {t.settings.workspaceCode}
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <input
                    id="settings-workspace-code"
                    type="text"
                    readOnly
                    value={showWorkspaceCode ? settings.inviteCode : maskedWorkspaceCode}
                    className={`${INPUT_CLASS} pr-11 font-mono-num tracking-widest`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowWorkspaceCode((prev) => !prev)}
                    aria-label={
                      showWorkspaceCode
                        ? isKm
                          ? 'លាក់កូដ'
                          : 'Hide workspace code'
                        : isKm
                          ? 'បង្ហាញកូដ'
                          : 'Reveal workspace code'
                    }
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:text-emerald-400/60 dark:hover:text-emerald-200 transition-colors"
                  >
                    {showWorkspaceCode ? (
                      <EyeOff className="w-4 h-4" />
                    ) : (
                      <Eye className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button type="button" onClick={handleCopyCode} className={OUTLINE_BTN_CLASS}>
                    {copiedCode ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Copy className="w-4 h-4" />
                    )}
                    <span>{copiedCode ? t.settings.copied : t.settings.copyCode}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInviteLink}
                    className={OUTLINE_BTN_CLASS}
                  >
                    {copiedLink ? (
                      <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    ) : (
                      <Link2 className="w-4 h-4" />
                    )}
                    <span>{copiedLink ? t.settings.linkCopied : t.settings.copyInviteLink}</span>
                  </button>
                </div>
              </div>

              {/* Join Another Family Workspace */}
              <form onSubmit={handleJoinWorkspace} className="flex flex-col sm:flex-row gap-2.5 pt-1">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) =>
                    setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16))
                  }
                  placeholder={t.settings.joinWorkspacePlaceholder}
                  className={`${INPUT_CLASS} font-mono-num uppercase tracking-wider`}
                />
                <button
                  type="submit"
                  disabled={!joinCode.trim() || joining}
                  className={OUTLINE_BTN_CLASS}
                >
                  {joining ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <span>{t.settings.joinWorkspaceBtn}</span>
                  )}
                </button>
              </form>

              {joinStatus && (
                <p
                  className={`text-xs ${
                    joinStatus.type === 'err'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {joinStatus.text}
                </p>
              )}
            </div>
          </>
        )}

        {/* Conditional External Domain Helper (only shown on Firebase domain/provider error) */}
        {setupHintMode !== 'none' && (
          <div className="px-5 py-4 space-y-2.5 bg-amber-50/40 dark:bg-amber-950/15">
            <div className="text-xs font-medium text-amber-900 dark:text-amber-300">
              {t.settings.externalHostGuideTitle}
            </div>
            <p className="text-xs text-slate-600 dark:text-emerald-200/70">
              {setupHintMode === 'domain'
                ? t.settings.externalHostGuideDomain
                : t.settings.externalHostGuideAnon}
            </p>
            <div className="flex flex-wrap items-center gap-2">
              {setupHintMode === 'domain' && (
                <button type="button" onClick={handleCopyCurrentDomain} className={OUTLINE_BTN_CLASS}>
                  {copiedDomain ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  <span className="font-mono-num">{window.location.hostname}</span>
                </button>
              )}
              {FIREBASE_PROJECT_ID && (
                <a
                  href={`https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}/authentication/${
                    setupHintMode === 'domain' ? 'settings' : 'providers'
                  }`}
                  target="_blank"
                  rel="noreferrer"
                  className={OUTLINE_BTN_CLASS}
                >
                  <span>
                    {setupHintMode === 'domain'
                      ? t.settings.openAuthorizedDomains
                      : t.settings.openSignInProviders}
                  </span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>
        )}

        {/* Biometric Unlock Row */}
        <div className="min-h-[56px] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'ការដោះសោជីវមាត្រ' : 'Biometric Privacy Lock'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {security.enabled
                ? isKm
                  ? 'ការចាក់សោកំពុងដំណើរការ'
                  : 'Privacy lock is active'
                : bioAvailable
                  ? isKm
                    ? 'Face ID / ស្នាមម្រាមដៃ រួចរាល់'
                    : 'Face ID / Touch ID ready'
                  : isKm
                    ? 'ប្រើលេខកូដ PIN បម្រុង'
                    : 'PIN lock fallback available'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {bioAvailable && !security.biometricEnrolled && (
              <button type="button" onClick={handleEnrollBiometric} className={OUTLINE_BTN_CLASS}>
                <Fingerprint className="w-4 h-4" />
                <span>{t.settings.enableBiometric}</span>
              </button>
            )}
            {security.enabled && (
              <>
                <button type="button" onClick={onLockNow} className={OUTLINE_BTN_CLASS}>
                  <Lock className="w-4 h-4" />
                  <span>{t.settings.testLock}</span>
                </button>
                <button
                  type="button"
                  onClick={handleDisableLock}
                  className="h-11 px-3.5 rounded-xl text-sm font-medium text-slate-500 hover:text-rose-600 dark:text-emerald-400/65 dark:hover:text-rose-400 transition-colors"
                >
                  {t.settings.disableLock}
                </button>
              </>
            )}
          </div>
        </div>

        {/* Backup PIN Input with Inline Eye / EyeOff Icon */}
        <form onSubmit={handleSavePin} className="p-5 space-y-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <label
                htmlFor="settings-backup-pin"
                className="block text-sm font-medium text-slate-900 dark:text-[#F1F5F3]"
              >
                {t.settings.setPinTitle}
              </label>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60">
                {security.pinHash
                  ? isKm
                    ? 'បានកំណត់លេខកូដ PIN រួចហើយ'
                    : 'PIN configured · enter a new PIN to replace'
                  : isKm
                    ? 'ប្រើសម្រាប់ដោះសោពេលគ្មានជីវមាត្រ'
                    : 'Fallback PIN for privacy lock'}
              </p>
            </div>

            <div className="flex items-center gap-2.5 w-full sm:w-auto">
              <div className="relative flex-1 sm:w-56">
                <input
                  id="settings-backup-pin"
                  type={showPin ? 'text' : 'password'}
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="new-password"
                  value={pinInput}
                  onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder={t.settings.pinPlaceholder}
                  className={`${INPUT_CLASS} pr-11 font-mono-num tracking-widest placeholder:text-base placeholder:tracking-normal`}
                />
                <button
                  type="button"
                  onClick={() => setShowPin((prev) => !prev)}
                  aria-label={
                    showPin
                      ? isKm
                        ? 'លាក់លេខកូដ PIN'
                        : 'Hide PIN'
                      : isKm
                        ? 'បង្ហាញលេខកូដ PIN'
                        : 'Show PIN'
                  }
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:text-emerald-400/60 dark:hover:text-emerald-200 transition-colors"
                >
                  {showPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={pinInput.replace(/\D/g, '').length < 4}
                className={OUTLINE_BTN_CLASS}
              >
                {t.common.save}
              </button>
            </div>
          </div>

          {bioMessage && (
            <p className="text-xs text-slate-600 dark:text-emerald-300/80">{bioMessage}</p>
          )}
        </form>

        {/* Auto-lock on background toggle (shown when lock enabled) */}
        {security.enabled && (
          <div className="min-h-[56px] px-5 py-3.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                {t.settings.lockOnBackground}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60">
                {isKm ? 'ចាក់សោពេលចេញពីកម្មវិធី' : 'Require unlock when returning to app'}
              </p>
            </div>
            <ToggleSwitch
              checked={security.lockOnBackground}
              onChange={(next) => {
                onUpdateSecurity({ ...security, lockOnBackground: next });
                flashSavedBadge();
              }}
              ariaLabel={t.settings.lockOnBackground}
            />
          </div>
        )}
      </SectionGroup>

      {/* 6. Data & Backup */}
      <SectionGroup title={t.settings.sectionDataBackup}>
        {/* Export / Import / Offline App */}
        <div className="px-5 py-4 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
                {isKm ? 'បម្រុងទុក និងស្តារទិន្នន័យ' : 'JSON Backup & Restore'}
              </div>
              <p className="text-xs text-slate-500 dark:text-emerald-400/60">
                {isKm ? 'រក្សាទុក ឬស្តារទិន្នន័យហាងទាំងអស់' : 'Download or import all store records'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <PWAInstallButton variant="full" />
              <button type="button" onClick={handleDownloadBackup} className={OUTLINE_BTN_CLASS}>
                <Download className="w-4 h-4" />
                <span>{isKm ? 'ទាញយក' : 'Export'}</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={OUTLINE_BTN_CLASS}
              >
                <Upload className="w-4 h-4" />
                <span>{isKm ? 'ស្តារឡើងវិញ' : 'Restore'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportFile}
                className="hidden"
              />
            </div>
          </div>

          {backupNotice && (
            <p
              className={`text-xs ${
                backupNotice.type === 'err'
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-700 dark:text-emerald-400'
              }`}
            >
              {backupNotice.text}
            </p>
          )}
        </div>

        {/* Duplicate Cleanup */}
        <div className="min-h-[56px] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {isKm ? 'ពិនិត្យទិន្នន័យស្ទួន' : 'Duplicate Protection'}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {mergeFeedback
                ? mergeFeedback.text
                : duplicateAudit.totalDuplicateRecords > 0
                  ? isKm
                    ? `រកឃើញទិន្នន័យស្ទួន ${duplicateAudit.totalDuplicateRecords} មុខ`
                    : `${duplicateAudit.totalDuplicateRecords} duplicate records detected`
                  : isKm
                    ? 'បញ្ជីផលិតផល និងស្តុកស្អាតល្អ'
                    : 'Catalog & inventory are clean'}
            </p>
          </div>
          <button
            type="button"
            onClick={handleMergeDuplicates}
            disabled={mergingDuplicates}
            className={OUTLINE_BTN_CLASS}
          >
            {mergingDuplicates ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <GitMerge className="w-4 h-4" />
            )}
            <span>{isKm ? 'បញ្ចូលទិន្នន័យស្ទួន' : 'Merge Duplicates'}</span>
          </button>
        </div>

        {/* Reset Sample Data (Calm ghost/outline pattern — no loud red banner) */}
        <div className="min-h-[56px] px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-sm font-medium text-slate-900 dark:text-[#F1F5F3]">
              {t.settings.resetDemo}
            </div>
            <p className="text-xs text-slate-500 dark:text-emerald-400/60">
              {confirmReset
                ? isKm
                  ? 'ទិន្នន័យបច្ចុប្បន្ននឹងត្រូវជំនួសដោយទិន្នន័យគំរូ'
                  : 'Replaces current records with sample data'
                : isKm
                  ? 'ស្តារបញ្ជីទំនិញគំរូដើមឡើងវិញ'
                  : 'Restore default demo products & stock'}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {confirmReset ? (
              <>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className={OUTLINE_BTN_CLASS}
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetDemoData();
                    setConfirmReset(false);
                    flashSavedBadge();
                  }}
                  className="h-11 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-medium border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100/80 dark:hover:bg-rose-950/50 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>{isKm ? 'បញ្ជាក់ការកំណត់ឡើងវិញ' : 'Confirm Reset'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="h-11 px-4 rounded-xl inline-flex items-center justify-center gap-2 text-sm font-medium text-slate-600 dark:text-emerald-300/75 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100/70 dark:hover:bg-emerald-950/40 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{isKm ? 'កំណត់ឡើងវិញ' : 'Reset'}</span>
              </button>
            )}
          </div>
        </div>
      </SectionGroup>

      {/* Exchange Rate Confirmation Modal */}
      {pendingRateConfirm && (
        <ModalPortal>
          <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/35 dark:bg-black/60 backdrop-blur-sm animate-backdrop"
            onClick={(e) => {
              if (e.target === e.currentTarget && !savingRates) {
                setPendingRateConfirm(null);
              }
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-rate-modal-title"
              className="w-full max-w-md bg-white dark:bg-[#111916] border border-slate-200/80 dark:border-emerald-950/60 rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden animate-modal"
            >
              <div className="px-6 py-4 border-b border-slate-200/70 dark:border-[#24352C] flex items-center justify-between gap-3">
                <h3
                  id="confirm-rate-modal-title"
                  className="font-display text-base font-semibold text-slate-900 dark:text-[#F1F5F3]"
                >
                  {isKm ? 'បញ្ជាក់អត្រាប្តូរប្រាក់' : 'Confirm Exchange Rate'}
                </h3>
                <button
                  type="button"
                  disabled={savingRates}
                  onClick={() => setPendingRateConfirm(null)}
                  aria-label={t.common.close}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 dark:text-[#94A39B] hover:bg-slate-100 dark:hover:bg-[#1F3028] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-6 space-y-4">
                <p className="text-sm text-slate-600 dark:text-[#C4D1CA]">
                  {isKm
                    ? 'សូមពិនិត្យ និងបញ្ជាក់អត្រាប្តូរប្រាក់ថ្មីដែលអ្នកបានកំណត់៖'
                    : 'Please verify and confirm the exchange rate you entered before saving:'}
                </p>

                <div className="rounded-xl border border-slate-200/80 dark:border-[#24352C] bg-slate-50/70 dark:bg-[#15201B] divide-y divide-slate-200/60 dark:divide-[#24352C]">
                  {pendingRateConfirm.posChanged && (
                    <div className="px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-slate-600 dark:text-[#94A39B]">
                        {t.settings.posExchangeRateLabel}
                      </span>
                      <div className="text-right font-mono-num tabular-nums">
                        <span className="text-xs text-slate-400 dark:text-[#6B7E74] mr-2 line-through">
                          {formatRateNumber(settings.posExchangeRate ?? 4000)} ៛
                        </span>
                        <span className="text-sm font-bold text-[#0D5C3E] dark:text-[#34D399]">
                          {formatRateNumber(pendingRateConfirm.posExchangeRate)} ៛
                        </span>
                      </div>
                    </div>
                  )}

                  {pendingRateConfirm.usdChanged && (
                    <div className="px-4 py-3 flex items-center justify-between gap-3">
                      <span className="text-xs font-medium text-slate-600 dark:text-[#94A39B]">
                        {t.settings.usdRateLabel}
                      </span>
                      <div className="text-right font-mono-num tabular-nums">
                        <span className="text-xs text-slate-400 dark:text-[#6B7E74] mr-2 line-through">
                          {formatRateNumber(settings.usdRate)} ៛
                        </span>
                        <span className="text-sm font-bold text-[#0D5C3E] dark:text-[#34D399]">
                          {formatRateNumber(pendingRateConfirm.usdRate)} ៛
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-6 py-4 border-t border-slate-200/70 dark:border-[#24352C] bg-slate-50/50 dark:bg-[#0D1411] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingRates}
                  onClick={() => setPendingRateConfirm(null)}
                  className={OUTLINE_BTN_CLASS}
                >
                  {t.common.cancel}
                </button>
                <button
                  type="button"
                  disabled={savingRates}
                  onClick={() => void handleConfirmSaveRates()}
                  className={PRIMARY_BTN_CLASS}
                >
                  {savingRates && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isKm ? 'បញ្ជាក់ និងរក្សាទុក' : 'Confirm & Save'}</span>
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}
    </div>
  );
};
