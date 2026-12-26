/**
 * Hyper Al Masri - Cloud Firestore Orders Service
 * Manages customer order creation, real-time admin order dispatch monitoring,
 * and live order status tracking.
 */
import { 
  collection, 
  doc, 
  setDoc, 
  onSnapshot, 
  runTransaction,
  serverTimestamp,
  query
} from 'firebase/firestore';
import { db } from './firebase';
import { ActiveOrder, ORDER_STATUS_LABELS, OrderItem, OrderLifecycleStatus } from '../types';
import { amountOf, tracksStock } from '../utils/stock';

const ORDERS_COLLECTION = 'orders';
const PRODUCTS_COLLECTION = 'products';
/** Public copy of each order's status, with no customer data, so that guests can follow their order. */
const ORDER_STATUS_COLLECTION = 'orderStatus';
const LOCAL_ORDERS_CACHE_KEY = 'almasri_customer_orders_history';

/**
 * Generates the order number, which is also the Firestore document id.
 * It must not repeat: writing to an id that already exists is an update, which the rules deny to customers.
 */
export const generateOrderId = (): string => {
  const [n] = crypto.getRandomValues(new Uint32Array(1));
  return `ORD-${String(n % 100_000_000).padStart(8, '0')}-EG`;
};

const toOrderItem = (item: any): OrderItem => ({
  id: String(item?.id || 'item'),
  name: String(item?.name || 'منتج'),
  price: Number(item?.price) || 0,
  quantity: Number(item?.quantity) || 1,
  isWeightBased: Boolean(item?.isWeightBased),
  // Firestore rejects a whole document that contains `undefined`, so leave the key out
  ...(item?.selectedWeight != null ? { selectedWeight: Number(item.selectedWeight) } : {})
});

/**
 * Normalizes a Firestore order document into a clean ActiveOrder object
 */
export const mapDocToOrder = (docId: string, data: any): ActiveOrder & { docId: string } => {
  return {
    docId,
    orderId: data.orderId || docId,
    customerName: data.customerName || 'عميل هايبر المصري',
    customerPhone: data.customerPhone || '',
    items: Array.isArray(data.items) ? data.items.map(toOrderItem) : [],
    itemsCount: typeof data.itemsCount === 'number' ? data.itemsCount : (Array.isArray(data.items) ? data.items.length : 1),
    total: typeof data.total === 'number' ? data.total : 0,
    subtotal: data.subtotal,
    deliveryFee: data.deliveryFee,
    address: data.address || '',
    addressDetails: data.addressDetails,
    paymentMethod: data.paymentMethod || 'CASH_ON_DELIVERY',
    status: (data.status as OrderLifecycleStatus) || 'PREPARING',
    createdAt: data.timestamp?.toDate ? data.timestamp.toDate().toISOString() : (data.createdAt || new Date().toISOString()),
    deliveredAt: data.deliveredAt,
    hasFeedback: Boolean(data.hasFeedback),
    isSimulatedDemo: Boolean(data.isSimulatedDemo)
  };
};

/**
 * Creates and stores a new customer order in Firestore /orders/{orderId}.
 * Strictly complies with firestore.rules requirements:
 * - incoming().orderId is string <= 64
 * - incoming().total is number >= 0
 * - incoming().items is list
 * - incoming().address is string <= 500
 *
 * Resolves with success only after the server has accepted the order. While the
 * device is offline the write stays queued and this promise stays pending.
 */
export const createLiveOrder = async (
  order: ActiveOrder, 
  userId?: string | null
): Promise<{ success: boolean; orderId: string; error?: string }> => {
  const cleanOrderId = order.orderId.slice(0, 64);
  const cleanAddress = (order.address || '').slice(0, 500);
  const cleanTotal = Math.max(0, Number(order.total) || 0);

  if (!order.items || order.items.length === 0) {
    return { success: false, orderId: cleanOrderId, error: 'EMPTY_ORDER' };
  }
  const cleanItems = order.items.map(toOrderItem);
  // Optional address fields (e.g. landmark) may be undefined, which Firestore rejects
  const cleanAddressDetails = order.addressDetails
    ? Object.fromEntries(Object.entries(order.addressDetails).filter(([, value]) => value !== undefined))
    : null;

  const payload: any = {
    orderId: cleanOrderId,
    customerName: (order.customerName || 'عميل هايبر المصري').trim().slice(0, 150),
    customerPhone: (order.customerPhone || '').trim().slice(0, 30),
    items: cleanItems,
    itemsCount: order.itemsCount || cleanItems.length,
    total: cleanTotal,
    subtotal: order.subtotal || cleanTotal,
    deliveryFee: order.deliveryFee || 0,
    address: cleanAddress,
    addressDetails: cleanAddressDetails,
    paymentMethod: order.paymentMethod || 'CASH_ON_DELIVERY',
    status: 'PREPARING',
    createdAt: order.createdAt || new Date().toISOString(),
    timestamp: serverTimestamp(),
    userId: userId || null,
    isSimulatedDemo: false
  };

  // 1. Persist in Cloud Firestore
  try {
    await setDoc(doc(db, ORDERS_COLLECTION, cleanOrderId), payload);
  } catch (err: any) {
    console.error(`Firestore save failed for order ${cleanOrderId}:`, err);
    return { success: false, orderId: cleanOrderId, error: err?.code || err?.message || 'UNKNOWN' };
  }

  // 2. Cache locally only once the order is really registered
  try {
    const existingStr = localStorage.getItem(LOCAL_ORDERS_CACHE_KEY);
    const existing: ActiveOrder[] = existingStr ? JSON.parse(existingStr) : [];
    existing.unshift({ ...order, orderId: cleanOrderId });
    localStorage.setItem(LOCAL_ORDERS_CACHE_KEY, JSON.stringify(existing.slice(0, 50)));
  } catch (err) {
    console.warn("Could not cache order locally:", err);
  }

  return { success: true, orderId: cleanOrderId };
};

/**
 * Subscribes to all orders in Firestore for the Admin Dashboard.
 * Delivers real-time updates whenever a new order is placed or updated.
 */
export const subscribeToAdminOrders = (
  onUpdate: (orders: (ActiveOrder & { docId: string })[]) => void,
  onError?: (err: Error) => void
): (() => void) => {
  try {
    const ordersQuery = query(collection(db, ORDERS_COLLECTION));
    const unsubscribe = onSnapshot(
      ordersQuery,
      (snapshot) => {
        const liveOrders = snapshot.docs.map(d => mapDocToOrder(d.id, d.data()));
        // Sort newest first
        liveOrders.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
        onUpdate(liveOrders);
      },
      (error) => {
        console.warn("Firestore onSnapshot error on /orders:", error);
        if (onError) onError(error);
        // Fallback to local storage cache
        try {
          const cached = JSON.parse(localStorage.getItem(LOCAL_ORDERS_CACHE_KEY) || '[]');
          onUpdate(cached.map((o: any) => ({ ...o, docId: o.orderId })));
        } catch {
          onUpdate([]);
        }
      }
    );

    return unsubscribe;
  } catch (err: any) {
    console.warn("Failed to subscribe to admin orders:", err);
    if (onError) onError(err);
    return () => {};
  }
};

/** From these statuses on, the goods have left the shelf. */
const STATUSES_WITH_GOODS_TAKEN: OrderLifecycleStatus[] = ['READY_FOR_DISPATCH', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const round = (value: number): number => Number(value.toFixed(3));

/**
 * Updates an order's status and keeps the stock in step with it: the items leave the stock once,
 * when the order is ready, and exactly the same amounts return if it is cancelled later.
 * Customers cannot write to /products, so this happens on the admin's side.
 * `shortages` names the items whose recorded stock was smaller than the order.
 */
export const updateLiveOrderStatus = async (
  orderId: string, 
  status: OrderLifecycleStatus
): Promise<{ success: boolean; shortages: string[] }> => {
  let shortages: string[] = [];
  try {
    await runTransaction(db, async (tx) => {
      shortages = []; // The SDK may run this function again
      const orderRef = doc(db, ORDERS_COLLECTION, orderId);
      const orderSnap = await tx.get(orderRef);
      if (!orderSnap.exists()) throw new Error('ORDER_NOT_FOUND');
      const data = orderSnap.data();

      const updates: Record<string, unknown> = { status, updatedAt: serverTimestamp() };
      if (status === 'DELIVERED') updates.deliveredAt = new Date().toISOString();

      const taken: Record<string, number> | null = data.stockTaken ?? null;
      const takeNow = !taken && STATUSES_WITH_GOODS_TAKEN.includes(status);
      const returnNow = taken !== null && status === 'CANCELLED';

      const wanted = new Map<string, { amount: number; name: string }>();
      if (takeNow) {
        mapDocToOrder(orderSnap.id, data).items?.forEach(item => {
          const amount = (wanted.get(item.id)?.amount ?? 0) + amountOf(item);
          wanted.set(item.id, { amount, name: item.name });
        });
      } else if (returnNow) {
        Object.entries(taken).forEach(([id, amount]) => wanted.set(id, { amount, name: id }));
      }

      // Firestore needs every read of a transaction before its first write
      const products = await Promise.all([...wanted].map(async ([id, line]) => {
        const ref = doc(db, PRODUCTS_COLLECTION, id);
        return { id, ref, line, snap: await tx.get(ref) };
      }));

      const takenNow: Record<string, number> = {};
      for (const { id, ref, line, snap } of products) {
        if (!snap.exists()) continue; // Deleted from the catalogue after the order
        const product = snap.data() as { stock: number; trackStock?: boolean };
        if (!tracksStock(product)) continue;
        const stock = Number(product.stock) || 0;
        if (takeNow) {
          if (stock < line.amount) shortages.push(line.name);
          takenNow[id] = round(Math.min(Math.max(stock, 0), line.amount));
          tx.update(ref, { stock: round(stock - takenNow[id]), updatedAt: serverTimestamp() });
        } else {
          tx.update(ref, { stock: round(stock + line.amount), updatedAt: serverTimestamp() });
        }
      }
      if (takeNow) updates.stockTaken = takenNow;
      if (returnNow) updates.stockTaken = null;

      tx.update(orderRef, updates);
    });
  } catch (err) {
    console.error(`Failed to update order ${orderId} in Firestore:`, err);
    return { success: false, shortages: [] };
  }

  // Not part of the transaction: until the matching firestore.rules are published this write is
  // refused, and that must not stop the shop from working on its orders.
  try {
    await setDoc(doc(db, ORDER_STATUS_COLLECTION, orderId), { status, updatedAt: serverTimestamp() });
  } catch (err) {
    console.warn(`Could not publish the status of order ${orderId} for guests:`, err);
  }

  return { success: true, shortages };
};

const isOrderStatus = (value: unknown): value is OrderLifecycleStatus =>
  typeof value === 'string' && Object.hasOwn(ORDER_STATUS_LABELS, value);

/**
 * Follows one order for its customer. The signed-in owner can read the order itself; for a guest that is
 * refused, and the public status copy is used instead. `onUnavailable` runs when neither can be read.
 */
export const subscribeToCustomerOrderLive = (
  orderId: string,
  onUpdate: (update: Partial<ActiveOrder>) => void,
  onUnavailable?: () => void
): (() => void) => {
  let stopStatus = () => {};
  const stopOrder = onSnapshot(
    doc(db, ORDERS_COLLECTION, orderId),
    (snap) => {
      if (!snap.exists()) return;
      const { status, deliveredAt } = mapDocToOrder(snap.id, snap.data());
      onUpdate({ status, deliveredAt });
    },
    () => {
      stopStatus = onSnapshot(
        doc(db, ORDER_STATUS_COLLECTION, orderId),
        (snap) => {
          // No document until the shop changes the status for the first time
          const status = snap.exists() ? snap.data().status : null;
          if (isOrderStatus(status)) onUpdate({ status });
        },
        () => onUnavailable?.()
      );
    }
  );
  return () => {
    stopOrder();
    stopStatus();
  };
};
