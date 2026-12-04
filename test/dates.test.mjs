// Dates: la data d'avui i el "seam" que permet congelar-la a les proves E2E.

import test from 'node:test';
import assert from 'node:assert/strict';
import { todayISO, toISO } from '../js/core/dates.js';

test('todayISO és la data real del sistema (ISO)', () => {
  const real = toISO(new Date());
  assert.match(todayISO(), /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(todayISO(), real, 'sense clau forçada, és avui');
});

test("la clau 'glp1.today' força la data (ús de les proves E2E)", () => {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => store.set(k, String(v)),
        removeItem: (k) => store.delete(k),
      },
    });
  } catch {
    test.skip('localStorage no es pot substituir en aquest entorn');
    return;
  }

  try {
    store.set('glp1.today', '2026-11-27');
    assert.equal(todayISO(), '2026-11-27', 'la clau força la data');

    store.set('glp1.today', 'no-és-una-data');
    assert.equal(todayISO(), toISO(new Date()), 'un valor invàlid s\'ignora i torna la data real');

    store.delete('glp1.today');
    assert.equal(todayISO(), toISO(new Date()), 'sense clau, data real');
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
});
