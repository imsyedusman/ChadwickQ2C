'use client';

import { useEffect, useCallback } from 'react';

export function useUnsavedChangesGuard(hasUnsavedChanges: boolean) {
  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [hasUnsavedChanges]);

  const confirmNavigation = useCallback(
    (onProceed: () => void) => {
      if (!hasUnsavedChanges) {
        onProceed();
        return;
      }
      if (window.confirm('Changes are still saving. Leave this quotation anyway?')) {
        onProceed();
      }
    },
    [hasUnsavedChanges]
  );

  return { confirmNavigation };
}
