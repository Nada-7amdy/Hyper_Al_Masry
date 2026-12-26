/** Facts about the shop that customers see. Leave a value empty until the owner confirms it: empty values are not shown. */
export const STORE = {
  name: 'هايبر المصري',
  /** Shown as the "call the shop" button, e.g. '01012345678'. */
  phone: '01016030672',
  address: 'قرية الرهاوي، مركز منشأة القناطر، الجيزة',
  governorate: 'الجيزة',
  mapsUrl: 'https://maps.app.goo.gl/SumAB4XQaYw9fo7H8'
};

export const DELIVERY = {
  fee: 15,
  freeFrom: 150
};

export const deliveryFeeFor = (subtotal: number): number => (subtotal >= DELIVERY.freeFrom ? 0 : DELIVERY.fee);
