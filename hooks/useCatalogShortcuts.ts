'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  normalizeShortcutsPayload,
  recordRecentShortcut,
  toggleFavouriteShortcut,
  type SavedCatalogShortcut,
} from '@/lib/estimator-productivity';

interface SharedShortcutsState {
  favourites: SavedCatalogShortcut[];
  recents: SavedCatalogShortcut[];
  loaded: boolean;
}

let sharedState: SharedShortcutsState = { favourites: [], recents: [], loaded: false };
let inflightFetch: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notifyAll() {
  listeners.forEach((fn) => fn());
}

async function ensureLoaded() {
  if (sharedState.loaded) return;
  if (inflightFetch) return inflightFetch;
  inflightFetch = fetch('/api/user/catalog-shortcuts', { cache: 'no-store' })
    .then(async (res) => {
      if (!res.ok) return;
      const data = await res.json();
      const norm = normalizeShortcutsPayload(data);
      sharedState = { favourites: norm.favourites, recents: norm.recents, loaded: true };
      notifyAll();
    })
    .catch(() => {
      sharedState = { ...sharedState, loaded: true };
    })
    .finally(() => {
      inflightFetch = null;
    });
  return inflightFetch;
}

export function useCatalogShortcuts() {
  const [state, setState] = useState<SharedShortcutsState>(sharedState);

  useEffect(() => {
    const onChange = () => setState({ ...sharedState });
    listeners.add(onChange);
    ensureLoaded();
    return () => {
      listeners.delete(onChange);
    };
  }, []);

  const favouriteSet = useMemo(
    () => new Set(state.favourites.map((f) => f.partNumber.toUpperCase())),
    [state.favourites]
  );

  const isFavourite = useCallback(
    (partNumber?: string | null) => {
      if (!partNumber) return false;
      return favouriteSet.has(partNumber.trim().toUpperCase());
    },
    [favouriteSet]
  );

  const toggleFavourite = useCallback(async (product: SavedCatalogShortcut) => {
    const optimistic = toggleFavouriteShortcut(sharedState.favourites, product);
    sharedState = { ...sharedState, favourites: optimistic, loaded: true };
    notifyAll();
    try {
      const res = await fetch('/api/user/catalog-shortcuts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'toggle_favourite', product }),
      });
      if (res.ok) {
        const data = await res.json();
        const norm = normalizeShortcutsPayload(data);
        sharedState = { favourites: norm.favourites, recents: norm.recents, loaded: true };
        notifyAll();
      }
    } catch {
      // Optimistic state stays until next load
    }
  }, []);

  const recordRecents = useCallback(async (products: SavedCatalogShortcut[]) => {
    if (!products || products.length === 0) return;
    let next = sharedState.recents;
    for (const p of products) {
      next = recordRecentShortcut(next, p);
    }
    sharedState = { ...sharedState, recents: next, loaded: true };
    notifyAll();
    try {
      const res = await fetch('/api/user/catalog-shortcuts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'record_recents', products }),
      });
      if (res.ok) {
        const data = await res.json();
        const norm = normalizeShortcutsPayload(data);
        sharedState = { favourites: norm.favourites, recents: norm.recents, loaded: true };
        notifyAll();
      }
    } catch {
      // Non-fatal
    }
  }, []);

  return {
    favourites: state.favourites,
    recents: state.recents,
    loaded: state.loaded,
    isFavourite,
    toggleFavourite,
    recordRecents,
  };
}
