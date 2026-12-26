# هايبر المصري — Hyper Al Masry (Luxury Retail Experience & Cloud HyperPOS)

منصة تجارة إلكترونية مصرية فاخرة للتسوق الغذائي الذكي، متصلة لحظياً بقاعدة بيانات **Google Firebase Cloud Firestore**، مع فصل معماري وأمني كامل (Role-Based Access Control) بين **متجر العملاء العام** و**بوابة الإدارة العائلية ونقطة البيع (HyperPOS)**.

- **المتجر الحي (Live Production Store):** [https://hyperalmasri.app](https://hyperalmasri.app)
- **التقرير الهندسي والتنفيذي الشامل:** [EXECUTIVE_REPORT_AR.md](./EXECUTIVE_REPORT_AR.md)
- **دليل التسليم الهندسي التفصيلي:** [PROJECT_HANDOVER.md](./PROJECT_HANDOVER.md)

---

## أبرز المميزات (Key Highlights)

### 1. تجربة تسوق العميل (Customer-First Storefront)
- **تصفح فوري بدون إجبار على التسجيل:** استعراض الأقسام، العروض، البحث الفوري، وإدارة سلة المشتريات بحرية تامة.
- **تسعير مزدوج (بالقطعة وبالوزن):** دعم الأصناف الموزونة بزيادات `0.25 كجم` مع حساب فوري للإجمالي.
- **المساعد الذكي للوصفات (Gemini AI Culinary Concierge):** اقتراح وصفات مصرية وعالمية وتحويل مقادير الوصفة مباشرة إلى سلة التسوق بضغطة زر، مع محرك بديل يعمل بدون إنترنت.
- **إتمام شراء مصري ذكي:** دعم كامل للأرقام العربية المشرقية (`٠١٢٣٤٥٦٧٨٩`) والإنجليزية وبادئة `+20` لشبكات المحمول المصرية (`010`، `011`، `012`، `015`)، مع الحفاظ على السلة عبر جلسات تسجيل الدخول.
- **تتبع الطلب الحي:** متابعة لحظية لحالة الطلب من التجهيز وحتى التوصيل مع فتح التقييم حصرياً بعد الاستلام (`DELIVERED`).

### 2. بوابة الإدارة العائلية المحمية ونظام HyperPOS (`/admin`)
- **عزل وحماية سحابية حقيقية (RBAC):** مصادقة عبر **Firebase Authentication** وقواعد **[`firestore.rules`](./firestore.rules)** تمنع وصول غير المصرح لهم وتمنع أي تصعيد للصلاحيات.
- **مزامنة لحظية للأسعار والمخزون:** تعديل الأسعار والكميات وإضافة منتجات جديدة تنعكس لدى جميع المتسوقين في نفس اللحظة عبر `onSnapshot`.
- **إدارة طلبات التوصيل ونقطة البيع (POS):** متابعة طلبات التوصيل أونلاين وتحديث حالاتها فورياً، مع شاشة كاشير متكاملة وفواتير حرارية وتقارير ذكاء أعمال.

---

## المكدس التقني (Tech Stack)

- **Frontend:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS, Motion 12, Lucide Icons
- **Cloud & Auth:** Firebase SDK 12.9 (Firebase Authentication, Cloud Firestore, Security Rules)
- **AI Concierge:** Google GenAI SDK (`@google/genai`)
- **Testing & CI/CD:** Vitest 5 (**62 automated tests across 9 suites**), GitHub Actions Pages CI/CD

---

## التشغيل المحلي والاختبارات (Local Development)

**المتطلبات:** Node.js 20+

```bash
# 1. تثبيت الحزم
npm install

# 2. تشغيل بيئة التطوير المحلية (Port 3000)
npm run dev

# 3. فحص سلامة الأنماط (TypeScript Strict Check)
npm run lint

# 4. تشغيل جناح الاختبارات الآلية (62 اختباراً)
npm test

# 5. بناء النسخة الإنتاجية
npm run build

# 6. النشر المباشر إلى GitHub Pages
npm run deploy
```
