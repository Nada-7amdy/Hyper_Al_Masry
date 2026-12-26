import { CartItem, Product } from '../types';

export const LOW_STOCK_LIMIT = 5;

type StockFields = Pick<Product, 'stock' | 'trackStock' | 'isAvailable'>;
type AmountFields = Pick<CartItem, 'quantity' | 'selectedWeight' | 'isWeightBased'>;

/** A shop that does not count its shelves can turn counting off and only mark items available or not. */
export const tracksStock = (p: StockFields): boolean => p.trackStock !== false;

/** The most that can be ordered now: kilos for items sold by weight, pieces otherwise. */
export const maxOrderable = (p: StockFields): number => {
  if (p.isAvailable === false) return 0;
  return tracksStock(p) ? Math.max(0, Number(p.stock) || 0) : Infinity;
};

export const isInStock = (p: StockFields): boolean => maxOrderable(p) > 0;

export const isLowStock = (p: StockFields): boolean =>
  p.isAvailable !== false && tracksStock(p) && p.stock <= LOW_STOCK_LIMIT;

/** Kilos for items sold by weight, pieces otherwise. */
export const amountOf = (item: AmountFields): number =>
  item.isWeightBased ? (item.selectedWeight ?? 1) : item.quantity;

export interface CartReview {
  /** The cart with today's names and prices, without items that can't be ordered. */
  cart: CartItem[];
  /** What changed, in words for the customer. Empty when the cart was already right. */
  changes: string[];
}

/**
 * Compares a cart with the current catalogue. A cart can be days old, so its prices
 * and availability must be checked again before an order is placed.
 */
export const reviewCart = (cart: CartItem[], products: Product[]): CartReview => {
  const byId = new Map(products.map(p => [p.id, p]));
  const changes: string[] = [];
  const reviewed: CartItem[] = [];

  for (const item of cart) {
    const product = byId.get(item.id);
    if (!product || !isInStock(product)) {
      changes.push(`"${item.name}" غير متوفر حالياً وتم حذفه من السلة.`);
      continue;
    }

    const isWeightBased = Boolean(product.isWeightBased);
    const max = maxOrderable(product);
    const wanted = isWeightBased === Boolean(item.isWeightBased) ? amountOf(item) : 1;
    const amount = Math.min(wanted, isWeightBased ? max : Math.floor(max));
    if (amount <= 0) {
      changes.push(`"${item.name}" غير متوفر حالياً وتم حذفه من السلة.`);
      continue;
    }
    if (amount < wanted) {
      changes.push(`المتاح من "${product.name}" هو ${amount} ${isWeightBased ? 'كجم' : 'قطعة'} فقط.`);
    }
    if (product.price !== item.price) {
      changes.push(`سعر "${product.name}" أصبح ${product.price} ج.م بدلاً من ${item.price} ج.م.`);
    }

    reviewed.push({
      ...product,
      quantity: isWeightBased ? 1 : amount,
      selectedWeight: isWeightBased ? amount : undefined
    });
  }

  return { cart: reviewed, changes };
};
