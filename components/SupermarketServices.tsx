import React, { useState } from 'react';
import { ChevronDown, HelpCircle, MapPin, Phone, Store, Truck } from 'lucide-react';
import { DELIVERY, STORE } from '../config/store';

const egp = (amount: number) => `${amount.toLocaleString('ar-EG')} ج.م`;

/** Shop facts and common questions. Everything here must match what the shop really does. */
const FAQS = [
  {
    question: 'رسوم التوصيل كام؟',
    answer: `التوصيل بـ ${egp(DELIVERY.fee)}، ومجاني للطلبات من ${egp(DELIVERY.freeFrom)}.`
  },
  {
    question: 'أدفع إزاي؟',
    answer: 'الدفع عند الاستلام. بتختار طريقة الدفع وانت بتأكد الطلب.'
  },
  {
    question: 'أعرف طلبي وصل لفين؟',
    answer: 'افتح صفحة "تتبع" وهتلاقي حالة الطلب. بتتحدث لوحدها لما المحل يغيّرها.'
  },
  {
    question: 'لو السعر اتغير وأنا بطلب؟',
    answer: 'بنراجع السلة على الأسعار الحالية قبل تأكيد الطلب، ولو في سعر اتغير أو صنف خلص هيظهرلك الأول.'
  }
];

export const SupermarketServices: React.FC = () => {
  const [openIndex, setOpenIndex] = useState<number | null>(0);
  const card = 'bg-white dark:bg-[#0f1012] border border-slate-200/60 dark:border-white/5 p-6 rounded-3xl space-y-3';

  return (
    <div className="space-y-10 py-4 text-right font-cairo" dir="rtl">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className={card}>
          <Store size={24} className="text-[#19C37D]" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">{STORE.name}</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">{STORE.address}</p>
          <p className="text-sm text-slate-600 dark:text-slate-400">مواعيد العمل: {STORE.hours}</p>
          <div className="flex flex-wrap gap-2">
            <a
              href={STORE.mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl bg-[#19C37D] text-black"
            >
              <MapPin size={14} />
              <span>افتح على خرائط جوجل</span>
            </a>
            {STORE.phone && (
              <a
                href={`tel:${STORE.phone}`}
                className="inline-flex items-center gap-1.5 text-xs font-bold px-4 py-2.5 rounded-xl border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200"
              >
                <Phone size={14} />
                <span dir="ltr">{STORE.phone}</span>
              </a>
            )}
          </div>
        </div>
        <div className={card}>
          <Truck size={24} className="text-[#19C37D]" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">التوصيل</h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {egp(DELIVERY.fee)}، ومجاني للطلبات من {egp(DELIVERY.freeFrom)}.
          </p>
        </div>
      </div>

      <div>
        <div className="flex items-center gap-2 mb-4">
          <HelpCircle className="text-[#19C37D]" size={20} />
          <h3 className="text-xl font-bold text-slate-800 dark:text-white">أسئلة شائعة</h3>
        </div>
        <div className="space-y-3">
          {FAQS.map((faq, index) => {
            const isOpen = openIndex === index;
            return (
              <div key={faq.question} className="border border-slate-200/50 dark:border-white/5 bg-white dark:bg-[#0c0d0f] rounded-2xl">
                <button
                  onClick={() => setOpenIndex(isOpen ? null : index)}
                  aria-expanded={isOpen}
                  className="w-full p-4 flex justify-between items-center gap-4 text-right text-sm font-bold text-slate-800 dark:text-slate-200"
                >
                  <span>{faq.question}</span>
                  <ChevronDown size={16} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <p className="px-4 pb-4 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">{faq.answer}</p>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
