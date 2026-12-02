import { useCallback, useEffect, useState } from 'react';

export const FILTER_VISIBILITY_STORAGE_KEY = 'juiceflow_filters_visible';
const FILTER_VISIBILITY_EVENT = 'juiceflow:filter-visibility-change';

function readStoredFilterVisibility(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const raw = window.localStorage.getItem(FILTER_VISIBILITY_STORAGE_KEY);
    if (raw === 'false') return false;
    if (raw === 'true') return true;
    return true;
  } catch {
    return true;
  }
}

function writeStoredFilterVisibility(visible: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(FILTER_VISIBILITY_STORAGE_KEY, String(visible));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  window.dispatchEvent(
    new CustomEvent<boolean>(FILTER_VISIBILITY_EVENT, { detail: visible })
  );
}

function isMobileViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(max-width: 767px)').matches;
}

interface UseFilterVisibilityOptions {
  collapseOnMobile?: boolean;
}

/**
 * Shared localStorage-persisted visibility toggle for collapsible filter bars
 * across Sales & POS, Products, Inventory, and Financial Reports.
 */
export function useFilterVisibility(options?: UseFilterVisibilityOptions) {
  const collapseOnMobile = Boolean(options?.collapseOnMobile);
  const [desktopFiltersOpen, setDesktopFiltersOpenState] = useState<boolean>(
    readStoredFilterVisibility
  );
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    collapseOnMobile ? isMobileViewport() : false
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);

  useEffect(() => {
    if (!collapseOnMobile || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(max-width: 767px)');
    const sync = () => setIsMobile(mq.matches);
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    mq.addListener(sync);
    return () => mq.removeListener(sync);
  }, [collapseOnMobile]);

  const setFiltersOpen = useCallback(
    (next: boolean | ((prev: boolean) => boolean)) => {
      if (collapseOnMobile && isMobile) {
        setMobileFiltersOpen((prev) => (typeof next === 'function' ? next(prev) : next));
        return;
      }
      setDesktopFiltersOpenState((prev) => {
        const resolved = typeof next === 'function' ? next(prev) : next;
        writeStoredFilterVisibility(resolved);
        return resolved;
      });
    },
    [collapseOnMobile, isMobile]
  );

  const toggleFilters = useCallback(() => {
    setFiltersOpen((prev) => !prev);
  }, [setFiltersOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handleCustomSync = (event: Event) => {
      const customEvent = event as CustomEvent<boolean>;
      if (typeof customEvent.detail === 'boolean') {
        setDesktopFiltersOpenState(customEvent.detail);
      } else {
        setDesktopFiltersOpenState(readStoredFilterVisibility());
      }
    };

    const handleStorageSync = (event: StorageEvent) => {
      if (event.key === FILTER_VISIBILITY_STORAGE_KEY) {
        setDesktopFiltersOpenState(readStoredFilterVisibility());
      }
    };

    window.addEventListener(FILTER_VISIBILITY_EVENT, handleCustomSync);
    window.addEventListener('storage', handleStorageSync);
    return () => {
      window.removeEventListener(FILTER_VISIBILITY_EVENT, handleCustomSync);
      window.removeEventListener('storage', handleStorageSync);
    };
  }, []);

  return {
    filtersOpen: collapseOnMobile && isMobile ? mobileFiltersOpen : desktopFiltersOpen,
    setFiltersOpen,
    toggleFilters,
  };
}
