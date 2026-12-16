'use client';

import { Toaster } from 'sonner';
import { useTheme } from '@/components/Shared/ThemeProvider';

export function ThemedToaster() {
  const { themePreference } = useTheme();
  return <Toaster position="top-right" richColors theme={themePreference} />;
}
