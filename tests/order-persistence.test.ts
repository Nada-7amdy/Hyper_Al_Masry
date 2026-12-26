import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ActiveOrder } from '../types';

const { setDoc } = vi.hoisted(() => ({ setDoc: vi.fn() }));

vi.mock('../services/firebase', () => ({ db: {}, auth: { currentUser: null } }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(),
  doc: (_db: unknown, col: string, id: string) => ({ path: `${col}/${id}` }),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  orderBy: vi.fn(),
  query: vi.fn(),
  serverTimestamp: () => 'SERVER_TIMESTAMP',
  setDoc,
  updateDoc: vi.fn()
}));

import { createLiveOrder, generateOrderId, mapDocToOrder } from '../services/ordersService';

// Same rule as the real SDK: any nested `undefined` rejects the whole document
const assertNoUndefined = (value: unknown, path = 'payload'): void => {
  if (value === undefined) throw new Error(`Unsupported field value: undefined (${path})`);
  if (value && typeof value === 'object') {
    Object.entries(value).forEach(([k, v]) => assertNoUndefined(v, `${path}.${k}`));
  }
};

const order = (): ActiveOrder => ({
  orderId: 'ORD-12345678-EG',
  customerName: 'كريم عبد العزيز',
  customerPhone: '01276759600',
  items: [
    { id: 'p1', name: 'زيت زيتون', price: 185, quantity: 2, selectedWeight: undefined },
    { id: 'p2', name: 'فراولة', price: 35, quantity: 1, selectedWeight: 0.5, isWeightBased: true }
  ],
  itemsCount: 3,
  total: 387.5,
  address: 'القاهرة، التجمع الخامس',
  addressDetails: {
    governorate: 'القاهرة', district: 'التجمع الخامس', street: 'التسعين',
    building: '45', floor: '3', apartment: '12', landmark: undefined
  },
  status: 'PREPARING',
  createdAt: '2026-12-26T10:00:00.000Z'
});

describe('createLiveOrder persistence', () => {
  let store: Record<string, string>;

  beforeEach(() => {
    store = {};
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; }
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    setDoc.mockReset();
    setDoc.mockImplementation(async (_ref, data) => assertNoUndefined(data));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('saves an order with no landmark and with per-piece items', async () => {
    const result = await createLiveOrder(order(), 'uid-1');

    expect(result).toEqual({ success: true, orderId: 'ORD-12345678-EG' });
    expect(setDoc).toHaveBeenCalledTimes(1);
    const [ref, payload] = setDoc.mock.calls[0];
    expect(ref.path).toBe('orders/ORD-12345678-EG');
    expect(payload.userId).toBe('uid-1');
    expect(payload.addressDetails).not.toHaveProperty('landmark');
    expect(payload.items[0]).not.toHaveProperty('selectedWeight');
    expect(payload.items[1].selectedWeight).toBe(0.5);
  });

  it('reports failure and caches nothing when Firestore rejects the order', async () => {
    setDoc.mockRejectedValue(Object.assign(new Error('denied'), { code: 'permission-denied' }));

    const result = await createLiveOrder(order());

    expect(result.success).toBe(false);
    expect(result.error).toBe('permission-denied');
    expect(store).toEqual({});
  });

  it('refuses an order with no items', async () => {
    const result = await createLiveOrder({ ...order(), items: [] });

    expect(result.success).toBe(false);
    expect(setDoc).not.toHaveBeenCalled();
  });

  it('gives the admin the items back, including orders saved with a null weight', () => {
    const mapped = mapDocToOrder('doc-1', {
      ...order(),
      items: [{ id: 'p1', name: 'زيت زيتون', price: 185, quantity: 2, selectedWeight: null }]
    });

    expect(mapped.items).toEqual([
      { id: 'p1', name: 'زيت زيتون', price: 185, quantity: 2, isWeightBased: false }
    ]);
  });

  it('generates order ids in the store format that do not repeat', () => {
    const ids = Array.from({ length: 200 }, generateOrderId);
    ids.forEach(id => expect(id).toMatch(/^ORD-\d{8}-EG$/));
    expect(new Set(ids).size).toBeGreaterThan(198);
  });
});
