import { describe, it, expect } from 'vitest';
import { CartItem, Product } from '../types';
import { isInStock, isLowStock, maxOrderable, reviewCart } from '../utils/stock';

const product = (over: Partial<Product> = {}): Product => ({
  id: 'p1', name: 'سكر', category: 'بقالة ومؤن', price: 35, image: '', description: '', rating: 5, stock: 10, ...over
});
const line = (over: Partial<CartItem> = {}): CartItem => ({ ...product(), quantity: 2, ...over });

describe('stock availability', () => {
  it('uses the counted stock by default', () => {
    expect(maxOrderable(product())).toBe(10);
    expect(isInStock(product({ stock: 0 }))).toBe(false);
    expect(isLowStock(product({ stock: 3 }))).toBe(true);
  });

  it('ignores the stock number when the shop does not count the item', () => {
    const uncounted = product({ stock: 0, trackStock: false });
    expect(maxOrderable(uncounted)).toBe(Infinity);
    expect(isLowStock(uncounted)).toBe(false);
  });

  it('never sells an item the shop switched off', () => {
    expect(isInStock(product({ isAvailable: false }))).toBe(false);
    expect(isInStock(product({ isAvailable: false, trackStock: false }))).toBe(false);
  });
});

describe('reviewCart', () => {
  it('reports nothing when the cart is up to date', () => {
    const { cart, changes } = reviewCart([line()], [product()]);
    expect(changes).toEqual([]);
    expect(cart[0].quantity).toBe(2);
  });

  it('charges the current price, not the one saved in the cart', () => {
    const { cart, changes } = reviewCart([line({ price: 20 })], [product()]);
    expect(cart[0].price).toBe(35);
    expect(changes).toHaveLength(1);
  });

  it('removes items that ran out or left the catalogue', () => {
    const { cart, changes } = reviewCart([line(), line({ id: 'gone' })], [product({ stock: 0 })]);
    expect(cart).toEqual([]);
    expect(changes).toHaveLength(2);
  });

  it('reduces the amount to what is left', () => {
    expect(reviewCart([line({ quantity: 5 })], [product({ stock: 3 })]).cart[0].quantity).toBe(3);
    const tomatoes = product({ isWeightBased: true, stock: 1.5 });
    const { cart } = reviewCart([line({ isWeightBased: true, quantity: 1, selectedWeight: 2 })], [tomatoes]);
    expect(cart[0].selectedWeight).toBe(1.5);
  });

  it('starts again from one unit when an item changes between kilos and pieces', () => {
    const { cart } = reviewCart([line({ isWeightBased: true, quantity: 1, selectedWeight: 4 })], [product()]);
    expect(cart[0]).toMatchObject({ quantity: 1, selectedWeight: undefined });
  });
});
