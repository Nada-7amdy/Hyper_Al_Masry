import { describe, it, expect } from 'vitest';
import { ActiveOrder } from '../types';
import { buildSalesReport } from '../utils/salesReport';

const order = (over: Partial<ActiveOrder>): ActiveOrder => ({
  orderId: 'ORD-1', itemsCount: 1, total: 100, address: 'x', status: 'DELIVERED', createdAt: '', paymentMethod: 'CASH_ON_DELIVERY',
  items: [{ id: 'sugar', name: 'سكر', price: 35, quantity: 2 }], ...over
});
const invoice = {
  total: 50, paymentMethod: 'card' as const, status: 'synced' as const,
  items: [{ id: 'tomato', name: 'طماطم', price: 20, quantity: 1, weight: 2.5, isWeightBased: true }]
};

describe('buildSalesReport', () => {
  it('shows zeros, not sample figures, before the first sale', () => {
    expect(buildSalesReport([], [])).toMatchObject({
      totalSales: 0, averageSale: 0, cashPercent: 0, cardPercent: 0, walletPercent: 0, topItems: []
    });
  });

  it('adds shop invoices and delivered online orders', () => {
    const report = buildSalesReport([invoice], [order({})]);
    expect(report).toMatchObject({
      shopSales: 50, onlineSales: 100, totalSales: 150, averageSale: 75, cashPercent: 67, cardPercent: 33
    });
    expect(report.topItems.map(i => [i.id, i.amount, i.revenue])).toEqual([['sugar', 2, 70], ['tomato', 2.5, 50]]);
  });

  it('leaves out voided invoices and orders that are open or cancelled', () => {
    const report = buildSalesReport(
      [{ ...invoice, status: 'voided' }],
      [order({ status: 'PREPARING' }), order({ status: 'CANCELLED' })]
    );
    expect(report).toMatchObject({ totalSales: 0, openOrders: 1, topItems: [] });
  });
});
