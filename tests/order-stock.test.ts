import { describe, it, expect, beforeEach, vi } from 'vitest';

const { store, setDoc } = vi.hoisted(() => ({
  store: {} as Record<string, Record<string, any>>,
  setDoc: vi.fn()
}));

vi.mock('../services/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: (_db: unknown, col: string, id: string) => ({ id, path: `${col}/${id}` }),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  serverTimestamp: () => 'NOW',
  setDoc,
  runTransaction: async (_db: unknown, run: (tx: unknown) => Promise<void>) => {
    const writes: [string, object][] = [];
    await run({
      get: async (ref: { id: string; path: string }) => {
        if (writes.length > 0) throw new Error('Firestore transactions require all reads before all writes');
        return { id: ref.id, exists: () => ref.path in store, data: () => store[ref.path] };
      },
      update: (ref: { path: string }, data: object) => { writes.push([ref.path, data]); }
    });
    writes.forEach(([path, data]) => Object.assign(store[path], data));
  }
}));

import { updateLiveOrderStatus } from '../services/ordersService';

describe('stock follows the order status', () => {
  beforeEach(() => {
    Object.keys(store).forEach(k => delete store[k]);
    Object.assign(store, {
      'products/rice': { stock: 10 },
      'products/tomato': { stock: 3 },
      'products/bread': { stock: 0, trackStock: false },
      'orders/o1': {
        status: 'PREPARING',
        items: [
          { id: 'rice', name: 'أرز', price: 35, quantity: 2 },
          { id: 'tomato', name: 'طماطم', price: 20, quantity: 1, isWeightBased: true, selectedWeight: 1.25 },
          { id: 'bread', name: 'عيش', price: 5, quantity: 4 },
          { id: 'deleted', name: 'صنف محذوف', price: 5, quantity: 1 }
        ]
      }
    });
    setDoc.mockReset();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('takes the items out of the stock once', async () => {
    expect(await updateLiveOrderStatus('o1', 'READY_FOR_DISPATCH')).toEqual({ success: true, shortages: [] });
    await updateLiveOrderStatus('o1', 'OUT_FOR_DELIVERY');
    await updateLiveOrderStatus('o1', 'DELIVERED');
    expect(store['products/rice'].stock).toBe(8);
    expect(store['products/tomato'].stock).toBe(1.75);
    expect(store['products/bread'].stock).toBe(0);
    expect(store['orders/o1'].deliveredAt).toBeTruthy();
  });

  it('returns the same amounts when the order is cancelled, and can take them again', async () => {
    store['products/rice'].stock = 1;
    const { shortages } = await updateLiveOrderStatus('o1', 'READY_FOR_DISPATCH');
    expect(shortages).toEqual(['أرز']);
    expect(store['products/rice'].stock).toBe(0);
    await updateLiveOrderStatus('o1', 'CANCELLED');
    await updateLiveOrderStatus('o1', 'CANCELLED');
    expect(store['products/rice'].stock).toBe(1);
    expect(store['products/tomato'].stock).toBe(3);
    await updateLiveOrderStatus('o1', 'DELIVERED');
    expect(store['products/tomato'].stock).toBe(1.75);
  });

  it('does not touch the stock when an order is cancelled before it was ready', async () => {
    await updateLiveOrderStatus('o1', 'CANCELLED');
    expect(store['products/rice'].stock).toBe(10);
  });

  it('reports a failure instead of claiming that the status changed', async () => {
    expect((await updateLiveOrderStatus('missing', 'DELIVERED')).success).toBe(false);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('still succeeds when the public status copy is refused', async () => {
    setDoc.mockRejectedValue(new Error('permission-denied'));
    expect((await updateLiveOrderStatus('o1', 'DELIVERED')).success).toBe(true);
  });
});
