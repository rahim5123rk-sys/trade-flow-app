import AsyncStorage from '@react-native-async-storage/async-storage';
import {useCallback, useEffect, useState} from 'react';

/**
 * How densely the documents list is drawn.
 *
 * The full card devotes two lines plus a divider and a footer row to each
 * document, which is readable but means only four or five fit on screen. An
 * engineer looking for one certificate among a few hundred spends the whole
 * time scrolling. These give that back:
 *
 *  - card    the original: address, customer, reference, date, due date
 *  - compact one row, roughly half the height: address, reference, badge, date
 *  - list    densest: address and date only, for scanning a long history
 *
 * The choice is remembered, because it is a working preference rather than a
 * per-visit decision.
 */
export type DocumentDensity = 'card' | 'compact' | 'list';

const STORAGE_KEY = 'documents_density_v1';
const ORDER: DocumentDensity[] = ['card', 'compact', 'list'];

export const DENSITY_META: Record<DocumentDensity, {label: string; icon: string}> = {
  card: {label: 'Cards', icon: 'albums-outline'},
  compact: {label: 'Compact', icon: 'reorder-four-outline'},
  list: {label: 'List', icon: 'list-outline'},
};

function isDensity(value: unknown): value is DocumentDensity {
  return typeof value === 'string' && (ORDER as string[]).includes(value);
}

export function useDocumentDensity() {
  const [density, setDensity] = useState<DocumentDensity>('card');

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(STORAGE_KEY)
      .then((stored) => {
        if (!cancelled && isDensity(stored)) setDensity(stored);
      })
      // A missing or unreadable preference just means the default.
      .catch(() => { });
    return () => {cancelled = true;};
  }, []);

  const chooseDensity = useCallback((next: DocumentDensity) => {
    setDensity(next);
    AsyncStorage.setItem(STORAGE_KEY, next).catch(() => { });
  }, []);

  /** Step to the next density. One button is all the header row has space for. */
  const cycleDensity = useCallback(() => {
    setDensity((current) => {
      const next = ORDER[(ORDER.indexOf(current) + 1) % ORDER.length];
      AsyncStorage.setItem(STORAGE_KEY, next).catch(() => { });
      return next;
    });
  }, []);

  return {density, chooseDensity, cycleDensity, meta: DENSITY_META[density]};
}
