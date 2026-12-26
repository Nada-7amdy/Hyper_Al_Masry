import { ActiveOrder } from '../types';
import { amountOf } from './stock';

interface ReportInvoice {
  total: number;
  paymentMethod: 'cash' | 'card' | 'wallet';
  status: 'synced' | 'local_pending' | 'voided';
  items: { id: string; name: string; price: number; quantity: number; weight?: number; isWeightBased?: boolean }[];
}

export interface TopItem {
  id: string;
  name: string;
  amount: number;
  revenue: number;
  isWeightBased: boolean;
}

export interface SalesReport {
  shopSales: number;
  shopCount: number;
  onlineSales: number;
  onlineCount: number;
  openOrders: number;
  totalSales: number;
  averageSale: number;
  /** Shares of the money received, in whole percent. All zero when nothing was sold yet. */
  cashPercent: number;
  cardPercent: number;
  walletPercent: number;
  topItems: TopItem[];
}

const sum = (values: number[]): number => values.reduce((a, b) => a + b, 0);

/** Totals from shop invoices and delivered online orders. An order that is not delivered yet is not a sale. */
export const buildSalesReport = (
  invoices: ReportInvoice[],
  orders: ActiveOrder[],
  topCount = 5
): SalesReport => {
  const sales = invoices.filter(inv => inv.status !== 'voided');
  const delivered = orders.filter(o => o.status === 'DELIVERED');

  const shopSales = sum(sales.map(inv => inv.total));
  const onlineSales = sum(delivered.map(o => o.total));
  const totalSales = shopSales + onlineSales;
  const count = sales.length + delivered.length;

  const card = sum(sales.filter(i => i.paymentMethod === 'card').map(i => i.total))
    + sum(delivered.filter(o => o.paymentMethod === 'CARD_ON_DELIVERY').map(o => o.total));
  const wallet = sum(sales.filter(i => i.paymentMethod === 'wallet').map(i => i.total));
  const percent = (value: number) => (totalSales > 0 ? Math.round((value / totalSales) * 100) : 0);
  const cardPercent = percent(card);
  const walletPercent = percent(wallet);

  const items = new Map<string, TopItem>();
  const add = (id: string, name: string, price: number, amount: number, isWeightBased: boolean) => {
    const entry = items.get(id) ?? { id, name, amount: 0, revenue: 0, isWeightBased };
    entry.amount = Number((entry.amount + amount).toFixed(3));
    entry.revenue += price * amount;
    items.set(id, entry);
  };
  sales.forEach(inv => inv.items.forEach(i =>
    add(i.id, i.name, i.price, i.isWeightBased && i.weight ? i.weight : i.quantity, Boolean(i.isWeightBased))));
  delivered.forEach(o => (o.items ?? []).forEach(i =>
    add(i.id, i.name, i.price, amountOf(i), Boolean(i.isWeightBased))));

  return {
    shopSales,
    shopCount: sales.length,
    onlineSales,
    onlineCount: delivered.length,
    openOrders: orders.filter(o => o.status !== 'DELIVERED' && o.status !== 'CANCELLED').length,
    totalSales,
    averageSale: count > 0 ? totalSales / count : 0,
    // Cash takes the rounding remainder, so the three shares always add up to 100
    cashPercent: totalSales > 0 ? 100 - cardPercent - walletPercent : 0,
    cardPercent,
    walletPercent,
    topItems: [...items.values()].sort((a, b) => b.revenue - a.revenue).slice(0, topCount)
  };
};
