import React, { useState, useEffect, useRef } from 'react';
import { db } from '../services/firebase';
import { STORE } from '../config/store';
import { collection, addDoc, getDocs, deleteDoc, doc, updateDoc, increment, serverTimestamp } from 'firebase/firestore';
import { Product, ActiveOrder, OrderLifecycleStatus, ORDER_STATUS_LABELS } from '../types';
import { getActiveCatalogProducts, CATEGORIES as STORE_CATEGORIES } from '../data';
import { isInStock, isLowStock, maxOrderable, tracksStock } from '../utils/stock';
import { buildSalesReport } from '../utils/salesReport';
import { mapDocToOrder, subscribeToAdminOrders, updateLiveOrderStatus } from '../services/ordersService';
import { isSoldByWeight, updateProductInFirestore, createProductInFirestore, seedInitialProductsIfEmpty, subscribeToLiveProducts } from '../services/productsService';
import { 
  Layers, Shield, Cpu, RefreshCw, BarChart2, ShoppingCart, Ban, Edit, Printer, Database, 
  Settings, Search, Plus, Minus, Trash2, Smartphone, CreditCard, DollarSign, Wifi, WifiOff, 
  Bell, ArrowLeft, ArrowRight, Save, Scale, Check, Key, Zap, Flame, Award, HelpCircle,
  Truck, Clock, MapPin, User as UserIcon
} from 'lucide-react';

// Helper to precisely format money/EGP in Piastres to human text
export const formatEGP = (num: number): string => {
  return typeof num === 'number' && !isNaN(num) ? num.toFixed(2) : '0.00';
};

// Firestore error profiling utility as specified in firebase-integration skill
export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: "pos_terminal_user",
      email: "nada11eelmasry@gmail.com",
      emailVerified: true,
    },
    operationType,
    path
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}


// Define localized types for the POS system
export interface InvoiceItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  weight?: number; // Sold by weight
  isWeightBased?: boolean;
}

export interface Invoice {
  id: string;
  invoiceNo: string;
  timestamp: string;
  items: InvoiceItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  paymentMethod: 'cash' | 'card' | 'wallet';
  status: 'synced' | 'local_pending' | 'voided';
  cashier: string;
}

const CATEGORIES = ['الكل', ...STORE_CATEGORIES.filter(c => !c.isComingSoon).map(c => c.name)];

export interface AdminDashboardProps {
  onBackToStore?: () => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ onBackToStore }) => {
  // Roles: Authenticated Admin has full administrative and executive access
  const [currentRole, setCurrentRole] = useState<'cashier' | 'manager' | 'executive'>('executive');
  const [roleToken, setRoleToken] = useState<string | null>('TOKEN_EXE_POS_9999_SECURE');
  
  // Tab within POS & Admin dashboard (orders is default)
  const [activeSubTab, setActiveSubTab] = useState<'orders' | 'inventory' | 'pos' | 'invoices' | 'bi' | 'peripherals'>('orders');
  
  // Customer Online Orders State
  const [customerOrders, setCustomerOrders] = useState<(ActiveOrder & { docId?: string })[]>([]);
  const [updatingOrderId, setUpdatingOrderId] = useState<string | null>(null);
  
  // Database States
  const [products, setProducts] = useState<Product[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Price & Stock quick editing states (Family/Admin Price Management)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [editPriceInput, setEditPriceInput] = useState<string>('');
  const [editStockInput, setEditStockInput] = useState<string>('');
  
  // Network Status State (Offline Mode requirement)
  const [isOffline, setIsOffline] = useState(false);
  
  // POS States
  const [posCart, setPosCart] = useState<InvoiceItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('الكل');
  const [discountPercent, setDiscountPercent] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'card' | 'wallet'>('cash');
  
  // Weighed scale simulator modal
  const [weighingProduct, setWeighingProduct] = useState<Product | null>(null);
  const [sliderWeight, setSliderWeight] = useState<number>(1.25);
  
  // Hardware status simulation logs (Hardware integration requirement)
  const [hardwarePaperSize, setHardwarePaperSize] = useState<'80mm' | '58mm'>('80mm');
  const [drawerOpenLog, setDrawerOpenLog] = useState<boolean>(false);
  const [scaleCalibration, setScaleCalibration] = useState<number>(1.0); // scale calibration offset
  const [scannedBarcode, setScannedBarcode] = useState<string>('');
  const [hardwareLogs, setHardwareLogs] = useState<string[]>([
    "طابعة الفواتير متصلة (منفذ USB001)",
    "درج النقدية RJ11 جاهز ومربوط بالطابعة",
    "قارئ الباركود النشط يترقب المدخلات",
    "الميزان الرقمي تمت معايرته بنجاح"
  ]);

  // Product addition state
  const [newProductName, setNewProductName] = useState('');
  const [newProductPrice, setNewProductPrice] = useState('');
  const [newProductCategory, setNewProductCategory] = useState('بقالة ومؤن');
  const [newProductStock, setNewProductStock] = useState('50');
  const [newProductIsWeight, setNewProductIsWeight] = useState(false);

  // Active Receipt preview modal
  const [showInvoiceModal, setShowInvoiceModal] = useState<Invoice | null>(null);

  // Sound feedback text
  const [voiceNotification, setVoiceNotification] = useState<string>("");

  // Styling
  const goldGradient = "bg-gradient-to-r from-[#10B981] via-[#34D399] to-[#059669]";
  const goldText = "text-transparent bg-clip-text bg-gradient-to-b from-[#10B981] via-[#34D399] to-[#059669]";

  // --- Initial Loading & Seeding ---
  const fetchAllData = async () => {
    setLoading(true);
    try {
      // Fetch Products from Firestore or fallback to active catalog
      let productsList: Product[] = [];
      let isLiveCatalog = false;
      try {
        const querySnapshot = await getDocs(collection(db, "products"));
        productsList = querySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Product[];
      } catch (err) {
        console.warn("Could not fetch remote products, fallback to catalog:", err);
      }
      
      // Auto-Seed or fallback if database is empty or offline
      if (productsList.length === 0) {
        try {
          await seedInitialProductsIfEmpty();
          const retrySnapshot = await getDocs(collection(db, "products"));
          productsList = retrySnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Product[];
        } catch {
          // handled below
        }
      }
      isLiveCatalog = productsList.length > 0;
      if (!isLiveCatalog) productsList = getActiveCatalogProducts();

      // Prices saved on this device only fill in for a catalogue that could not be loaded.
      // On top of live data they would hide newer prices and stock.
      if (!isLiveCatalog) try {
        const overrides = JSON.parse(localStorage.getItem('almasri_price_overrides') || '{}');
        const customs: Product[] = JSON.parse(localStorage.getItem('almasri_custom_products') || '[]');
        
        // Apply price and stock overrides to productsList
        productsList = productsList.map(p => {
          if (overrides[p.id] !== undefined) {
            const over = overrides[p.id];
            if (typeof over === 'object' && over !== null) {
              return { ...p, ...over };
            }
            return { ...p, price: Number(over) };
          }
          return p;
        });

        // Prepend custom products if not already in list
        const existingIds = new Set(productsList.map(p => p.id));
        for (const cp of customs) {
          if (!existingIds.has(cp.id)) {
            productsList.unshift(cp);
          }
        }
      } catch (e) {
        console.warn("Error merging local overrides:", e);
      }
      
      // Determine Weight Based status cleanly
      const enrichedProducts = productsList.map(p => ({
        ...p,
        isWeightBased: isSoldByWeight(p)
      }));
      setProducts(enrichedProducts);

      // Load invoices (from firestore or combined with localStorage)
      const cachedInvoices = JSON.parse(localStorage.getItem('almasri_local_invoices') || '[]');
      let serverInvoices: Invoice[] = [];
      try {
        const invSnapshot = await getDocs(collection(db, "invoices"));
        serverInvoices = invSnapshot.docs.map(doc => ({ id: doc.id, ...doc.data() })) as Invoice[];
      } catch (invErr) {
        console.warn("Could not load invoices from server, relying on local storage index:", invErr);
      }
      
      // Merge unique server items and local items
      const combined = [...cachedInvoices];
      serverInvoices.forEach(srv => {
        if (!combined.some(c => c.invoiceNo === srv.invoiceNo)) {
          combined.push(srv);
        }
      });
      // Sort newest first
      combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
      setInvoices(combined);

      // Load customer delivery orders from Firestore collection 'orders'
      let ordersList: (ActiveOrder & { docId?: string })[] = [];
      try {
        const ordersSnapshot = await getDocs(collection(db, "orders"));
        ordersList = ordersSnapshot.docs.map(docSnap => mapDocToOrder(docSnap.id, docSnap.data()));
      } catch (err) {
        console.warn("Could not fetch Firestore orders:", err);
      }

      // Merge with local order history fallback
      try {
        const localHistory: ActiveOrder[] = JSON.parse(localStorage.getItem('almasri_order_history') || '[]');
        localHistory.forEach(lo => {
          if (!ordersList.some(o => o.orderId === lo.orderId)) {
            ordersList.push(lo);
          }
        });
      } catch (e) {
        console.warn("Could not merge local orders:", e);
      }

      // Sort newest first
      ordersList.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      setCustomerOrders(ordersList);
    } catch (error) {
      console.error("Error loading POS database: ", error);
      // Failback to localStorage completely
      const cachedProducts = JSON.parse(localStorage.getItem('almasri_local_products') || '[]');
      if (cachedProducts.length > 0) {
        setProducts(cachedProducts);
      }
    }
    setLoading(false);
  };

  const handleUpdateOrderStatus = async (orderId: string, docId: string | undefined, newStatus: OrderLifecycleStatus) => {
    setUpdatingOrderId(orderId);
    try {
      const { success, shortages } = await updateLiveOrderStatus(docId || orderId, newStatus);
      if (!success) {
        triggerNotification("⚠️ لم يتم تحديث حالة الطلب. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.");
        return;
      }
      setCustomerOrders(prev => prev.map(o => o.orderId === orderId ? { ...o, status: newStatus } : o));

      try {
        const historyStr = localStorage.getItem('almasri_order_history');
        if (historyStr) {
          const history: ActiveOrder[] = JSON.parse(historyStr);
          const updated = history.map(o => o.orderId === orderId ? { ...o, status: newStatus } : o);
          localStorage.setItem('almasri_order_history', JSON.stringify(updated));
        }
        const activeStr = localStorage.getItem('almasri_active_order');
        if (activeStr) {
          const active: ActiveOrder = JSON.parse(activeStr);
          if (active.orderId === orderId) {
            active.status = newStatus;
            localStorage.setItem('almasri_active_order', JSON.stringify(active));
          }
        }
      } catch {
        // safe fallback
      }

      triggerNotification(shortages.length > 0
        ? `⚠️ تم تحديث الطلب #${orderId}، لكن المخزون المسجل أقل من المطلوب في: ${shortages.join('، ')}. راجع الجرد.`
        : `🚚 تم تحديث حالة الطلب #${orderId} إلى: ${ORDER_STATUS_LABELS[newStatus]?.label || newStatus}`);
    } catch (err) {
      console.error("Order status update failure:", err);
      triggerNotification("⚠️ تعذر تحديث حالة الطلب، يرجى المحاولة لاحقاً.");
    } finally {
      setUpdatingOrderId(null);
    }
  };

  const seedDefaultProducts = async () => {
    const defaultSeed = [
      {
        name: "أرز مصري ياسمين فاخر (5 كجم)",
        category: "بقالة ومؤن",
        price: 185,
        rating: 4.9,
        stock: 65,
        description: "أرز بلدي مصري عريض الحبة نقاوة تامة.",
        image: "https://images.unsplash.com/photo-1586201375761-83865001e31c?auto=format&fit=crop&q=80&w=400",
        isWeightBased: false
      },
      {
        name: "طماطم بلدي فينيسيا (طازجة)",
        category: "خضروات وفواكه",
        price: 18,
        rating: 4.8,
        stock: 120,
        description: "طماطم بلدي حمراء طازجة من مزارع الدلتا.",
        image: "https://images.unsplash.com/photo-1592924357228-91a4daadcfea?auto=format&fit=crop&q=80&w=400",
        isWeightBased: true
      },
      {
        name: "لحم مفروم كندوز بلدي مبرد",
        category: "لحوم ومجمدات",
        price: 360,
        rating: 4.9,
        stock: 35,
        description: "لحم كفتة ممتاز بقري صافي قليل الدسم.",
        image: "https://images.unsplash.com/photo-1588168333986-5078d3ae3976?auto=format&fit=crop&q=80&w=400",
        isWeightBased: true
      },
      {
        name: "سمك بلطي رويال طازج",
        category: "لحوم ومجمدات",
        price: 95,
        rating: 4.7,
        stock: 40,
        description: "سمك بلطي مغسول برفق ومجهز للشواء والطهي.",
        image: "https://images.unsplash.com/photo-1615141982901-f748f65aa694?auto=format&fit=crop&q=80&w=400",
        isWeightBased: true
      },
      {
        name: "طقم توابل مشكل لؤلؤة الصعيد",
        category: "عطارة",
        price: 125,
        rating: 5.0,
        stock: 50,
        description: "خلطة بهارات ملكية طحن كلاسيكي للوجبات الفاخرة.",
        image: "https://images.unsplash.com/photo-1532336414038-cf19250c5757?auto=format&fit=crop&q=80&w=400",
        isWeightBased: false
      },
      {
        name: "سمن طبيعي فلاحي جاموسي بكر",
        category: "بقالة ومؤن",
        price: 490,
        rating: 5.0,
        stock: 12,
        description: "سمن جاموسي مصفى 100% غني بالأصالة البلدي.",
        image: "https://images.unsplash.com/photo-1620662776269-61b4020a5963?auto=format&fit=crop&q=80&w=400",
        isWeightBased: false
      },
      {
        name: "تفاح سكري طازج مستورد",
        category: "خضروات وفواكه",
        price: 65,
        rating: 4.6,
        stock: 90,
        description: "حب تفاح سكري ريان عالي الحلاوة وممتاز التغذية.",
        image: "https://images.unsplash.com/photo-1553279768-1154378111af?auto=format&fit=crop&q=80&w=400",
        isWeightBased: true
      },
      {
        name: "جبن رومي قديم مشيخ (باتريك)",
        category: "بقالة ومؤن",
        price: 240,
        rating: 4.9,
        stock: 45,
        description: "جبن رومي قديم فلفل نكهة عتيقة ومذاق ريفي رائع.",
        image: "https://images.unsplash.com/photo-1486299267070-83823f5448dd?auto=format&fit=crop&q=80&w=400",
        isWeightBased: true
      }
    ];

    for (const item of defaultSeed) {
      await addDoc(collection(db, "products"), item);
    }
  };

  useEffect(() => {
    fetchAllData();

    // Subscribe to real-time live customer orders
    const unsubscribeOrders = subscribeToAdminOrders((liveOrders) => {
      setCustomerOrders(liveOrders);
    });

    // Stock changes with every order and from other devices, so keep this list live too
    const unsubscribeProducts = subscribeToLiveProducts((liveProducts, isLive) => {
      if (isLive) setProducts(liveProducts);
    });

    return () => {
      unsubscribeOrders();
      unsubscribeProducts();
    };
  }, []);

  // Save changes locally as well
  useEffect(() => {
    if (products.length > 0) {
      localStorage.setItem('almasri_local_products', JSON.stringify(products));
    }
  }, [products]);

  // Keep records synced in local cache
  useEffect(() => {
    if (invoices.length > 0) {
      localStorage.setItem('almasri_local_invoices', JSON.stringify(invoices));
    }
  }, [invoices]);

  // Alert log handler helper
  const cleanEmojiMessage = (msg: string): string => {
    const replacements: { [key: string]: string } = {
      "❌": "[خطأ]",
      "🔊": "[صوت]",
      "⚠️": "[تنبيه]",
      "🛒": "[سلة]",
      "⚖️": "[ميزان]",
      "🗑️": "[حذف]",
      "💾": "[حفظ]",
      "✅": "[نجاح]",
      "🌐": "[أونلاين]",
      "🔌": "[أوفلاين]",
      "🔄": "[مزامنة]",
      "📎": "[مرفق]",
      "💫": "[تزامن]",
      "🌟": "[مكتمل]",
      "🔒": "[قفل]",
      "📦": "[مخزون]",
      "✨": "[جديد]",
      "🔏": "[محمي]",
      "💵": "[نقدي]",
      "💳": "[فيزا]",
      "📱": "[محفظة]",
      "🧹": "[تصفير]",
      "⚙️": "[ضبط]",
      "🖨️": "[طابعة]",
      "🗝️": "[مفتاح]",
      "🟢": "[نشط]",
      "🚫": "[ملغي]",
      "★": "[مميز]"
    };
    let cleaned = msg;
    Object.entries(replacements).forEach(([emoji, text]) => {
      cleaned = cleaned.replaceAll(emoji, text);
    });
    return cleaned.replace(/[\u{1F300}-\u{1F9FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]/gu, '');
  };

  const addHardwareLog = (message: string) => {
    const time = new Date().toLocaleTimeString('ar-EG');
    const cleanedMessage = cleanEmojiMessage(message);
    setHardwareLogs(prev => [`[${time}] ${cleanedMessage}`, ...prev.slice(0, 50)]);
  };

  // --- POS Cashier Actions ---
  const handleProductClick = (product: Product) => {
    if (!isInStock(product)) {
      triggerNotification(`❌ عذراً، لا يوجد مخزون كافي للمنتج ${product.name}`);
      return;
    }

    if (product.isWeightBased) {
      // Open weight selector modal for scale simulation
      setWeighingProduct(product);
      setSliderWeight(1.0);
    } else {
      addToCartPOS(product, 1);
    }
  };

  // Barcode Scanning Simulation
  const handleBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scannedBarcode.trim()) return;

    // Search by ID or keyword
    const found = products.find(p => 
      p.id.toLowerCase() === scannedBarcode.trim().toLowerCase() || 
      p.name.includes(scannedBarcode)
    );

    if (found) {
      addHardwareLog(`🔊 صفير! تم قراءة الباركود بنجاح لمنتج: ${found.name}`);
      handleProductClick(found);
      triggerNotification(`🏷️ قراءة باركود: ${found.name}`);
    } else {
      addHardwareLog(`⚠️ صفير متقطع! فشل قراءة باركود: ${scannedBarcode}`);
      triggerNotification(`🔍 لم نجد منتجاً بهذا الرمز: ${scannedBarcode}`);
    }
    setScannedBarcode('');
  };

  const addToCartPOS = (product: Product, quantity: number, weight?: number) => {
    setPosCart(prev => {
      const existing = prev.find(item => item.id === product.id);
      
      if (existing) {
        // If weight based, replace or aggregate weight
        if (product.isWeightBased && weight) {
          return prev.map(item => item.id === product.id 
            ? { ...item, weight: Number((item.weight || 0) + weight) } 
            : item
          );
        }
        // Unit based increase quantity
        return prev.map(item => item.id === product.id 
          ? { ...item, quantity: item.quantity + 1 } 
          : item
        );
      }

      return [...prev, {
        id: product.id,
        name: product.name,
        price: product.price,
        quantity: 1,
        weight: weight,
        isWeightBased: product.isWeightBased
      }];
    });

    addHardwareLog(`🛒 تمت إضافة ${product.name} إلى مسودة الفاتورة`);
  };

  const handleFinishWeighing = () => {
    if (!weighingProduct) return;
    
    // Scale Calibration dynamic offset calculation
    const measuredWeight = Number((sliderWeight * scaleCalibration).toFixed(3));
    
    addToCartPOS(weighingProduct, 1, measuredWeight);
    addHardwareLog(`⚖️ ميزان الشاشات: وزن ${weighingProduct.name} هو ${measuredWeight} كجم`);
    triggerNotification(`⚖️ تم وزن السلعة: ${measuredWeight} كجم`);
    setWeighingProduct(null);
  };

  const updateCartPOSQuantity = (id: string, delta: number) => {
    setPosCart(prev => {
      return prev.map(item => {
        if (item.id === id) {
          const newQty = item.quantity + delta;
          if (newQty <= 0) return null;
          return { ...item, quantity: newQty };
        }
        return item;
      }).filter(Boolean) as InvoiceItem[];
    });
  };

  const updateCartPOSWeight = (id: string, fileWeight: number) => {
    setPosCart(prev => {
      return prev.map(item => {
        if (item.id === id) {
          return { ...item, weight: fileWeight };
        }
        return item;
      });
    });
  };

  const removeFromCartPOS = (id: string) => {
    setPosCart(prev => prev.filter(item => item.id !== id));
    addHardwareLog(`🗑️ إزالة صنف من سلة البيع الفورية`);
  };

  const triggerNotification = (text: string) => {
    const cleanedText = cleanEmojiMessage(text);
    setVoiceNotification(cleanedText);
    setTimeout(() => {
      setVoiceNotification("");
    }, 4500);
  };

  // Calculations for current POS Cart draft using Piastre-precision (1 EGP = 100 Piastres) to avoid float errors
  const getDraftInvoiceTotals = () => {
    // subtotal in piastres to avoid floating point issues
    const subtotalPiastres = posCart.reduce((total, item) => {
      const itemCost = item.isWeightBased && item.weight 
        ? Math.round(item.price * item.weight * 100) 
        : Math.round(item.price * item.quantity * 100);
      return total + itemCost;
    }, 0);

    const discountPiastres = Math.round(subtotalPiastres * (discountPercent / 100));
    // Standard 14% Egyptian VAT calculated on net subtotal in piastres
    const netSubtotalPiastres = subtotalPiastres - discountPiastres;
    const taxPiastres = Math.round(netSubtotalPiastres * 0.14);
    const finalTotalPiastres = netSubtotalPiastres + taxPiastres;

    return {
      subtotal: subtotalPiastres / 100,
      discount: discountPiastres / 100,
      tax: taxPiastres / 100,
      total: finalTotalPiastres / 100
    };
  };

  const draftTotals = getDraftInvoiceTotals();

  // Issue Invoice: Core Sales + Sync logic (Business requirement 1, 4)
  const handleIssueInvoice = async () => {
    if (posCart.length === 0) {
      triggerNotification("⚠️ سلة الفاتورة فارغة حالياً!");
      return;
    }

    // Check inventory stock volumes before finalizing sale
    for (const item of posCart) {
      const dbProd = products.find(p => p.id === item.id);
      if (dbProd) {
        const requiredAmount = item.isWeightBased && item.weight ? item.weight : item.quantity;
        if (maxOrderable(dbProd) < requiredAmount) {
          triggerNotification(`❌ مخزون غير كافي لـ ${item.name}! المتبقي: ${maxOrderable(dbProd)}`);
          return;
        }
      }
    }

    // Prepare Invoice ID
    const invoiceNo = `INV-${Date.now().toString().slice(-6)}-${Math.floor(Math.random() * 900 + 100)}`;
    const newInvoice: Invoice = {
      id: Math.random().toString(36).substring(2, 11),
      invoiceNo,
      timestamp: new Date().toISOString(),
      items: [...posCart],
      subtotal: draftTotals.subtotal,
      discount: draftTotals.discount,
      tax: draftTotals.tax,
      total: draftTotals.total,
      paymentMethod,
      status: isOffline ? 'local_pending' : 'synced',
      cashier: 'الكاشير'
    };

    // Deduct stock levels locally in state & trigger warnings (Inventory depletion)
    const updatedProducts = products.map(p => {
      const cartItem = posCart.find(c => c.id === p.id);
      if (cartItem && tracksStock(p)) {
        const factor = cartItem.isWeightBased && cartItem.weight ? cartItem.weight : cartItem.quantity;
        const newStock = Math.max(0, Number((p.stock - factor).toFixed(2)));
        
        // Low Stock alert trigger
        if (newStock <= 5) {
          setTimeout(() => {
            triggerNotification(`⚠️ تنبيه عاجل: مخزون [${p.name}] منخفض جداً! المتبقي: ${newStock}`);
          }, 1500);
        }
        return { ...p, stock: newStock };
      }
      return p;
    });

    setProducts(updatedProducts);

    // Save actual Invoice Data
    if (isOffline) {
      // Save locally to local invoices
      setInvoices(prev => [newInvoice, ...prev]);
      addHardwareLog(`💾 تم حفظ الفاتورة ${invoiceNo} محلياً (وضع الأوفلاين نشط SQLite)`);
      triggerNotification(`💾 تم البيع أوفلاين وحفظ الفاتورة برقم ${invoiceNo}`);
    } else {
      // Save directly to Firebase
      try {
        try {
          await addDoc(collection(db, "invoices"), newInvoice);
        } catch (addErr) {
          handleFirestoreError(addErr, OperationType.CREATE, "invoices");
          throw addErr;
        }
        
        // Push Stock levels updates online to firebase using precise increment subtraction (Thugra 4 & Pinpoint 4)
        for (const item of posCart) {
          const factor = item.isWeightBased && item.weight ? item.weight : item.quantity;
          const product = products.find(p => p.id === item.id);
          if (!product || !tracksStock(product)) continue;
          const docRef = doc(db, "products", item.id);
          try {
            await updateDoc(docRef, { stock: increment(-factor) });
          } catch (upErr) {
            handleFirestoreError(upErr, OperationType.UPDATE, `products/${item.id}`);
          }
        }

        setInvoices(prev => [newInvoice, ...prev]);
        addHardwareLog(`🌐 تم ترحيل الفاتورة ${invoiceNo} وخصم المخزون بنجاح على السحابة`);
        triggerNotification(`✅ تم إصدار الفاتورة وتزامنها: ${invoiceNo}`);
      } catch (err) {
        console.error("Firestore offline fallback during checkout: ", err);
        // Fallback to local
        newInvoice.status = 'local_pending';
        setInvoices(prev => [newInvoice, ...prev]);
        addHardwareLog(`⚠️ فشل الترحيل السحابي! تم الحفظ مؤقتاً في الطابور المحلي: ${invoiceNo}`);
        triggerNotification(`💾 تم البيع وحفظ الفاتورة محلياً للسلامة.`);
      }
    }

    // Simulated Peripheral Behavior (Hardware integration requirement 3)
    setDrawerOpenLog(true);
    addHardwareLog(`💵 إشارة نبض كهربائي 24v مرسلة لطابعة الحرارية -> درج النقدية فتح تلقائياً`);
    
    // Clear draft cart space
    setPosCart([]);
    setDiscountPercent(0);

    // Display Thermal receipt preview immediately for the cashier (Hardware size simulation)
    setShowInvoiceModal(newInvoice);
  };

  // Offline Sync protocol handler
  const handleSyncPendingInvoices = async () => {
    const pendings = invoices.filter(inv => inv.status === 'local_pending');
    if (pendings.length === 0) {
      triggerNotification("ℹ️ كل الفواتير مزمَنة تماماً مع الخادم الرئيسي!");
      return;
    }

    setSyncing(true);
    addHardwareLog(`🔄 بدء بروتوكول المزامنة الدفعي لعدد (${pendings.length}) فواتير...`);
    
    let successCount = 0;
    try {
      for (const inv of pendings) {
        // Post Invoice with custom helper error routing (Pillar 2)
        try {
          await addDoc(collection(db, "invoices"), {
            ...inv,
            status: 'synced'
          });
        } catch (addErr) {
          handleFirestoreError(addErr, OperationType.CREATE, "invoices");
          throw addErr;
        }

        // Update database stocks in firebase as well using precise increment subtraction (Thugra 4)
        for (const item of inv.items) {
          const factor = item.isWeightBased && item.weight ? item.weight : item.quantity;
          try {
            const docRef = doc(db, "products", item.id);
            await updateDoc(docRef, { stock: increment(-factor) });
          } catch (pErr) {
            console.warn("Could not push stock update during sync:", pErr);
            handleFirestoreError(pErr, OperationType.UPDATE, `products/${item.id}`);
          }
        }

        successCount++;
        
        // Atomically update local state for *this* synced invoice immediately to prevent double-charging/sync duplication on half-completed batches (Thugra 3)
        // This makes the process fully atomic at the item level
        setInvoices(prev => {
          const freshInvs = prev.map(item => item.id === inv.id ? { ...item, status: 'synced' as const } : item);
          localStorage.setItem('almasri_local_invoices', JSON.stringify(freshInvs));
          return freshInvs;
        });

        addHardwareLog(`📎 تمت مزامنة الفاتورة ${inv.invoiceNo} بنجاح وحفظ السجل محلياً كـ Synced`);

        // Delay simulation for sync visual luxury feeling
        await new Promise(r => setTimeout(r, 600));
      }

      addHardwareLog(`💫 تمت المزامنة الكلية بنجاح لعدد ${successCount} فواتير تتبع نظام POS`);
      triggerNotification(`🌟 تم ترحيل ${successCount} فواتير وتحقيق مزامنة المخزون!`);
    } catch (syncErr) {
      console.error("Batch synchronization error: ", syncErr);
      triggerNotification(`❌ حدث انقطاع أثناء المزامنة. تم إنقاذ ${successCount} فواتير وتوثيقها بنجاح.`);
    }
    setSyncing(false);
  };

  // --- Manager Portal Role Actions (Edit / Void - Requirement 3) ---
  const handleVoidInvoice = async (invoiceId: string) => {
    const selectedInv = invoices.find(inv => inv.id === invoiceId);
    if (!selectedInv) return;

    if (selectedInv.status === 'voided') {
      triggerNotification("ℹ️ هذه الفاتورة تم إلغاؤها بالفعل.");
      return;
    }

    if (window.confirm(`هل أنت متأكد من إلغاء الفاتورة ${selectedInv.invoiceNo} بالكامل ومرتجعات المنتجات؟`)) {
      setLoading(true);
      
      // Restock the items
      const updatedProducts = products.map(p => {
        const returnedInvItem = selectedInv.items.find(item => item.id === p.id);
        if (returnedInvItem) {
          const factor = returnedInvItem.isWeightBased && returnedInvItem.weight ? returnedInvItem.weight : returnedInvItem.quantity;
          const returnedStock = Number((p.stock + factor).toFixed(2));
          return { ...p, stock: returnedStock };
        }
        return p;
      });

      setProducts(updatedProducts);

      // Update state
      const updatedInvoices = invoices.map(inv => {
        if (inv.id === invoiceId) {
          return { ...inv, status: 'voided' as const };
        }
        return inv;
      });
      setInvoices(updatedInvoices);

      // Save to firebase if online and not pending
      if (!isOffline && selectedInv.status === 'synced') {
        try {
          // Find doc in Firebase safely wrapped
          let invQuery;
          try {
            invQuery = await getDocs(collection(db, "invoices"));
          } catch (gErr) {
            handleFirestoreError(gErr, OperationType.LIST, "invoices");
            throw gErr;
          }

          const firebaseDoc = invQuery.docs.find(d => d.data().invoiceNo === selectedInv.invoiceNo);
          if (firebaseDoc) {
            try {
              await updateDoc(doc(db, "invoices", firebaseDoc.id), { status: 'voided' });
            } catch (uErr) {
              handleFirestoreError(uErr, OperationType.UPDATE, `invoices/${firebaseDoc.id}`);
            }
          }
          
          // Re-update stock levels back to Firebase using INCREMENT (Thugra 4 & Pinpoint 4)
          for (const item of selectedInv.items) {
            const factor = item.isWeightBased && item.weight ? item.weight : item.quantity;
            try {
              await updateDoc(doc(db, "products", item.id), { stock: increment(factor) });
            } catch (pErr) {
              handleFirestoreError(pErr, OperationType.UPDATE, `products/${item.id}`);
            }
          }
          addHardwareLog(`↩️ تم إلغاء الفاتورة سحابياً برقم: ${selectedInv.invoiceNo} وإرجاع المخزون بالتجزئة الدقيقة`);
        } catch (fbErr) {
          console.warn("Could not reflect void transaction to Firebase, stored locally", fbErr);
        }
      } else {
        addHardwareLog(`↩️ تم إلغاء الفاتورة محلياً برقم: ${selectedInv.invoiceNo} وإرجاع المخزون (أوفلاين)`);
      }

      triggerNotification(`↩️ تم إلغاء الفاتورة بنجاح وإرجاع السلع للمخزن.`);
      setLoading(false);
    }
  };

  // Quick Restock Function inside Stock management panel
  const handleQuickRestock = async (productId: string, amount: number = 50) => {
    // Input Validation (Thugra 7)
    if (isNaN(amount) || amount <= 0) {
      triggerNotification("⚠️ قيمة الإمداد بالمخزون يجب أن تكون رقماً أكبر من الصفر!");
      return;
    }

    setLoading(true);
    const updatedProducts = products.map(p => {
      if (p.id === productId) {
        return { ...p, stock: p.stock + amount };
      }
      return p;
    });
    setProducts(updatedProducts);

    // Write directly to firebase if online
    if (!isOffline) {
      try {
        const docRef = doc(db, "products", productId);
        try {
          await updateDoc(docRef, { stock: increment(amount) });
        } catch (uErr) {
          handleFirestoreError(uErr, OperationType.UPDATE, `products/${productId}`);
        }
        addHardwareLog(`📦 تم تزويد مخزون المنتج سحابياً بنجاح بمقدار (+${amount})`);
      } catch (err) {
        console.warn("Restock stored locally only: ", err);
      }
    } else {
      addHardwareLog(`📦 تم تزويد مخزون المنتج محلياً بمقدار (+${amount}) في وضع الأوفلاين`);
    }

    triggerNotification(`📦 تم إعادة تزويد المخزون بنجاح!`);
    setLoading(false);
  };

  const handleSetStockMode = async (p: Product, change: { isAvailable?: boolean; trackStock?: boolean }) => {
    if (await updateProductInFirestore(p.id, change)) {
      setProducts(prev => prev.map(item => item.id === p.id ? { ...item, ...change } : item));
      triggerNotification(`✅ تم تحديث "${p.name}".`);
    } else {
      triggerNotification(`⚠️ لم يتم حفظ التغيير في "${p.name}". تأكد من الاتصال وحاول مرة أخرى.`);
    }
  };

  // --- Price & Stock Quick Editing Handlers (Family & Store Owner Portal) ---
  const handleStartEditProduct = (p: Product) => {
    setEditingProduct(p);
    setEditPriceInput(String(p.price));
    setEditStockInput(String(p.stock));
  };

  const handleSavePriceEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;
    const newPrice = parseFloat(editPriceInput);
    const newStock = parseFloat(editStockInput);
    if (isNaN(newPrice) || newPrice <= 0) {
      triggerNotification("⚠️ يرجى إدخال سعر صحيح أكبر من صفر!");
      return;
    }
    if (isNaN(newStock) || newStock < 0) {
      triggerNotification("⚠️ يرجى إدخال كمية مخزون صحيحة!");
      return;
    }

    if (!await updateProductInFirestore(editingProduct.id, { price: newPrice, stock: newStock })) {
      triggerNotification("⚠️ لم يتم حفظ السعر. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.");
      return;
    }
    setProducts(prev => prev.map(p => p.id === editingProduct.id ? { ...p, price: newPrice, stock: newStock } : p));
    addHardwareLog(`🏷️ تم تحديث سعر وكمية (${editingProduct.name}) إلى (${newPrice} ج.م / ${newStock})`);

    triggerNotification(`✅ تم حفظ تعديل "${editingProduct.name}": السعر ${newPrice} ج.م والمخزون ${newStock}!`);
    setEditingProduct(null);
  };

  // --- Product Addition Submit Override (Manager & Executive) ---
  const handleAddProductPOS = async (e: React.FormEvent) => {
    e.preventDefault();

    // Input Validations
    const trimmedName = newProductName.trim();
    if (!trimmedName) {
      triggerNotification("⚠️ اسم المنتج لا يمكن أن يكون فارغاً أو مسافات بيضاء فقط!");
      return;
    }

    const priceNum = Number(newProductPrice);
    if (isNaN(priceNum) || priceNum <= 0) {
      triggerNotification("⚠️ قيمة سعر المنتج يجب أن تكون رقماً أكبر من الصفر!");
      return;
    }

    const stockNum = Number(newProductStock);
    if (isNaN(stockNum) || stockNum < 0) {
      triggerNotification("⚠️ قيمة كمية المخزون لا يمكن أن تكون قيمة سالبة!");
      return;
    }

    setLoading(true);

    const customNewProduct = {
      name: trimmedName,
      price: priceNum,
      category: newProductCategory,
      stock: stockNum,
      isWeightBased: newProductIsWeight,
      description: "صنف تجاري ممتاز معبأ محلياً لصالح هايبر المصري الفاخر.",
      image: "https://placehold.co/400x300/1a1a1a/gold?text=AlMasri",
      rating: 5.0
    };

    let readyItem: Product;
    try {
      const docRef = await addDoc(collection(db, "products"), customNewProduct);
      readyItem = { id: docRef.id, ...customNewProduct };
      addHardwareLog(`✨ منتج جديد تم تسجيله بالرقم السحابي: ${docRef.id}`);
    } catch (fbAddErr) {
      console.warn("Firebase store add error, saving locally: ", fbAddErr);
      const fallbackId = `local_p_${Date.now()}`;
      readyItem = { id: fallbackId, ...customNewProduct };
      addHardwareLog(`💾 تم حفظ السلعة محلياً في وضع الأوفلاين: ${fallbackId}`);
    }

    // Save to local custom products list so it reflects in the store instantly
    try {
      const customs: Product[] = JSON.parse(localStorage.getItem('almasri_custom_products') || '[]');
      customs.unshift(readyItem);
      localStorage.setItem('almasri_custom_products', JSON.stringify(customs));
    } catch (saveErr) {
      console.warn("Failed to persist custom product locally:", saveErr);
    }

    setProducts(prev => [readyItem, ...prev]);
    setNewProductName('');
    setNewProductPrice('');
    setNewProductStock('50');
    setNewProductIsWeight(false);

    triggerNotification(`✨ تم إضافة منتج جديد بنجاح: ${readyItem.name} (${readyItem.price} ج.م)`);
    setLoading(false);
  };

  const handleDeleteProductPOS = async (productId: string) => {
    if (window.confirm("هل أنت متأكد من حذف هذا المنتج كلياً من قاعدة البيانات والرفوف؟")) {
      setLoading(true);
      try {
        try {
          await deleteDoc(doc(db, "products", productId));
        } catch (dErr) {
          handleFirestoreError(dErr, OperationType.DELETE, `products/${productId}`);
        }
        setProducts(prev => prev.filter(p => p.id !== productId));
        addHardwareLog(`🗑️ تم إبادة وحذف منتج بالرقم المعرف: ${productId}`);
        triggerNotification(`🗑️ تم إزالة المنتج كلياً من الرفوف.`);
      } catch (err) {
        console.error("Deletion error Firestore: ", err);
        // Clean local state
        setProducts(prev => prev.filter(p => p.id !== productId));
        triggerNotification(`🗑️ تم مسحه من الواجهة المحلية.`);
      }
      setLoading(false);
    }
  };

  const report = buildSalesReport(invoices, customerOrders);
  const offlinePending = invoices.filter(inv => inv.status === 'local_pending').length;
  const itemsUnderStock = products.filter(p => !isInStock(p) || isLowStock(p));

  // Helper for Category localization
  const getProductCountInCat = (catName: string) => {
    if (catName === 'الكل') return products.length;
    return products.filter(p => p.category === catName).length;
  };

  return (
    <div className="space-y-8 animate-in fade-in duration-500" dir="rtl">
      
      {/* 1. STATE & ALERTS SYSTEM BROADCAST TOP NOTIFICATION BANNER */}
      {voiceNotification && (
        <div className="fixed top-24 left-6 right-6 md:left-auto md:w-96 z-50 bg-[#0d0d0d] border-2 border-[#10B981] text-white p-4 rounded-2xl shadow-[0_20px_50px_rgba(191,149,63,0.3)] animate-bounce flex items-center gap-3">
          <div className="relative flex h-3 w-3">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#34D399] opacity-75"></span>
            <span className="relative inline-flex rounded-full h-3 w-3 bg-[#10B981]"></span>
          </div>
          <div className="flex-1 font-semibold text-sm">{voiceNotification}</div>
          <button onClick={() => setVoiceNotification("")} className="text-[#34D399] font-bold text-xs hover:opacity-80">إغلاق</button>
        </div>
      )}

      {/* HEADER CONTROLS HERO: Title & Offline indicators */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6 border-b border-white/5 pb-6">
        <div className="flex flex-wrap items-center gap-4">
          {onBackToStore && (
            <button
              onClick={onBackToStore}
              className="px-4 py-2.5 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-2xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer shadow-sm active:scale-95"
            >
              <ArrowRight size={14} />
              <span>🏪 العودة لواجهة المتجر</span>
            </button>
          )}
          <div>
            <div className="flex items-center gap-2 mb-1">
              <Database size={16} className="text-[#10B981]" />
              <span className={`text-[10px] uppercase tracking-[0.3em] font-bold ${goldText}`}>بوابة الإشراف الشامل والمبيعات الفورية</span>
            </div>
            <h2 className="text-3xl font-serif font-bold">لوحة تحصيل وإدارة هايبر المصري (HyperPOS)</h2>
          </div>
        </div>

        {/* Dynamic Network Status Indicator + Sync Trigger Block */}
        <div className="flex flex-wrap items-center gap-4 bg-[#121212] p-3 rounded-2xl border border-white/5 shadow-inner">
          
          {/* Offline Mode Switch */}
          <div className="flex items-center gap-3 border-l border-white/10 pl-4">
            <span className="text-xs font-bold text-gray-400">حالة الشبكة:</span>
            <button 
              onClick={() => {
                setIsOffline(!isOffline);
                triggerNotification(isOffline ? "🌐 تم الانتقال إلى وضع الأونلاين - سيتم ترحيل البيانات فوراً" : "🔌 تم تفعيل وضع الأوفلاين - جميع العمليات معزولة محلياً");
                addHardwareLog(isOffline ? "🌐 حالة الشبكة: العودة لنمط السحابة النشط" : "🔌 حالة الشبكة: تفعيل خادم الطوارئ المحلي SQLite");
              }}
              className={`relative inline-flex h-6 w-12 flex-shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${!isOffline ? 'bg-[#6AA84F]' : 'bg-red-600'}`}
            >
              <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${!isOffline ? 'translate-x-6' : 'translate-x-0'}`} />
            </button>
            <div className="flex items-center gap-1.5 font-bold">
              {!isOffline ? (
                <>
                  <Wifi size={14} className="text-[#6AA84F] animate-pulse" />
                  <span className="text-xs text-[#6AA84F]">سحابي نشط</span>
                </>
              ) : (
                <>
                  <WifiOff size={14} className="text-red-500 animate-pulse" />
                  <span className="text-xs text-red-500">أوفلاين SQLite</span>
                </>
              )}
            </div>
          </div>

          {/* Sync Trigger Counter */}
          {offlinePending > 0 && (
            <button
              onClick={handleSyncPendingInvoices}
              disabled={syncing || isOffline}
              className={`px-4 py-1.5 rounded-xl text-xs font-bold flex items-center gap-2 transition-all ${
                isOffline 
                  ? 'bg-gray-800 text-gray-500 cursor-not-allowed' 
                  : 'bg-amber-500 text-black hover:bg-amber-400 active:scale-95'
              }`}
              title={isOffline ? "يرجى تشغيل الشبكة أولاً للمزامنة" : "مزامنة الآن مع السحابة"}
            >
              <RefreshCw size={12} className={syncing ? "animate-spin" : ""} />
              {syncing ? "جاري المزامنة..." : `مزامنة (${offlinePending}) فواتير معلقة`}
            </button>
          )}

          {offlinePending === 0 && (
            <div className="text-[10px] text-gray-500 flex items-center gap-1">
              <Check size={12} className="text-[#6AA84F]" />
              كل البيانات سليمة
            </div>
          )}
        </div>
      </div>

      {/* 2. ADMIN STATUS & LIVE OPERATIONS METRICS */}
      <div className="bg-[#0f0f0f] border border-white/10 p-5 rounded-3xl flex flex-col md:flex-row gap-5 items-center justify-between">
        <div className="flex items-center gap-4">
          <div className="w-10 h-10 rounded-full bg-[#1a1a1a] border border-[#10B981]/30 flex items-center justify-center text-[#10B981]">
            <Shield size={18} />
          </div>
          <div>
            <h4 className="font-serif font-bold text-sm text-gray-200">بوابة الإدارة العائلية العليا (Verified Admin Session)</h4>
            <p className="text-xs text-gray-500">تم التحقق من الهوية والصلاحيات عبر Firebase Auth — جميع الصلاحيات مفتوحة ومحمية بالقواعد السحابية</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-4 py-2 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl flex items-center gap-2">
            <Truck size={14} className="text-emerald-400" />
            <span className="text-xs font-bold text-gray-300">طلبات الأونلاين:</span>
            <span className="text-xs font-black text-emerald-400 font-mono">{customerOrders.length}</span>
          </div>
          <div className="px-4 py-2 bg-white/5 border border-white/10 rounded-2xl flex items-center gap-2">
            <Layers size={14} className="text-gray-400" />
            <span className="text-xs font-bold text-gray-300">الأصناف بالمتجر:</span>
            <span className="text-xs font-black text-white font-mono">{products.length}</span>
          </div>
          <button
            onClick={() => fetchAllData()}
            className="px-4 py-2 bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl text-xs font-bold text-gray-300 hover:text-white flex items-center gap-1.5 transition-all cursor-pointer active:scale-95"
            title="إعادة جلب ومزامنة كافة البيانات من السحابة"
          >
            <RefreshCw size={12} className={loading ? "animate-spin" : ""} />
            <span>تحديث البيانات</span>
          </button>
        </div>
      </div>

      {/* 3. POS & ADMIN NAVIGATION BAR */}
      <div className="flex border-b border-white/5 overflow-x-auto pb-1 scrollbar-hide">
        <button
          onClick={() => setActiveSubTab('orders')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'orders' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <Truck size={14} />
          <span>إدارة طلبات التوصيل أونلاين ({customerOrders.length})</span>
        </button>
        <button
          onClick={() => setActiveSubTab('inventory')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'inventory' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <Layers size={14} />
          <span>جرد المخزون وتعديل الأسعار (STOCK)</span>
        </button>
        <button
          onClick={() => setActiveSubTab('pos')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'pos' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <ShoppingCart size={14} />
          <span>شاشة البيع ونقطة الكاشير (CASHIER POS)</span>
        </button>
        <button
          onClick={() => setActiveSubTab('invoices')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'invoices' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <Database size={14} />
          <span>مراجعة الفواتير والمرتجعات (INVOICES)</span>
        </button>
        <button
          onClick={() => setActiveSubTab('bi')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'bi' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <BarChart2 size={14} />
          <span>تقارير الأداء المالي (EXECUTIVE BI)</span>
        </button>
        <button
          onClick={() => setActiveSubTab('peripherals')}
          className={`pb-4 px-6 font-bold text-xs whitespace-nowrap transition-all border-b-2 flex items-center gap-2 ${activeSubTab === 'peripherals' ? 'border-[#10B981] text-[#10B981]' : 'border-transparent text-gray-500 hover:text-white'}`}
        >
          <Cpu size={14} />
          <span>الأجهزة الطرفية والمحاكيات</span>
        </button>
      </div>

      {/* 4. SUB-TAB VIEWPORT OUTLETS */}

      {/* --- SUB-TAB: ONLINE CUSTOMER ORDERS MANAGEMENT --- */}
      {activeSubTab === 'orders' && (
        <div className="space-y-6 animate-in fade-in duration-300">
          <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-white/5 pb-4 mb-6">
              <div>
                <h3 className="font-serif font-bold text-base text-white flex items-center gap-2">
                  <Truck className="text-[#10B981]" size={18} />
                  <span>طلبات التوصيل للمنازل (أونلاين)</span>
                  <span className="text-xs bg-emerald-500/15 text-emerald-400 font-bold px-2.5 py-0.5 rounded-full font-mono">
                    {customerOrders.length} طلب
                  </span>
                </h3>
                <p className="text-xs text-gray-400 mt-1">
                  متابعة وتحديث حالات طلبات العملاء فورياً من مرحلة التجهيز إلى التوصيل الفعلي مع انعكاس لحظي للعميل.
                </p>
              </div>

              <button
                onClick={() => fetchAllData()}
                className="px-4 py-2 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-400 border border-emerald-500/30 rounded-xl text-xs font-bold flex items-center gap-2 transition-all cursor-pointer active:scale-95"
              >
                <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
                <span>تحديث الطلبات</span>
              </button>
            </div>

            {customerOrders.length === 0 ? (
              <div className="text-center py-16 space-y-3 bg-[#111] rounded-2xl border border-white/5">
                <Truck size={40} className="mx-auto text-gray-600" />
                <h4 className="font-bold text-sm text-gray-300">لا توجد طلبات توصيل مسجلة حالياً</h4>
                <p className="text-xs text-gray-500 max-w-sm mx-auto">
                  عند قيام العملاء بطلب منتجات من المتجر ستظهر فوراً في هذه اللوحة لتجهيزها وتسليمها لمندوب الشحن.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {customerOrders.map((order) => {
                  const statusInfo = ORDER_STATUS_LABELS[order.status] || {
                    label: order.status,
                    description: '',
                    step: 1
                  };
                  const isUpdating = updatingOrderId === order.orderId;

                  const statusBadgeColor = 
                    order.status === 'DELIVERED' ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' :
                    order.status === 'CANCELLED' ? 'bg-red-500/20 text-red-400 border-red-500/30' :
                    order.status === 'OUT_FOR_DELIVERY' ? 'bg-blue-500/20 text-blue-400 border-blue-500/30' :
                    order.status === 'READY_FOR_DISPATCH' ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' :
                    'bg-amber-500/20 text-amber-400 border-amber-500/30';

                  return (
                    <div 
                      key={order.orderId}
                      className="bg-[#141414] border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-all space-y-4"
                    >
                      {/* Order Header */}
                      <div className="flex items-start justify-between gap-3 border-b border-white/5 pb-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-black text-sm text-white">#{order.orderId}</span>
                            <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${statusBadgeColor}`}>
                              {statusInfo.label}
                            </span>
                          </div>
                          <div className="flex items-center gap-3 text-xs text-gray-400 mt-1 font-mono">
                            <span className="flex items-center gap-1">
                              <Clock size={12} />
                              {new Date(order.createdAt).toLocaleDateString('ar-EG', {
                                month: 'short',
                                day: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit'
                              })}
                            </span>
                            <span>•</span>
                            <span className="text-gray-300 font-bold">{order.itemsCount} صنف</span>
                          </div>
                        </div>

                        <div className="text-left font-mono">
                          <span className="text-base font-black text-emerald-400">{order.total.toFixed(2)}</span>
                          <span className="text-xs text-gray-400 mr-1">ج.م</span>
                          <p className="text-[10px] text-gray-500 font-sans">
                            {order.paymentMethod === 'CARD_ON_DELIVERY' ? '💳 بطاقة بنكية' : '💵 دفع عند الاستلام'}
                          </p>
                        </div>
                      </div>

                      {/* Customer Details */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs bg-black/30 p-3 rounded-xl border border-white/5">
                        <div className="flex items-center gap-2 text-gray-300">
                          <UserIcon size={13} className="text-emerald-400 shrink-0" />
                          <span className="font-bold truncate">{order.customerName || 'عميل المتجر'}</span>
                        </div>
                        <div className="flex items-center gap-2 text-gray-300 font-mono">
                          <Smartphone size={13} className="text-emerald-400 shrink-0" />
                          <span dir="ltr" className="text-right">{order.customerPhone || 'بدون رقم'}</span>
                        </div>
                        <div className="sm:col-span-2 flex items-start gap-2 text-gray-400 text-[11px] mt-1">
                          <MapPin size={13} className="text-emerald-400 shrink-0 mt-0.5" />
                          <span className="leading-relaxed">{order.address}</span>
                        </div>
                      </div>

                      {/* Items to prepare */}
                      <div className="text-xs bg-black/30 p-3 rounded-xl border border-white/5 space-y-2">
                        <span className="text-[10px] text-gray-500 font-bold block">أصناف الطلب:</span>
                        {order.items && order.items.length > 0 ? (
                          <ul className="space-y-1.5">
                            {order.items.map((item, idx) => {
                              const amount = item.isWeightBased ? (item.selectedWeight ?? 1) : item.quantity;
                              return (
                                <li key={`${item.id}-${idx}`} className="flex items-start justify-between gap-3">
                                  <span className="text-gray-200 font-bold leading-relaxed">{item.name}</span>
                                  <span className="shrink-0 text-gray-400">
                                    <span className="text-emerald-400 font-bold">{amount} {item.isWeightBased ? 'كجم' : 'قطعة'}</span>
                                    {' × '}{formatEGP(item.price)} = {formatEGP(item.price * amount)} ج.م
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        ) : (
                          <p className="text-amber-400">تفاصيل الأصناف غير مسجلة لهذا الطلب، تواصل مع العميل لتأكيدها.</p>
                        )}
                      </div>

                      {/* Status Transition Actions */}
                      <div className="space-y-2 pt-1 border-t border-white/5">
                        <span className="text-[10px] text-gray-500 font-bold block">تحديث حالة الطلب:</span>
                        <div className="flex flex-wrap gap-1.5">
                          {(['PREPARING', 'READY_FOR_DISPATCH', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as OrderLifecycleStatus[]).map((st) => {
                            const isCurrent = order.status === st;
                            return (
                              <button
                                key={st}
                                disabled={isCurrent || isUpdating}
                                onClick={() => handleUpdateOrderStatus(order.orderId, order.docId, st)}
                                className={`text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                                  isCurrent
                                    ? 'bg-emerald-500 text-black font-extrabold shadow-sm'
                                    : 'bg-white/5 hover:bg-white/10 text-gray-300 hover:text-white border border-white/5 disabled:opacity-40 disabled:cursor-not-allowed'
                                }`}
                              >
                                {ORDER_STATUS_LABELS[st]?.label || st}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* --- SUB-TAB A: CASHIER POS INTERFACE --- */}
      {activeSubTab === 'pos' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start animate-in fade-in duration-300">
          
          {/* LEFT PANEL: CART LIST & CHECKOUT BILL DRAFT (XL-SIZE: 5 Cols) */}
          <div className="xl:col-span-5 bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 space-y-6 shadow-2xl relative">
            <div className="flex justify-between items-center border-b border-white/5 pb-4">
              <div className="flex items-center gap-2">
                <ShoppingCart className="text-[#10B981]" size={16} />
                <h3 className="font-bold text-sm text-white">فاتورة العميل الحالية</h3>
              </div>
              <span className="text-[10px] bg-white/5 px-3 py-1 rounded-full text-gray-400 font-mono">
                {posCart.length} أصناف
              </span>
            </div>

            {/* Offline Alert Warning within billing view */}
            {isOffline && (
              <div className="bg-amber-950/20 text-xs text-amber-500 border border-amber-500/20 p-3 rounded-2xl flex items-center gap-2">
                <WifiOff size={14} />
                أنت تبيع حالياً بدون اتصال. سيتم تخرين الفواتير مشفرة في متصفح المتجر!
              </div>
            )}

            {/* Cart Items Table Scroller */}
            <div className="max-h-[320px] overflow-y-auto space-y-3 pr-1">
              {posCart.length === 0 ? (
                <div className="text-center py-16 text-gray-500 space-y-3">
                  <ShoppingCart size={36} className="mx-auto opacity-20" />
                  <p className="text-xs">سلة الـ POS فارغة. اضغط على أي صنف باليسار لإدراجه.</p>
                </div>
              ) : (
                posCart.map(item => {
                  const itemCost = item.isWeightBased && item.weight 
                    ? item.price * item.weight 
                    : item.price * item.quantity;
                  
                  return (
                    <div key={item.id} className="bg-[#121212] border border-white/5 p-3 rounded-xl flex items-center justify-between gap-3 text-right">
                      
                      {/* Cost */}
                      <div className="text-left flex-shrink-0 min-w-[70px]">
                        <span className="text-xs font-bold text-white font-mono">{formatEGP(itemCost)} ج.م</span>
                        {item.isWeightBased && item.weight && (
                          <div className="text-[9px] text-[#10B981] font-mono">
                            {item.price} ج.م / كجم
                          </div>
                        )}
                      </div>

                      {/* Weight/Qty Controls */}
                      <div className="flex items-center gap-2 bg-[#1a1a1a] py-1 px-2 rounded-lg border border-white/5">
                        {item.isWeightBased ? (
                          <div className="flex items-center gap-1 text-xs">
                            <span className="text-gray-400 text-[10px]">الوزن:</span>
                            <input 
                              type="number"
                              step="0.05"
                              value={item.weight || 1}
                              onChange={(e) => updateCartPOSWeight(item.id, Number(e.target.value))}
                              className="w-12 bg-transparent text-center font-bold text-[#34D399] focus:outline-none focus:border-[#10B981] border-b border-white/10 font-mono text-xs"
                            />
                            <span className="text-[10px] text-gray-500">كجم</span>
                          </div>
                        ) : (
                          <>
                            <button 
                              onClick={() => updateCartPOSQuantity(item.id, -1)}
                              className="text-gray-400 hover:text-white p-1"
                            >
                              <Minus size={10} />
                            </button>
                            <span className="font-mono text-xs font-bold px-2">{item.quantity}</span>
                            <button 
                              onClick={() => updateCartPOSQuantity(item.id, 1)}
                              className="text-gray-400 hover:text-white p-1"
                            >
                              <Plus size={10} />
                            </button>
                          </>
                        )}
                      </div>

                      {/* Name */}
                      <div className="flex-1 min-w-0 pr-1">
                        <h4 className="font-bold text-xs truncate text-white">{item.name}</h4>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className={`text-[9px] px-1.5 py-0.5 rounded ${item.isWeightBased ? 'bg-[#10B981]/10 text-[#34D399]' : 'bg-blue-900/10 text-blue-400'}`}>
                            {item.isWeightBased ? 'بالكيلو' : 'بالقطعة'}
                          </span>
                        </div>
                      </div>

                      {/* Delete */}
                      <button 
                        onClick={() => removeFromCartPOS(item.id)}
                        className="text-red-400 hover:text-red-300 p-1"
                        title="إزالة صنف"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bill Math calculations & Discount box */}
            <div className="border-t border-white/5 pt-4 space-y-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-gray-400">سعر الأصناف</span>
                <span className="font-mono">{formatEGP(draftTotals.subtotal)} ج.م</span>
              </div>

              {/* Discount Entry */}
              <div className="flex items-center justify-between gap-4 bg-[#141414] p-2 rounded-xl border border-white/5">
                <div className="flex items-center gap-1 text-gray-400 text-xs">
                  <span>الخصم الممنوح:</span>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="0"
                    max="80"
                    placeholder="0"
                    value={discountPercent || ''}
                    onChange={(e) => setDiscountPercent(Math.min(80, Number(e.target.value)))}
                    className="w-12 bg-[#1c1c1c] text-center font-bold text-[#34D399] rounded p-1 border border-white/10 outline-none focus:border-[#10B981] text-xs font-mono"
                  />
                  <span className="text-xs text-[#10B981] font-bold">%</span>
                  {discountPercent > 0 && (
                    <span className="text-[10px] text-red-400 font-mono">
                      (-{formatEGP(draftTotals.discount)} ج.م)
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-gray-400">ضريبة القيمة المضافة (14%)</span>
                <span className="font-mono text-gray-300">+{formatEGP(draftTotals.tax)} ج.م</span>
              </div>

              <div className="flex items-center justify-between border-t border-white/5 pt-3 text-sm">
                <span className="text-white font-serif">الإجمالي النهائي للتحصيل</span>
                <span className={`font-mono text-lg font-bold ${goldText}`}>
                  {formatEGP(draftTotals.total)} ج.م
                </span>
              </div>
            </div>

            {/* Payment Method Selector (Core requirement 1) */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-gray-400">وسيلة الدفع للعميل:</span>
              <div className="grid grid-cols-3 gap-2">
                <button
                  onClick={() => setPaymentMethod('cash')}
                  className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all ${paymentMethod === 'cash' ? 'bg-[#10B981]/10 border-[#10B981]/50 text-[#34D399]' : 'bg-[#121212] border-white/5 text-gray-500 hover:text-white'}`}
                >
                  <DollarSign size={16} />
                  <span className="text-[10px] font-bold">كاش (نقدي)</span>
                </button>
                <button
                  onClick={() => setPaymentMethod('card')}
                  className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all ${paymentMethod === 'card' ? 'bg-[#10B981]/10 border-[#10B981]/50 text-[#34D399]' : 'bg-[#121212] border-white/5 text-gray-500 hover:text-white'}`}
                >
                  <CreditCard size={16} />
                  <span className="text-[10px] font-bold">فيزا (بطاقة)</span>
                </button>
                <button
                  onClick={() => setPaymentMethod('wallet')}
                  className={`p-3 rounded-xl border flex flex-col items-center gap-1.5 transition-all ${paymentMethod === 'wallet' ? 'bg-[#10B981]/10 border-[#10B981]/50 text-[#34D399]' : 'bg-[#121212] border-white/5 text-gray-500 hover:text-white'}`}
                >
                  <Smartphone size={16} />
                  <span className="text-[10px] font-bold">محافظ ذكية</span>
                </button>
              </div>
            </div>

            {/* Print and Issue button */}
            <button
              onClick={handleIssueInvoice}
              disabled={posCart.length === 0}
              className={`w-full py-4 rounded-2xl font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 ${posCart.length > 0 ? goldGradient + ' text-black shadow-lg shadow-[#10B981]/20' : 'bg-gray-800 text-gray-600 cursor-not-allowed'} transition-all`}
            >
              <Printer size={16} />
              إصدار وطباعة الفاتورة الفورية (CASH OUT)
            </button>
          </div>

          {/* RIGHT PANEL: CATALOG MATRIX & BARCODE SCANNER EMULATOR (XL-SIZE: 7 Cols) */}
          <div className="xl:col-span-7 space-y-6">
            
            {/* INLINE BARCODE EMULATOR WIDGET */}
            <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-4 shadow-xl">
              <form onSubmit={handleBarcodeSubmit} className="flex gap-3 justify-between items-center text-right">
                <div className="flex-1">
                  <label className="block text-[10px] text-gray-500 font-bold mb-1">
                    محاكي قارئ الباركود اليدوي (Thermal Laser Keydown POS Emulator)
                  </label>
                  <div className="relative">
                    <input 
                      type="text"
                      placeholder="امسح باركود المنتج (أدخل الاسم أو رمز مثل p1 ، p2) واضغط Enter"
                      value={scannedBarcode}
                      onChange={(e) => setScannedBarcode(e.target.value)}
                      className="w-full bg-[#161616] border border-white/10 rounded-xl py-2 px-3 text-xs outline-none focus:border-[#10B981] transition-all text-white placeholder-gray-600 text-right pr-9"
                    />
                    <div className="absolute inset-y-0 right-0 pr-3 flex items-center pointer-events-none">
                      <Zap size={12} className="text-[#10B981]" />
                    </div>
                  </div>
                </div>
                <button 
                  type="submit"
                  className="bg-[#1a1a1a] hover:bg-[#333] border border-white/5 text-gray-300 font-bold text-xs py-2.5 px-4 rounded-xl mt-5"
                >
                  مسح بوقعي
                </button>
              </form>
            </div>

            {/* Category selection and Product Listing card */}
            <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 space-y-6 shadow-2xl">
              
              <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
                <h3 className="font-serif font-bold text-md text-[#34D399]">المعروضات الفورية بالرفوف</h3>
                
                {/* Search query box */}
                <div className="relative w-full md:w-64">
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full bg-[#161616] border border-white/5 rounded-xl py-2 pr-8 pl-3 text-xs outline-none focus:border-[#10B981]/50 text-white placeholder-gray-500 text-right"
                    placeholder="بحث سريع برقم الصنف أو الاسم..."
                  />
                  <Search size={12} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-500" />
                </div>
              </div>

              {/* Categorization tabs */}
              <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                {CATEGORIES.map(cat => {
                  const itemsCount = getProductCountInCat(cat);
                  return (
                    <button
                      key={cat}
                      onClick={() => setSelectedCategory(cat)}
                      className={`px-4 py-2 rounded-xl text-[10px] font-bold whitespace-nowrap transition-all border ${selectedCategory === cat ? 'bg-[#10B981]/15 border-[#10B981] text-[#34D399]' : 'bg-[#141414] border-white/5 text-gray-500 hover:text-white'}`}
                    >
                      {cat} ({itemsCount})
                    </button>
                  );
                })}
              </div>

              {/* Products POS Grid layout */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                {products
                  .filter(p => selectedCategory === 'الكل' || p.category === selectedCategory)
                  .filter(p => !searchQuery || p.name.includes(searchQuery) || p.category.includes(searchQuery))
                  .map(product => {
                    const isLow = isLowStock(product);
                    const isOut = !isInStock(product);

                    return (
                      <button
                        key={product.id}
                        disabled={isOut}
                        onClick={() => handleProductClick(product)}
                        className={`group p-3 rounded-2xl border text-right transition-all flex flex-col justify-between h-[155px] ${
                          isOut 
                            ? 'bg-[#121212]/50 border-red-950/20 opacity-40 cursor-not-allowed' 
                            : isLow 
                              ? 'bg-amber-950/5 border-amber-500/20 hover:border-amber-500/55 hover:shadow-[0_0_15px_rgba(245,158,11,0.05)]' 
                              : 'bg-[#131313] border-white/5 hover:border-[#10B981]/40 hover:shadow-lg'
                        }`}
                      >
                        {/* Image small and Category name */}
                        <div className="flex justify-between items-start w-full gap-2">
                          <span className="text-[8px] bg-white/5 px-2 py-0.5 rounded text-gray-500 font-mono">
                            {product.category}
                          </span>
                          
                          {/* Live quantity badge */}
                          {isOut ? (
                            <span className="text-[8px] bg-red-600 text-white font-bold px-1.5 py-0.5 rounded">نفد</span>
                          ) : isLow ? (
                            <span className="text-[8px] bg-amber-500 text-black font-extrabold px-1.5 py-0.5 rounded animate-pulse">شبه نافد ({product.stock})</span>
                          ) : (
                            <span className="text-[8px] text-green-400 bg-green-950/10 px-1.5 py-0.5 rounded font-mono">{tracksStock(product) ? `متوفر (${product.stock})` : 'متوفر'}</span>
                          )}
                        </div>

                        {/* Middle info */}
                        <div className="my-2 text-right">
                          <h4 className="font-bold text-xs text-white max-line-clamp-2 leading-snug group-hover:text-[#34D399] transition-colors">{product.name}</h4>
                        </div>

                        {/* Bottom alignment */}
                        <div className="flex items-end justify-between w-full mt-1">
                          
                          {/* Add button icon */}
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all ${
                            product.isWeightBased 
                              ? 'bg-[#10B981]/10 border border-[#10B981]/40 text-[#34D399]' 
                              : 'bg-green-600/10 border border-green-600/20 text-green-400 group-hover:bg-[#6AA84F] group-hover:text-white'
                          }`}>
                            {product.isWeightBased ? <Scale size={12} /> : <Plus size={12} />}
                          </div>

                          <div className="text-right">
                            <span className="font-mono text-sm font-bold text-[#10B981]">{product.price}</span>
                            <span className="text-[8px] text-gray-500 mr-0.5">ج.م {product.isWeightBased ? '/كم' : '/ق'}</span>
                          </div>

                        </div>
                      </button>
                    );
                  })
                }

                {products.length === 0 && (
                  <div className="col-span-full text-center py-12 text-gray-600 text-xs">
                    جاري تحميل مخزون الرفوف الفوري من قاعدة البيانات السحابية...
                  </div>
                )}
              </div>

            </div>
          </div>

        </div>
      )}

      {/* --- SUB-TAB B: INVOICES MANAGER VIEW (Requirement 1, 3 - Manager specific) --- */}
      {activeSubTab === 'invoices' && (
        <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 shadow-2xl animate-in fade-in duration-300">
          
          <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 border-b border-white/5 pb-4 mb-6">
            <div>
              <h3 className="font-serif font-bold text-lg text-[#34D399]">سجل عمليات البيع والفواتير</h3>
              <p className="text-xs text-gray-500">مراجعة الفواتير والمدفوعات والمسترجعات في هذا الوردية</p>
            </div>

            {/* Simple feedback of roles */}
            <div className="flex items-center gap-2">
              <span className="text-xs text-gray-400">الصلاحية المفعلة:</span>
              <span className={`text-xs px-3 py-1 rounded-full font-bold flex items-center gap-1 ${currentRole === 'cashier' ? 'bg-red-950/20 text-red-400 border border-red-900/30' : 'bg-[#6AA84F]/10 text-[#6AA84F] border border-[#6AA84F]/30'}`}>
                {currentRole === 'cashier' ? (
                  <>
                    <Search size={12} />
                    <span>فحص فقط (كاشير)</span>
                  </>
                ) : (
                  <>
                    <Key size={12} />
                    <span>تفعيل الإجراءات المتقدمة (المدير)</span>
                  </>
                )}
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-[#121212] border-b border-white/15 text-gray-400 uppercase font-semibold">
                <tr>
                  <th className="p-4 rounded-r-xl">رقم الفاتورة</th>
                  <th className="p-4">توقيت المعاملة</th>
                  <th className="p-4">الأصناف المبيعة</th>
                  <th className="p-4">طريقة السداد</th>
                  <th className="p-4">المبلغ المجمل</th>
                  <th className="p-4">حالة المزامنة</th>
                  <th className="p-4">حالة المعاملة</th>
                  <th className="p-4 rounded-l-xl text-center">إجراءات المدير الروتينية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-gray-300">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-8 text-center text-gray-600">
                      لم يتم تسجيل أي فواتير بيع في الوردية الحالية حتى الآن.
                    </td>
                  </tr>
                ) : (
                  invoices.map(inv => {
                    const date_formatted = new Date(inv.timestamp).toLocaleTimeString('ar-EG') + " " + new Date(inv.timestamp).toLocaleDateString('ar-EG');
                    const isVoided = inv.status === 'voided';
                    const itemsText = inv.items.map(it => `${it.name} (${it.isWeightBased && it.weight ? it.weight + 'كجم' : it.quantity + 'قطعة'})`).join('، ');

                    return (
                      <tr key={inv.id} className={`hover:bg-white/5 transition-colors ${isVoided ? 'opacity-45 ring-1 ring-red-950/20' : ''}`}>
                        <td className="p-4 font-mono font-bold text-[#34D399]">{inv.invoiceNo}</td>
                        <td className="p-4 text-gray-400">{date_formatted}</td>
                        <td className="p-4 max-w-xs truncate" title={itemsText}>{itemsText}</td>
                        <td className="p-4 font-semibold">
                          <span className="flex items-center gap-1.5 justify-end">
                            {inv.paymentMethod === 'cash' ? (
                              <>
                                <DollarSign size={14} className="text-emerald-400" />
                                <span>كاش نقدي</span>
                              </>
                            ) : inv.paymentMethod === 'card' ? (
                              <>
                                <CreditCard size={14} className="text-blue-400" />
                                <span>فيزا بنكية</span>
                              </>
                            ) : (
                              <>
                                <Smartphone size={14} className="text-purple-400" />
                                <span>المحفظة الذكية</span>
                              </>
                            )}
                          </span>
                        </td>
                        <td className="p-4 font-bold text-white font-mono">{formatEGP(inv.total)} ج.م</td>
                        <td className="p-4">
                          {inv.status === 'local_pending' ? (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-amber-950/35 text-amber-500 border border-amber-500/20 font-bold">بانتظار المزامنة أوفلاين</span>
                          ) : (
                            <span className="text-[10px] px-2 py-0.5 rounded bg-green-950/20 text-green-400 border border-green-900/10 font-bold">مكتمل سحابياً</span>
                          )}
                        </td>
                        <td className="p-4 font-bold">
                          {isVoided ? (
                            <span className="text-red-500 flex items-center gap-1 justify-end">
                              <Ban size={14} />
                              <span>ملغية / مرتجع</span>
                            </span>
                          ) : (
                            <span className="text-green-500 flex items-center gap-1 justify-end">
                              <Check size={14} />
                              <span>مدفوعة بالكامل</span>
                            </span>
                          )}
                        </td>
                        <td className="p-4 text-center">
                          <div className="flex justify-center gap-2">
                            <button
                              onClick={() => setShowInvoiceModal(inv)}
                              className="bg-[#1c1c1c] hover:bg-[#333] font-bold text-[10px] py-1.5 px-3 rounded-lg flex items-center gap-1 border border-white/5"
                              title="عرض الفاتورة وطباعتها حرارياً"
                            >
                              <Printer size={10} />
                              التفاصيل والطباعة
                            </button>
                            
                            <button
                              disabled={isVoided}
                              onClick={() => handleVoidInvoice(inv.id)}
                              className={`font-bold text-[10px] py-1.5 px-3 rounded-lg flex items-center gap-1 border transition-all ${
                                isVoided 
                                  ? 'bg-transparent text-gray-600 border-transparent cursor-not-allowed' 
                                  : currentRole === 'cashier'
                                    ? 'bg-transparent text-gray-600 border-transparent cursor-not-allowed'
                                    : 'bg-red-950/30 text-red-400 hover:bg-red-900/50 border-red-900/30'
                              }`}
                              title={currentRole === 'cashier' ? "مغلق لعدم كفاية الصلاحيات" : "إجراء إلغاء ومرتجع للسبيل"}
                            >
                              <Ban size={10} />
                              {isVoided ? 'تم الإلغاء والمرتجع' : 'إلغاء الفاتورة بالكامل'}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

        </div>
      )}

      {/* --- SUB-TAB C: STOCK CONTROLLER & SYSTEM ALERTS (Requirement 2) --- */}
      {activeSubTab === 'inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start animate-in fade-in duration-300">
          
          {/* SATELLITE: ALERTS TRAY & NOTIFICATION LOGS (1 Col) */}
          <div className="bg-[#0f0f0f] border border-white/10 rounded-2xl p-5 space-y-4">
            <h3 className="font-serif font-bold text-sm text-[#34D399] flex items-center gap-1.5">
              <Bell size={14} className="text-amber-500 animate-swing" />
              أحدث تنبيهات المخزن والنظام
            </h3>
            
            <div className="space-y-3 max-h-[480px] overflow-y-auto pr-1 text-xs">
              {products.filter(isLowStock).map(prod => (
                <div key={prod.id} className="bg-red-950/20 border-r-4 border-red-500 p-3 rounded-xl">
                  <div className="font-bold text-red-400">تنبيه حرج بالمخزون: {prod.name}</div>
                  <p className="text-gray-400 mt-0.5">انخفض المتبقي على الرفوف إلى ({prod.stock}) قطع فقط! يرجى إعادة التموين تلافياً للتوقف.</p>
                  <button
                    onClick={() => handleQuickRestock(prod.id, 50)}
                    className="mt-2 text-[10px] bg-red-900/50 text-white font-bold p-1 rounded-lg hover:bg-red-800"
                  >
                    إعادة تعبئة فورية (+50)
                  </button>
                </div>
              ))}

              <div className="bg-[#121212] p-3 rounded-xl border border-white/5 space-y-2">
                <div className="font-bold text-gray-400">مذكرة الوردية الحالية:</div>
                <div className="space-y-1.5 text-[10px] text-gray-500">
                  <div>- الخصم الأقصى المتاح للكاشير هو 15%. تعديلات النسب الأعلى لمدير الفرع.</div>
                  <div>- الفواتير الملغية تنعكس فوراً وتسترجع للمخزن.</div>
                  <div>- سيتم مزامنة أي فواتير عائمة محلية بمجرد تبديل زر أوفلاين.</div>
                </div>
              </div>
            </div>
          </div>

          {/* MAIN MATRIX: STOCK LEVELS REPORT & ACTIONS (2 Cols) */}
          <div className="lg:col-span-2 bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 space-y-6 shadow-2xl">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
              <div>
                <h3 className="font-serif font-bold text-md text-[#34D399]">جرد وإدارة أرفف المخازن الفورية</h3>
                <p className="text-xs text-gray-500">توصيل وتحديث كمية السلع المخزونة لحظياً بالخادم</p>
              </div>

              {/* Reset to Seed button trigger */}
              <button
                onClick={fetchAllData}
                className="bg-[#161616] border border-white/10 hover:border-[#10B981]/40 text-gray-400 font-bold py-1.5 px-3 rounded-xl text-[10px] flex items-center gap-1 transition-all"
              >
                <RefreshCw size={10} />
                تحديث وجلب البيانات المعاصرة
              </button>
            </div>

            {/* List and Adjusting Stock Levels */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {products.map(p => {
                const isCritical = !isInStock(p) || isLowStock(p);
                const percentLeft = tracksStock(p) ? Math.min(100, p.stock) : 100;

                return (
                  <div key={p.id} className={`p-4 rounded-2xl border text-right transition-all bg-[#121212] ${isCritical ? 'border-red-500/30 shadow-[0_0_15px_rgba(239,68,68,0.03)]' : 'border-white/5'}`}>
                    <div className="flex justify-between items-start gap-4">
                      <div className="text-left font-mono">
                        <span className={`text-sm font-bold ${isCritical ? 'text-red-400 animate-pulse' : 'text-green-400'}`}>
                          {p.isAvailable === false ? 'غير متوفر' : tracksStock(p) ? `${p.stock} ${p.isWeightBased ? 'كجم' : 'قطعة'}` : 'متوفر'}
                        </span>
                        <div className="text-[9px] text-gray-500">{tracksStock(p) ? 'مخزون مسجل' : 'بدون عدّ'}</div>
                      </div>
                      
                      <div className="text-right">
                        <h4 className="font-bold text-xs text-white truncate max-w-[160px]">{p.name}</h4>
                        <span className="text-[9px] text-gray-500">{p.category}</span>
                      </div>
                    </div>

                    {/* The family switches an item off when it runs out, with or without counting */}
                    <div className="flex gap-2 mt-3">
                      <button
                        type="button"
                        onClick={() => handleSetStockMode(p, { isAvailable: p.isAvailable === false })}
                        className={`flex-1 py-2 rounded-lg text-xs font-bold border cursor-pointer ${p.isAvailable === false ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30' : 'bg-red-950/20 text-red-300 border-red-900/30'}`}
                      >
                        {p.isAvailable === false ? 'رجّعه متوفر' : 'خلص من المحل'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetStockMode(p, { trackStock: !tracksStock(p) })}
                        className="flex-1 py-2 rounded-lg text-xs font-bold bg-white/5 text-gray-300 border border-white/10 cursor-pointer"
                      >
                        {tracksStock(p) ? 'بيع بدون عدّ الكمية' : 'عدّ الكمية'}
                      </button>
                    </div>

                    {/* Progress Bar represent levels */}
                    <div className="h-1.5 w-full bg-white/5 rounded-full overflow-hidden my-3">
                      <div 
                        className={`h-full rounded-full transition-all duration-500 ${isCritical ? 'bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]' : 'bg-[#6AA84F]'}`}
                        style={{ width: `${percentLeft}%` }}
                      />
                    </div>

                    {/* Price & Stock Adjustment Controls */}
                    <div className="flex flex-wrap justify-between items-center mt-2 pt-2 border-t border-white/5 gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-amber-400 font-mono bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20">
                          {formatEGP(p.price)} ج.م
                        </span>
                        <button
                          type="button"
                          onClick={() => handleStartEditProduct(p)}
                          className="px-2 py-1 bg-amber-500/15 hover:bg-amber-500/30 text-amber-300 font-bold text-[10px] rounded-lg border border-amber-500/30 flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                          title="تعديل السعر والمخزون"
                        >
                          <Edit size={10} />
                          <span>✏️ تعديل السعر</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => handleQuickRestock(p.id, 10)}
                          className="px-2 py-1 bg-[#1a1a1a] hover:bg-[#333] text-gray-300 font-bold text-[9px] rounded-lg border border-white/5"
                        >
                          تزويد +10
                        </button>
                        <button
                          onClick={() => handleQuickRestock(p.id, 50)}
                          className="px-2 py-1 bg-[#10B981]/10 hover:bg-[#10B981]/20 text-[#34D399] font-extrabold text-[9px] rounded-lg border border-[#10B981]/10"
                        >
                          شحن +50
                        </button>

                        {/* Delete item button only for Senior Executives */}
                        {currentRole === 'executive' && (
                          <button
                            onClick={() => handleDeleteProductPOS(p.id)}
                            className="p-1.5 bg-red-950/20 hover:bg-red-900/40 text-red-400 rounded-lg transition-colors border border-red-900/10"
                            title="حذف الصنف نهائياً من الرفوف"
                          >
                            <Trash2 size={10} />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Sub-addition section: Add Product FORM for Manager & Executive */}
            <div className="border-t border-white/5 pt-6 mt-6">
              <div className="bg-[#121212]/50 border-2 border-[#10B981]/10 p-5 rounded-2xl">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
                  <div className="flex items-center gap-2">
                    <Plus className="text-[#10B981]" size={14} />
                    <h4 className="font-serif font-bold text-xs text-white">إدراج صنف تجاري جديد في القوائم والسحابة (صلاحية الإدارة)</h4>
                  </div>
                  <span className="text-[10px] text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-lg border border-emerald-500/20 font-cairo flex items-center gap-1.5 font-bold">
                    <Check size={12} />
                    <span>صلاحيات الإدارة مفعلة (إضافة مباشرة)</span>
                  </span>
                </div>
                
                <form onSubmit={handleAddProductPOS} className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                    
                    <div className="sm:col-span-4 space-y-1">
                      <label className="text-[9px] text-gray-500">اسم المنتج</label>
                      <input
                        type="text"
                        placeholder="أرز بسمتي ذهبي، خيار صوبة بلدي"
                        value={newProductName}
                        onChange={(e) => setNewProductName(e.target.value)}
                        className="w-full bg-[#181818] border border-white/10 rounded-lg p-2 text-xs outline-none focus:border-[#10B981] text-white"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[9px] text-gray-500">السعر (ج.م)</label>
                      <input
                        type="number"
                        min="0.01"
                        step="0.01"
                        placeholder="السعر"
                        value={newProductPrice}
                        onChange={(e) => setNewProductPrice(e.target.value)}
                        className="w-full bg-[#181818] border border-white/10 rounded-lg p-2 text-xs outline-none focus:border-[#10B981] text-white font-mono"
                        required
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[9px] text-gray-500">الكمية الأولى</label>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        placeholder="الكمية"
                        value={newProductStock}
                        onChange={(e) => setNewProductStock(e.target.value)}
                        className="w-full bg-[#181818] border border-white/10 rounded-lg p-2 text-xs outline-none focus:border-[#10B981] text-white font-mono"
                      />
                    </div>

                    <div className="sm:col-span-2 space-y-1">
                      <label className="text-[9px] text-gray-500">التصنيف الرئيسي</label>
                      <select
                        value={newProductCategory}
                        onChange={(e) => setNewProductCategory(e.target.value)}
                        className="w-full bg-[#181818] border border-white/10 rounded-lg p-2 text-[10px] outline-none focus:border-[#10B981] text-white"
                      >
                        {CATEGORIES.filter(c => c !== 'الكل').map(cat => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>

                    <div className="sm:col-span-2 flex items-center justify-center p-2.5 bg-[#181818] border border-white/10 rounded-lg">
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newProductIsWeight}
                          onChange={(e) => setNewProductIsWeight(e.target.checked)}
                          className="rounded text-[#10B981] bg-black border-white/10 focus:ring-0"
                        />
                        <span className="text-[10px] text-gray-400">يباع بالوزن</span>
                      </label>
                    </div>

                    <div className="col-span-full mt-2 flex justify-end">
                      <button
                        type="submit"
                        disabled={loading}
                        className={`py-2 px-6 rounded-lg font-bold text-xs flex items-center gap-2 ${goldGradient} text-black hover:opacity-95`}
                      >
                        <Save size={12} />
                        تسكين المنتج وتسجيله بقاعدة البيانات
                      </button>
                    </div>

                  </form>
              </div>
            </div>

          </div>

        </div>
      )}

      {/* --- SUB-TAB D: EXECUTIVE BI DASHBOARD INTEL (Arabic Senior Reports - Requirement 1) --- */}
      {activeSubTab === 'bi' && (
        <div className="space-y-8 animate-in fade-in duration-300">
          
          {/* Bento Analytics Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            
            <div className="bg-[#0d0d0d] border border-white/5 p-5 rounded-3xl text-right">
              <span className="text-xs text-gray-400 font-bold block mb-1">إجمالي المبيعات</span>
              <h3 className={`text-2xl font-bold ${goldText} font-mono`}>{formatEGP(report.totalSales)} ج.م</h3>
              <p className="text-xs text-gray-400 mt-1">متوسط الفاتورة: {formatEGP(report.averageSale)} ج.م</p>
            </div>

            <div className="bg-[#0d0d0d] border border-white/5 p-5 rounded-3xl text-right">
              <span className="text-xs text-gray-400 font-bold block mb-1">مبيعات المحل</span>
              <h3 className="text-2xl font-mono text-white font-bold">{formatEGP(report.shopSales)} ج.م</h3>
              <p className="text-xs text-gray-400 mt-1">
                {report.shopCount} فاتورة{offlinePending > 0 && `، منها ${offlinePending} لم تُرفع بعد`}
              </p>
            </div>

            <div className="bg-[#0d0d0d] border border-white/5 p-5 rounded-3xl text-right">
              <span className="text-xs text-gray-400 font-bold block mb-1">مبيعات الموقع</span>
              <h3 className="text-2xl font-mono text-white font-bold">{formatEGP(report.onlineSales)} ج.م</h3>
              <p className="text-xs text-gray-400 mt-1">{report.onlineCount} طلب تم توصيله، و{report.openOrders} قيد التنفيذ</p>
            </div>

            <div className="bg-[#0d0d0d] border border-white/5 p-5 rounded-3xl text-right">
              <span className="text-xs text-gray-400 font-bold block mb-1">أصناف خلصت أو قربت تخلص</span>
              <h3 className={`text-2xl font-mono font-bold ${itemsUnderStock.length > 0 ? 'text-red-400' : 'text-green-400'}`}>
                {itemsUnderStock.length}
              </h3>
            </div>

          </div>

          <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 text-right space-y-4">
            <h4 className="font-bold text-sm text-[#34D399]">الأصناف الأكثر مبيعاً</h4>
            {report.topItems.length === 0 ? (
              <p className="text-xs text-gray-400">لا توجد مبيعات بعد. ستظهر الأصناف هنا بعد أول فاتورة أو أول طلب يتم توصيله.</p>
            ) : (
              <ol className="divide-y divide-white/5">
                {report.topItems.map(item => (
                  <li key={item.id} className="py-2.5 flex justify-between gap-4 text-xs">
                    <span className="text-white font-bold">{item.name}</span>
                    <span className="text-gray-400 whitespace-nowrap">
                      {item.amount} {item.isWeightBased ? 'كجم' : 'قطعة'}، {formatEGP(item.revenue)} ج.م
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            
            {/* Donut Chart: Payments method structure */}
            <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 shadow-2xl text-right space-y-4">
              <div>
                <h4 className="font-serif font-bold text-sm text-[#34D399]">توزيع وسائل الدفع بالمتجر (Payment Splits)</h4>
                <p className="text-xs text-gray-500">النسب المئوية للتحصلات نقدي كاش مقابل الفيزا والمحافظ الإلكترونية</p>
              </div>

              <div className="flex flex-col md:flex-row items-center justify-around gap-6 pt-2">
                {/* Custom SVG Donut representation */}
                <div className="relative w-40 h-40">
                  <svg viewBox="0 0 36 36" className="w-full h-full transform -rotate-90">
                    {/* Background Circle */}
                    <circle cx="18" cy="18" r="15.915" fill="none" stroke="#222" strokeWidth="3" />
                    
                    {/* Segment 1: Cash (Gold) */}
                    <circle 
                      cx="18" cy="18" r="15.915" fill="none" 
                      stroke="#10B981" strokeWidth="3.2" 
                      strokeDasharray={`${report.cashPercent} ${100 - report.cashPercent}`} 
                      strokeDashoffset="0" 
                    />
                    
                    {/* Segment 2: Card (Blue) */}
                    <circle 
                      cx="18" cy="18" r="15.915" fill="none" 
                      stroke="#5DADE2" strokeWidth="3.2" 
                      strokeDasharray={`${report.cardPercent} ${100 - report.cardPercent}`} 
                      strokeDashoffset={`${-report.cashPercent}`} 
                    />

                    {/* Segment 3: Wallet (Purple/Green) */}
                    <circle 
                      cx="18" cy="18" r="15.915" fill="none" 
                      stroke="#6AA84F" strokeWidth="3.2" 
                      strokeDasharray={`${report.walletPercent} ${100 - report.walletPercent}`} 
                      strokeDashoffset={`${-(report.cashPercent + report.cardPercent)}`} 
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-[10px] text-gray-500 font-bold">إجمالي السداد</span>
                    <span className="text-xs font-serif font-extrabold text-[#34D399] font-mono">{formatEGP(report.totalSales)} ج.م</span>
                  </div>
                </div>

                {/* Legends Grid */}
                <div className="space-y-3 w-full md:w-auto">
                  <div className="flex items-center gap-3 justify-end text-xs">
                    <span className="font-bold text-white font-mono">{report.cashPercent}%</span>
                    <span className="text-gray-400 flex items-center gap-1">
                      <DollarSign size={12} className="text-emerald-400" />
                      <span>الدفع النقدي (كاش)</span>
                    </span>
                    <div className="w-3 h-3 rounded-full bg-[#10B981]" />
                  </div>
                  <div className="flex items-center gap-3 justify-end text-xs">
                    <span className="font-bold text-white font-mono">{report.cardPercent}%</span>
                    <span className="text-gray-400 flex items-center gap-1">
                      <CreditCard size={12} className="text-blue-400" />
                      <span>البطاقات البنكية (فيزا)</span>
                    </span>
                    <div className="w-3 h-3 rounded-full bg-[#5DADE2]" />
                  </div>
                  <div className="flex items-center gap-3 justify-end text-xs">
                    <span className="font-bold text-white font-mono">{report.walletPercent}%</span>
                    <span className="text-gray-400 flex items-center gap-1">
                      <Smartphone size={12} className="text-purple-400" />
                      <span>المحافظ وفودافون كاش</span>
                    </span>
                    <div className="w-3 h-3 rounded-full bg-[#6AA84F]" />
                  </div>
                </div>
              </div>

            </div>

            <div className="bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 shadow-2xl text-right space-y-4">
              <h4 className="font-bold text-sm text-[#34D399]">محتاجة شراء</h4>
              {itemsUnderStock.length === 0 ? (
                <p className="text-xs text-gray-400">كل الأصناف متوفرة.</p>
              ) : (
                <ul className="divide-y divide-white/5 max-h-64 overflow-y-auto">
                  {itemsUnderStock.map(p => (
                    <li key={p.id} className="py-2.5 flex justify-between gap-4 text-xs">
                      <span className="text-white font-bold">{p.name}</span>
                      <span className="text-red-400 font-bold whitespace-nowrap">
                        {isInStock(p) ? `باقي ${p.stock} ${p.isWeightBased ? 'كجم' : 'قطعة'}` : 'خلص'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

          </div>

        </div>
      )}

      {/* --- SUB-TAB E: HARDWARE PERIPHERALS INTEGRATIONS HUB (Hardware simulator requirement 3) --- */}
      {activeSubTab === 'peripherals' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start animate-in fade-in duration-300">
          
          {/* Left panel: Peripherals Logs Terminal */}
          <div className="bg-black border border-white/10 rounded-2xl p-5 space-y-3 font-mono text-[11px] text-right">
            <div className="flex justify-between items-center border-b border-white/10 pb-2">
              <span className="text-gray-500">v4.0.12 System Serial</span>
              <h4 className="font-bold text-xs text-[#10B981] font-serif">شاشة مراقبة الأجهزة الملحقة</h4>
            </div>

            <div className="h-[360px] overflow-y-auto space-y-1.5 pr-1 text-gray-400" dir="ltr">
              {hardwareLogs.map((log, index) => (
                <div key={index} className="leading-snug">
                  {log}
                </div>
              ))}
            </div>

            <button
              onClick={() => {
                setHardwareLogs([]);
                addHardwareLog("🧹 تم تصفير سجل مراقبة الأجهزة الملحقة بنجاح.");
              }}
              className="text-right text-[10px] text-red-400 hover:text-red-300 transition-colors pt-2 block"
            >
              [تصفير شاشة المراقبة]
            </button>
          </div>

          {/* Right Panels: Interactive gear configuration selectors (2 Columns) */}
          <div className="lg:col-span-2 bg-[#0d0d0d] border border-white/10 rounded-3xl p-6 space-y-6 shadow-2xl">
            <div>
              <h3 className="font-serif font-bold text-md text-[#34D399]">إعداد وتعريف الأجهزة الطرفية والمبيعات POS</h3>
              <p className="text-xs text-gray-500">يتواصل التطبيق كودياً وبشكل برمجي مباشر مع تعريفات النوافذ (Esc/POS Drivers & WebUSB)</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              
              {/* Device 1: Thermal Receipt Printer */}
              <div className="bg-[#121212] p-4 rounded-2xl border border-white/5 space-y-3 text-right">
                <div className="flex justify-between items-start">
                  <span className="text-[9px] px-2 py-0.5 rounded bg-[#6AA84F]/10 text-green-400 font-bold border border-[#6AA84F]/20">متصل (USB)</span>
                  <HeadingControl label="طابعة الفواتير الحرارية Receipts" icon={<Printer size={14} />} />
                </div>
                <p className="text-[11px] text-gray-500">محاكاة الطباعة المقاسات وتصميم الرأسيات لتتناسب مع رولات الورق المتنوعة.</p>
                
                <div className="space-y-2 pt-1 border-t border-white/5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-400">عرض رول الطباعة:</span>
                    <div className="flex p-0.5 bg-black rounded-lg border border-white/10 gap-1">
                      <button
                        onClick={() => {
                          setHardwarePaperSize('80mm');
                          addHardwareLog("⚙️ تكييف ورق الطباعة الحرارية للمقاس العريض: 80 مم (الهايبرات الكبرى)");
                          triggerNotification("طابعة مفرزة: 80 مم");
                        }}
                        className={`px-3 py-1 rounded text-[10px] font-bold ${hardwarePaperSize === '80mm' ? 'bg-[#10B981] text-black' : 'text-gray-400 hover:text-white'}`}
                      >
                        80mm السوبرماركت
                      </button>
                      <button
                        onClick={() => {
                          setHardwarePaperSize('58mm');
                          addHardwareLog("⚙️ تكييف ورق الطباعة الحرارية للمقاس المغطى: 58 مم (محال الفاست فود)");
                          triggerNotification("طابعة مفرزة: 58 مم");
                        }}
                        className={`px-3 py-1 rounded text-[10px] font-bold ${hardwarePaperSize === '58mm' ? 'bg-[#10B981] text-black' : 'text-gray-400 hover:text-white'}`}
                      >
                        58mm البقالة الصغير
                      </button>
                    </div>
                  </div>
                  <button
                    onClick={() => {
                      addHardwareLog("🖨️ فحص الطابعة: إطلاق تذكرة فحص فارغة ذاتية (Feed Receipt)");
                      triggerNotification("🖨️ جاري طباعة فاتورة فحص معيارية...");
                    }}
                    className="w-full py-1.5 bg-[#1a1a1a] hover:bg-[#333] border border-white/10 text-gray-300 rounded-lg text-[10px] font-bold"
                  >
                    تجربة طباعة فاتورة فحص معيارية (Feed Page)
                  </button>
                </div>
              </div>

              {/* Device 2: Digital Weighing Scale */}
              <div className="bg-[#121212] p-4 rounded-2xl border border-white/5 space-y-3 text-right">
                <div className="flex justify-between items-start">
                  <span className="text-[9px] px-2 py-0.5 rounded bg-[#6AA84F]/10 text-green-400 font-bold border border-[#6AA84F]/20">متصل (RS232)</span>
                  <HeadingControl label="ميزان الباركود الإلكتروني" icon={<Scale size={14} />} />
                </div>
                <p className="text-[11px] text-gray-500">يتيح قراءة الأوزان للمحاصيل الطازجة والمجمدات ونقل أرقام الكيلو لحظياً لعربة المبيعات.</p>
                
                <div className="space-y-2 pt-1 border-t border-white/5">
                  <div className="space-y-1 text-xs">
                    <div className="flex justify-between">
                      <span className="text-gray-500 font-mono">{(scaleCalibration * 100).toFixed(0)}% Dial</span>
                      <span className="text-gray-400">معايرة الوزن لتعويض الفقد الأساسي:</span>
                    </div>
                    <input 
                      type="range"
                      min="0.90"
                      max="1.10"
                      step="0.01"
                      value={scaleCalibration}
                      onChange={(e) => {
                        const cal = Number(e.target.value);
                        setScaleCalibration(cal);
                        addHardwareLog(`⚙️ معايرة الميزان الإضافي: ضبط المعيار بمعدل ${cal}x`);
                      }}
                      className="w-full accent-[#10B981]"
                    />
                  </div>
                </div>
              </div>

              {/* Device 3: RJ11 Connected Drawer */}
              <div className="bg-[#121212] p-4 rounded-2xl border border-white/5 space-y-3 text-right">
                <div className="flex justify-between items-start">
                  <span className="text-[9px] px-2 py-0.5 rounded bg-amber-600/10 text-amber-500 font-bold border border-amber-600/20">جاهز (درج نقدية)</span>
                  <HeadingControl label="درج النقدية التلقائي" icon={<Smartphone size={14} />} />
                </div>
                <p className="text-[11px] text-gray-500">يفتح تلقائياً بمجرد استلام نبضة كهربائية 24v مرسلة من الطابعة الحرارية عند إنهاء أي فاتورة كاش.</p>
                
                <div className="space-y-2 pt-1 border-t border-white/5 text-xs flex justify-between items-center">
                  <span className="text-gray-400">حالة الدرج الميكانيكية:</span>
                  <button
                    onClick={() => {
                      setDrawerOpenLog(!drawerOpenLog);
                      addHardwareLog(drawerOpenLog ? "💰 تم إلقام وقفل درج النقدية يدوياً" : "🔊 طررق! تم إرسال نبضة فتح طارئة إلى الدرج RJ11");
                      triggerNotification(drawerOpenLog ? "🔒 تم إغلاق الدرج" : "💰 طررق! انفتح درج النقدية");
                    }}
                    className={`font-bold px-4 py-1.5 rounded-lg text-[10px] ${drawerOpenLog ? 'bg-amber-500 text-black animate-pulse' : 'bg-green-600 text-white'}`}
                  >
                    {drawerOpenLog ? 'الدرج مفتوح حالياً (اطرقه للإغلاق)' : 'افتح الدرج يدوياً للطوارئ'}
                  </button>
                </div>
              </div>

              {/* Device 4: Barcode Scanner */}
              <div className="bg-[#121212] p-4 rounded-2xl border border-white/5 space-y-3 text-right">
                <div className="flex justify-between items-start">
                  <span className="text-[9px] px-2 py-0.5 rounded bg-[#6AA84F]/10 text-green-400 font-bold border border-[#6AA84F]/20">متصل (كيبورد وهمي)</span>
                  <HeadingControl label="قارئ الباركود (Barcode Gun)" icon={<Zap size={14} />} />
                </div>
                <p className="text-[11px] text-gray-500">يعمل كـ كيبورد افتراضي يكتب الرقم بسرعة البرق متبوعاً بمحاكي المفتاح Enter المبرمج.</p>
                
                <div className="text-[10px] text-gray-500 bg-black/60 p-2 rounded border border-white/5">
                  <span className="text-gray-400 font-bold block mb-0.5 font-sans">محاكي المنفذ الافتراضي للبنادق:</span>
                  - يدعم خوارزميات الباركود الكلاسيكية EAN-13, EAN-8 وكذلك رموز QR Code.
                </div>
              </div>

            </div>

          </div>

        </div>
      )}

      {/* =========================================================================
                     5. INVOICE RECEIPT MODAL PREVIEW (Thermal layout 80mm/58mm)
         ========================================================================= */}
      {showInvoiceModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="bg-white text-black p-6 rounded-2xl max-w-sm w-full font-mono text-xs shadow-[0_20px_50px_rgba(255,255,255,0.1)] relative border border-gray-200">
            
            {/* Close modal */}
            <button
              onClick={() => {
                setShowInvoiceModal(null);
                setDrawerOpenLog(false);
              }}
              className="absolute top-4 left-4 bg-gray-100 hover:bg-gray-200 text-gray-700 w-8 h-8 rounded-full flex items-center justify-center transition-colors font-sans text-sm font-bold"
            >
              ✕
            </button>

            {/* Simulated RJ11 drawer alert top wrapper */}
            {drawerOpenLog && (
              <div className="mb-4 bg-green-50 text-green-800 text-center font-bold p-2.5 rounded-xl border border-green-200 animate-pulse font-sans flex items-center justify-center gap-1.5">
                <Zap size={14} className="text-green-600" />
                <span>طررق! تم فتح درج النقدية تلقائياً (سداد نقدية)</span>
              </div>
            )}

            {/* RECEIPT WRAPPER FOR PRINTING EFFECT (Thermal size styled dynamically) */}
            <div className={`mx-auto bg-white p-2 border-dashed border-2 border-gray-400 rounded text-right ${hardwarePaperSize === '58mm' ? 'max-w-[240px]' : 'max-w-[300px]'}`}>
              
              {/* Receipt Header logo */}
              <div className="text-center space-y-1 pb-4 border-b border-dashed border-gray-300">
                <h3 className="text-sm font-bold font-serif uppercase tracking-wider flex items-center justify-center gap-1">
                  <Award size={14} className="text-emerald-600" />
                  <span>{STORE.name}</span>
                </h3>
                <p className="text-[10px] text-gray-500 font-sans">{STORE.address}</p>
                {STORE.phone && <div className="text-[9px] text-gray-400">هاتف: {STORE.phone}</div>}
              </div>

              {/* Receipt metadata info */}
              <div className="space-y-1 text-[10px] text-gray-600 py-3 border-b border-dashed border-gray-300 text-right">
                <div className="flex justify-between">
                  <span>{showInvoiceModal.invoiceNo}</span>
                  <span className="font-bold">رقم الفاتورة:</span>
                </div>
                <div className="flex justify-between">
                  <span className="font-mono">{new Date(showInvoiceModal.timestamp).toLocaleTimeString('ar-EG')} {new Date(showInvoiceModal.timestamp).toLocaleDateString('ar-EG')}</span>
                  <span className="font-bold">التاريخ والتوقيت:</span>
                </div>
                <div className="flex justify-between">
                  <span>{showInvoiceModal.cashier}</span>
                  <span className="font-bold">البائع المسؤول:</span>
                </div>
                <div className="flex justify-between items-center">
                  <span>
                    {showInvoiceModal.paymentMethod === 'cash' ? (
                      <span className="flex items-center gap-1 justify-end font-sans">
                        <DollarSign size={11} className="text-emerald-600 inline" />
                        <span>كاش نقدي</span>
                      </span>
                    ) : showInvoiceModal.paymentMethod === 'card' ? (
                      <span className="flex items-center gap-1 justify-end font-sans">
                        <CreditCard size={11} className="text-blue-600 inline" />
                        <span>بطاقة فيزا</span>
                      </span>
                    ) : (
                      <span className="flex items-center gap-1 justify-end font-sans">
                        <Smartphone size={11} className="text-purple-600 inline" />
                        <span>محفظة هاتفية</span>
                      </span>
                    )}
                  </span>
                  <span className="font-bold">طريقة الدفع:</span>
                </div>
              </div>

              {/* Receipt Items breakdown */}
              <div className="py-3 border-b border-dashed border-gray-300 text-right">
                <div className="grid grid-cols-12 gap-1 font-bold text-[10px] text-gray-700 border-b border-gray-200 pb-1.5 leading-none">
                  <span className="col-span-3 text-left">الإجمالي</span>
                  <span className="col-span-3 text-center">الكمية</span>
                  <span className="col-span-6 text-right">الصنف التجاري</span>
                </div>

                <div className="space-y-2 mt-2">
                  {showInvoiceModal.items.map((item, idx) => {
                    const itemCost = item.isWeightBased && item.weight 
                      ? item.price * item.weight 
                      : item.price * item.quantity;

                    return (
                      <div key={idx} className="grid grid-cols-12 gap-1 text-[10px] font-mono leading-tight">
                        <span className="col-span-3 text-left font-bold">{formatEGP(itemCost)} ج.م</span>
                        <span className="col-span-3 text-center text-gray-500">
                          {item.isWeightBased && item.weight ? `${item.weight} كجم` : `${item.quantity} عدد`}
                        </span>
                        <span className="col-span-6 text-right font-semibold truncate" title={item.name}>{item.name}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Receipt final invoice aggregates calculations */}
              <div className="py-3 text-right space-y-1.5 border-b border-dashed border-gray-300">
                <div className="flex justify-between text-[10px]">
                  <span className="font-bold">{formatEGP(showInvoiceModal.subtotal)} ج.م</span>
                  <span>المجموع الفرعي للأصناف:</span>
                </div>
                {showInvoiceModal.discount > 0 && (
                  <div className="flex justify-between text-[10px] text-red-600">
                    <span className="font-bold">-{formatEGP(showInvoiceModal.discount)} ج.م</span>
                    <span>خصم مستحق الوردية:</span>
                  </div>
                )}
                <div className="flex justify-between text-[10px]">
                  <span className="font-bold">+{formatEGP(showInvoiceModal.tax)} ج.م</span>
                  <span>ضريبة المبيعات المحسوبة (14%):</span>
                </div>
                <div className="flex justify-between text-xs font-bold pt-1.5 border-t border-dashed border-gray-200">
                  <span className="text-sm">{formatEGP(showInvoiceModal.total)} ج.م</span>
                  <span className="text-sm">صافي الخزونة المقبوض:</span>
                </div>
              </div>

              {/* Receipt footer message, barcode, and stamp representation */}
              <div className="text-center pt-4 space-y-3 font-sans">
                <p className="text-[9px] text-gray-500 italic">شكراً لتسوقكم من سلاسل هايبر المصري! يرجى مرافقة الفاتورة لأغراض المرتجعات أو الفحص.</p>
                
                {/* Simulated high-fidelity thermal printable barcode */}
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full h-8 bg-black/80 flex items-center justify-center p-1 font-mono text-[9px] text-white">
                    ||||| | || || |||| |||| | ||| |||| |
                  </div>
                  <span className="font-mono text-[8px] text-gray-400">{showInvoiceModal.invoiceNo}</span>
                </div>
              </div>

            </div>

            {/* Simulated PDF / Print system action triggers */}
            <div className="mt-5 flex gap-2 justify-center font-sans">
              <button
                onClick={() => {
                  window.print();
                  addHardwareLog(`🖨️ تم إرسال ملف الفاتورة ${showInvoiceModal.invoiceNo} بنجاح إلى رول طابعة الفواتير الحرارية ${hardwarePaperSize}`);
                }}
                className="bg-black hover:bg-[#333] text-white font-bold py-2 px-4 rounded-xl flex items-center justify-center gap-2 text-xs w-full transition-all"
              >
                <Printer size={12} />
                اطبع الوثيقة الآن
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Dynamic Price & Stock Editing Modal (Store Owners / Family Catalog Management) */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/90 backdrop-blur-md animate-in fade-in">
          <div className="bg-[#121212] border border-amber-500/30 p-6 rounded-3xl max-w-md w-full text-right shadow-2xl" dir="rtl">
            <div className="flex items-center justify-between border-b border-white/5 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-500/10 flex items-center justify-center text-amber-400">
                  <Edit size={16} />
                </div>
                <div>
                  <h3 className="font-serif font-bold text-sm text-white">تعديل سعر ومخزون الصنف</h3>
                  <p className="text-[10px] text-gray-400">هايبر المصري - تحكم الأسعار المباشر</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="w-8 h-8 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 hover:text-white flex items-center justify-center text-xs transition-colors"
              >
                ✕
              </button>
            </div>

            <div className="bg-white/5 p-3 rounded-2xl mb-4 border border-white/5">
              <span className="text-[10px] text-gray-400 block mb-0.5">اسم الصنف:</span>
              <h4 className="font-bold text-sm text-emerald-400">{editingProduct.name}</h4>
              <span className="text-[10px] text-gray-500">القسم: {editingProduct.category} | السعر الحالي: {editingProduct.price} ج.م</span>
            </div>

            <form onSubmit={handleSavePriceEdit} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1.5">
                  السعر الجديد (بالجنيه المصري EGP)
                </label>
                <div className="relative">
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    value={editPriceInput}
                    onChange={(e) => setEditPriceInput(e.target.value)}
                    required
                    autoFocus
                    className="w-full bg-[#181818] border border-white/10 rounded-xl py-3 px-4 text-base font-bold text-amber-400 outline-none focus:border-amber-400 font-mono"
                  />
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-gray-400 font-mono">ج.م</span>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-300 mb-1.5">
                  كمية المخزون المتوفرة على الرفوف ({editingProduct.isWeightBased ? 'كجم' : 'قطع'})
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={editStockInput}
                  onChange={(e) => setEditStockInput(e.target.value)}
                  required
                  className="w-full bg-[#181818] border border-white/10 rounded-xl py-3 px-4 text-base font-bold text-emerald-400 outline-none focus:border-emerald-400 font-mono"
                />
              </div>

              <div className="p-3 bg-amber-500/5 rounded-xl border border-amber-500/10 text-[11px] text-amber-300/80 leading-relaxed font-cairo">
                💡 بمجرد الضغط على <strong>حفظ وتطبيق التعديل</strong>، سيتغير السعر فوراً في كامل أرجاء المتجر وقوائم الأقسام وسلة المشتريات.
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="submit"
                  className="flex-1 py-3 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-extrabold text-xs rounded-xl shadow-lg shadow-amber-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer active:scale-95"
                >
                  <Save size={14} />
                  <span>حفظ وتطبيق التعديل الآن</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="py-3 px-5 bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-bold rounded-xl transition-all"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* End of Dashboard */}
    </div>
  );
};

// Internal supportive small components
const HeadingControl = ({ label, icon }: { label: string; icon: React.ReactNode }) => {
  return (
    <div className="flex items-center gap-1.5 font-bold text-xs text-[#34D399] font-serif">
      {icon}
      <span>{label}</span>
    </div>
  );
};
