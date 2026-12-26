/** Facts about the shop that customers see. Leave a value empty until the owner confirms it: empty values are not shown. */
export const STORE = {
  name: 'هايبر المصري',
  /** Shown as the "call the shop" button, e.g. '01012345678'. */
  phone: ''
};

export const DELIVERY = {
  fee: 15,
  freeFrom: 150
};

export const deliveryFeeFor = (subtotal: number): number => (subtotal >= DELIVERY.freeFrom ? 0 : DELIVERY.fee);
