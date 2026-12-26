import React, { useState, useEffect, memo } from 'react';
import { CheckCircle, Clock, Star, Send, Sparkles, Check, ShoppingBag, Phone, Info } from 'lucide-react';
import { ActiveOrder, OrderLifecycleStatus, ORDER_STATUS_LABELS } from '../types';
import { db } from '../services/firebase';
import { collection, addDoc } from 'firebase/firestore';
import { subscribeToCustomerOrderLive } from '../services/ordersService';
import { amountOf } from '../utils/stock';
import { STORE } from '../config/store';

export type { ActiveOrder };

const QUICK_TAGS = [
  "سريع جداً ⚡",
  "منتجات طازجة 🥬",
  "تغليف فاخر 🎁",
  "مندوب محترم 🤝",
  "دقة في الميزان ⚖️",
  "أسعار ممتازة 🏷️"
];

interface TrackingMapProps {
  activeOrder: ActiveOrder | null;
  onOrderUpdate: (update: Partial<ActiveOrder>) => void;
  onStartShopping: () => void;
}

export const TrackingMap = memo(({ activeOrder, onOrderUpdate, onStartShopping }: TrackingMapProps) => {
  // Demo orders were saved on customers' devices by earlier versions of this page
  if (!activeOrder || activeOrder.isSimulatedDemo) {
    return (
      <div className="py-24 text-center space-y-4" dir="rtl">
        <ShoppingBag size={40} className="mx-auto text-slate-300 dark:text-gray-600" />
        <h2 className="text-xl font-bold text-slate-800 dark:text-white">لا يوجد طلب لمتابعته</h2>
        <p className="text-sm text-slate-500 dark:text-gray-400">بعد تأكيد طلبك ستظهر حالته هنا.</p>
        <button
          onClick={onStartShopping}
          className="px-5 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-black text-sm font-bold rounded-xl cursor-pointer"
        >
          ابدأ التسوق
        </button>
      </div>
    );
  }
  return <OrderTracking key={activeOrder.orderId} activeOrder={activeOrder} onOrderUpdate={onOrderUpdate} />;
});

const OrderTracking = ({ activeOrder, onOrderUpdate }: { activeOrder: ActiveOrder; onOrderUpdate: TrackingMapProps['onOrderUpdate'] }) => {
  const [isLiveUnavailable, setIsLiveUnavailable] = useState(false);

  // Feedback State
  const [deliveryRating, setDeliveryRating] = useState<number>(5);
  const [deliveryHover, setDeliveryHover] = useState<number>(0);
  const [productRating, setProductRating] = useState<number>(5);
  const [productHover, setProductHover] = useState<number>(0);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [comment, setComment] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [submitError, setSubmitError] = useState('');

  useEffect(
    () => subscribeToCustomerOrderLive(activeOrder.orderId, onOrderUpdate, () => setIsLiveUnavailable(true)),
    [activeOrder.orderId]
  );

  const toggleTag = (tag: string) => {
    setSelectedTags(prev => 
      prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]
    );
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeOrder.status !== 'DELIVERED') return; // Enforce delivery before feedback
    if (activeOrder.hasFeedback) return; // Prevent duplicate submission

    setIsSubmitting(true);
    setSubmitError('');
    try {
      await addDoc(collection(db, "orderFeedback"), {
        orderId: activeOrder.orderId,
        deliveryRating,
        productRating,
        tags: selectedTags,
        comment: comment.trim(),
        createdAt: new Date().toISOString()
      });
      onOrderUpdate({ hasFeedback: true });
    } catch (err) {
      console.error("Could not save the feedback:", err);
      setSubmitError('تعذر إرسال تقييمك، حاول مرة أخرى.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentStepInfo = ORDER_STATUS_LABELS[activeOrder.status] || ORDER_STATUS_LABELS.PREPARING;
  const isDelivered = activeOrder.status === 'DELIVERED';
  const isCancelled = activeOrder.status === 'CANCELLED';
  const goldText = "text-transparent bg-clip-text bg-gradient-to-r from-emerald-400 to-teal-300";

  return (
    <div className="space-y-8 animate-in fade-in duration-700 text-right" dir="rtl">
      
      {isLiveUnavailable && !isDelivered && !isCancelled && (
        <div className="bg-amber-500/10 border border-amber-500/25 rounded-2xl p-4 flex items-center gap-3 text-xs text-slate-700 dark:text-slate-200">
          <Info size={18} className="text-amber-500 flex-shrink-0" />
          <p>طلبك مسجل، لكن تحديث حالته هنا غير متاح الآن. احتفظ برقم الطلب، وسنتواصل معك على رقم موبايلك.</p>
        </div>
      )}

      {/* Upper Grid: order steps and items */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 min-h-[560px]">
        {/* Status Panel */}
        <div className="lg:col-span-1 bg-white dark:bg-[#0d0d0d] rounded-[2rem] border border-slate-200 dark:border-white/10 p-8 flex flex-col justify-between shadow-md dark:shadow-none">
          <div>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-2xl sm:text-3xl font-serif text-slate-800 dark:text-white font-bold">
                طلب #{activeOrder.orderId}
              </h2>
              <span className={`px-3 py-1 text-xs font-bold rounded-full border ${isDelivered ? 'bg-green-500/10 text-green-500 border-green-500/20' : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'}`}>
                {currentStepInfo.label}
              </span>
            </div>

            {/* Order Brief Box */}
            <div className="bg-slate-50 dark:bg-white/[0.03] p-4 rounded-2xl border border-slate-150 dark:border-white/5 mb-6 space-y-2">
              {activeOrder.customerName && (
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400">اسم العميل:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200">{activeOrder.customerName}</span>
                </div>
              )}
              {activeOrder.customerPhone && (
                <div className="flex justify-between items-center text-xs">
                  <span className="text-slate-400">رقم التواصل:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{activeOrder.customerPhone}</span>
                </div>
              )}
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-400">عنوان التوصيل:</span>
                <span className="font-bold text-slate-700 dark:text-slate-200 truncate max-w-[200px]" title={activeOrder.address}>
                  {activeOrder.address}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs">
                <span className="text-slate-400">طريقة الدفع:</span>
                <span className="font-bold text-slate-700 dark:text-slate-300">
                  {activeOrder.paymentMethod === 'CARD_ON_DELIVERY' ? 'فيزا مع المندوب (POS)' : 'كاش عند الاستلام'}
                </span>
              </div>
              <div className="flex justify-between items-center text-xs border-t border-slate-100 dark:border-white/5 pt-1.5">
                <span className="text-slate-400">إجمالي الحساب:</span>
                <span className="font-mono font-bold text-emerald-500">{activeOrder.total.toLocaleString('ar-EG')} ج.م</span>
              </div>
            </div>

            {/* Complete Arabic Status Progression Steps */}
            <div className="space-y-6 relative">
              {!isCancelled && <div className="absolute right-[19px] top-2 bottom-2 w-[2px] bg-slate-100 dark:bg-white/5"></div>}
              
              {isCancelled ? (
                <p className="text-sm font-bold text-red-500">{currentStepInfo.description}</p>
              ) : [
                { statusKey: 'CONFIRMED' as OrderLifecycleStatus, title: 'تم استلام طلبك', desc: 'استلمنا طلبك وتم تسجيله', stepNum: 1 },
                { statusKey: 'PREPARING' as OrderLifecycleStatus, title: 'جاري تجهيز وتعبئة طلبك', desc: 'نجهز الأصناف الآن', stepNum: 2 },
                { statusKey: 'READY_FOR_DISPATCH' as OrderLifecycleStatus, title: 'طلبك جاهز للتوصيل', desc: 'تم تجهيز الطلب وتغليفه', stepNum: 3 },
                { statusKey: 'OUT_FOR_DELIVERY' as OrderLifecycleStatus, title: 'المندوب في الطريق إليك', desc: 'المندوب في طريقه لعنوانك', stepNum: 4 },
                { statusKey: 'DELIVERED' as OrderLifecycleStatus, title: 'تم توصيل طلبك بنجاح', desc: 'نتمنى لك تجربة ممتعة وصحة وعافية!', stepNum: 5 }
              ].map((stepItem) => {
                const stepOrder = ['CONFIRMED', 'PREPARING', 'READY_FOR_DISPATCH', 'OUT_FOR_DELIVERY', 'DELIVERED'];
                const currentIdx = stepOrder.indexOf(activeOrder.status);
                const stepIdx = stepOrder.indexOf(stepItem.statusKey);

                const isCompleted = currentIdx >= stepIdx;
                const isCurrent = activeOrder.status === stepItem.statusKey;
                
                return (
                  <div key={stepItem.statusKey} className={`relative flex gap-4 ${isCompleted ? 'opacity-100' : 'opacity-35'}`}>
                    <div className={`w-10 h-10 rounded-full border flex-shrink-0 flex items-center justify-center z-10 bg-white dark:bg-[#0d0d0d] transition-all duration-500 ${
                      isCompleted ? 'border-emerald-500 text-emerald-500 dark:border-emerald-400 dark:text-emerald-400' : 'border-slate-200 dark:border-white/10 text-slate-400 dark:text-gray-500'
                    }`}>
                      {isCompleted ? <CheckCircle size={18} /> : <span className="text-xs font-mono font-bold">{stepItem.stepNum}</span>}
                    </div>
                    <div className="pt-1 text-right flex-1">
                      <h4 className={`font-bold text-sm ${isCurrent ? goldText : 'text-slate-700 dark:text-gray-300'}`}>
                        {stepItem.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-gray-500 mt-0.5 leading-relaxed">
                        {isCurrent ? currentStepInfo.description : stepItem.desc}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {STORE.phone && (
            <a
              href={`tel:${STORE.phone}`}
              className="mt-6 flex items-center justify-center gap-2 py-3 rounded-xl bg-emerald-500 text-black text-sm font-bold"
            >
              <Phone size={16} />
              <span>اتصل بالمحل</span>
            </a>
          )}
        </div>

        <div className="lg:col-span-2 bg-white dark:bg-[#0d0d0d] rounded-[2rem] border border-slate-200 dark:border-white/10 p-8 shadow-md dark:shadow-none">
          <h3 className="text-lg font-bold text-slate-800 dark:text-white mb-4">أصناف الطلب</h3>
          <ul className="divide-y divide-slate-100 dark:divide-white/5">
            {(activeOrder.items ?? []).map(item => {
              const amount = amountOf(item);
              return (
                <li key={item.id} className="py-3 flex items-start justify-between gap-4 text-sm">
                  <div>
                    <p className="font-bold text-slate-800 dark:text-slate-100">{item.name}</p>
                    <p className="text-xs text-slate-500 dark:text-gray-400 mt-0.5">
                      {amount.toLocaleString('ar-EG')} {item.isWeightBased ? 'كجم' : 'قطعة'} × {item.price.toLocaleString('ar-EG')} ج.م
                    </p>
                  </div>
                  <span className="font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                    {(item.price * amount).toLocaleString('ar-EG')} ج.م
                  </span>
                </li>
              );
            })}
          </ul>
          <div className="border-t border-slate-200 dark:border-white/10 mt-2 pt-4 flex justify-between text-sm">
            <span className="text-slate-500 dark:text-gray-400">التوصيل</span>
            <span className="font-bold text-slate-800 dark:text-slate-100">
              {activeOrder.deliveryFee ? `${activeOrder.deliveryFee.toLocaleString('ar-EG')} ج.م` : 'مجاني'}
            </span>
          </div>
        </div>
      </div>

      {/* Post-Purchase Feedback Module (Gated strictly to DELIVERED orders - Issue 1) */}
      <div className="bg-white dark:bg-[#0d0d0d] rounded-[2rem] border border-slate-200 dark:border-white/10 p-6 md:p-8 shadow-md dark:shadow-none text-right">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4 border-b border-slate-100 dark:border-white/5 pb-6">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-row">
              <Sparkles size={18} className="text-emerald-500" />
              <h3 className="text-xl md:text-2xl font-serif font-bold text-slate-900 dark:text-white">
                تقييم الطلب وجودة الخدمة
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-gray-400">
              رأيك يصنع الفرق — ساعدنا على تقديم أعلى معايير الجودة والخدمة الفاخرة دائماً.
            </p>
          </div>
          <span className="text-xs font-mono px-3 py-1 rounded-full bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-400 border border-slate-200 dark:border-white/10">
            طلب #{activeOrder.orderId}
          </span>
        </div>

        {/* Feedback Gating Logic */}
        {isCancelled ? null : !isDelivered ? (
          /* Undelivered State Banner */
          <div className="my-8 p-8 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-center space-y-3">
            <Clock className="w-10 h-10 text-amber-500 mx-auto animate-pulse" />
            <h4 className="font-serif font-bold text-lg text-slate-900 dark:text-white">
              سيُتاح لك تقييم تجربتك بعد استلام طلبك بنجاح 🌟
            </h4>
            <p className="text-xs text-slate-500 dark:text-gray-400 max-w-md mx-auto leading-relaxed">
              حالة طلبك الآن (<span className="text-emerald-600 dark:text-emerald-400 font-bold">{currentStepInfo.label}</span>). سيتم فتح استمارة التقييم تلقائياً فور تأكيد تسليم الشحنة لضمان دقة رأيك في المنتجات والمندوب.
            </p>
          </div>
        ) : activeOrder.hasFeedback ? (
          /* Already Submitted Confirmation */
          <div className="py-12 flex flex-col items-center justify-center text-center space-y-4 animate-in fade-in zoom-in-95 duration-500">
            <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-500 flex items-center justify-center shadow-lg shadow-emerald-500/10">
              <Check size={32} />
            </div>
            <div className="space-y-2 max-w-md">
              <h4 className="text-2xl font-serif font-bold text-slate-900 dark:text-white">
                شكراً جزيلاً لتقييمك الراقي!
              </h4>
              <p className="text-sm text-slate-500 dark:text-gray-400 leading-relaxed">
                تم تسجيل ملاحظاتك. نسعد دائماً بخدمتكم في هايبر المصري.
              </p>
            </div>
          </div>
        ) : (
          /* Active Rating Form when Delivered */
          <form onSubmit={handleSubmitFeedback} className="mt-8 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Rating 1: Delivery Experience */}
              <div className="bg-slate-50 dark:bg-white/[0.02] p-5 rounded-2xl border border-slate-150 dark:border-white/5 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    🛵 تقييم التوصيل وسرعة المندوب
                  </label>
                  <span className="text-xs font-mono font-bold text-emerald-500 dark:text-emerald-400">
                    {deliveryRating} / 5 نجوم
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 dark:text-gray-500">
                  سرعة وصول الطلب، الالتزام بالوقت، ولباقة التعامل.
                </p>
                <div className="flex items-center gap-2 justify-end pt-1">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = (deliveryHover || deliveryRating) >= star;
                    return (
                      <button
                        type="button"
                        key={star}
                        onClick={() => setDeliveryRating(star)}
                        onMouseEnter={() => setDeliveryHover(star)}
                        onMouseLeave={() => setDeliveryHover(0)}
                        className="p-1 text-slate-300 dark:text-gray-700 hover:scale-125 transition-transform cursor-pointer"
                        aria-label={`تقييم التوصيل ${star} من 5`}
                      >
                        <Star
                          size={24}
                          className={filled ? "fill-amber-400 text-amber-400 drop-shadow-[0_0_8px_rgba(251,191,36,0.5)]" : "text-slate-300 dark:text-gray-700"}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rating 2: Product Quality & Freshness */}
              <div className="bg-slate-50 dark:bg-white/[0.02] p-5 rounded-2xl border border-slate-150 dark:border-white/5 space-y-3">
                <div className="flex justify-between items-center">
                  <label className="text-sm font-bold text-slate-800 dark:text-slate-200">
                    🥬 جودة المنتجات وطزاجة الأصناف
                  </label>
                  <span className="text-xs font-mono font-bold text-emerald-500 dark:text-emerald-400">
                    {productRating} / 5 نجوم
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 dark:text-gray-500">
                  طزاجة الخضار واللحوم، دقة التقطيع، وعناية التغليف المبرد.
                </p>
                <div className="flex items-center gap-2 justify-end pt-1">
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = (productHover || productRating) >= star;
                    return (
                      <button
                        type="button"
                        key={star}
                        onClick={() => setProductRating(star)}
                        onMouseEnter={() => setProductHover(star)}
                        onMouseLeave={() => setProductHover(0)}
                        className="p-1 text-slate-300 dark:text-gray-700 hover:scale-125 transition-transform cursor-pointer"
                        aria-label={`تقييم المنتجات ${star} من 5`}
                      >
                        <Star
                          size={24}
                          className={filled ? "fill-emerald-400 text-emerald-400 drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]" : "text-slate-300 dark:text-gray-700"}
                        />
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Quick Feedback Tags */}
            <div className="space-y-3">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                وسوم سريعة تميزت بها تجربتك:
              </label>
              <div className="flex flex-wrap gap-2 justify-start">
                {QUICK_TAGS.map((tag) => {
                  const isSelected = selectedTags.includes(tag);
                  return (
                    <button
                      type="button"
                      key={tag}
                      onClick={() => toggleTag(tag)}
                      className={`px-4 py-2 rounded-xl text-xs font-bold transition-all border cursor-pointer ${
                        isSelected
                          ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/40 shadow-sm"
                          : "bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-gray-400 border-slate-200 dark:border-white/10 hover:border-emerald-500/30"
                      }`}
                    >
                      {tag}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Freeform Comment Box */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                ملاحظات إضافية أو كلمة شكر للمندوب:
              </label>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={1000}
                placeholder="شاركنا رأيك في سرعة التوصيل أو أي تفاصيل ترغب بتحسينها في المرات القادمة..."
                rows={3}
                className="w-full bg-slate-50 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10 rounded-2xl p-4 text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 dark:placeholder-gray-600 focus:outline-none focus:border-emerald-500 transition-colors resize-none leading-relaxed"
              />
              <div className="text-left text-[10px] text-slate-400 font-mono">
                {comment.length} / 1000 حرف
              </div>
            </div>

            {submitError && <p className="text-xs font-bold text-red-500">{submitError}</p>}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-4 rounded-2xl bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-600 hover:to-green-700 text-black font-extrabold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.98] transition-all cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-black border-t-transparent rounded-full animate-spin" />
                  <span>جاري تسجيل تقييمك...</span>
                </>
              ) : (
                <>
                  <Send size={16} />
                  <span>إرسال التقييم الرسمي وتأكيد الجودة</span>
                </>
              )}
            </button>
          </form>
        )}
      </div>

    </div>
  );
};

TrackingMap.displayName = 'TrackingMap';
