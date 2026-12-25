// Shared API response types for the SNAKE Admin mobile client.
import type { Tokens } from '@/lib/tokens';

export type AdminInfo = {
  id: string;
  email: string;
  name: string;
  role: string;
};

export type LoginResult = {
  ok: true;
  tokens: Tokens;
  admin: AdminInfo;
};

export type MeResult = {
  ok: true;
  admin: AdminInfo;
  permissions: string[];
  session: { expiresAt: string };
};

export type ProductSize = {
  size: string;
  stock: number;
  sku?: string | null;
  priceOverride?: number | null;
  costOverride?: number | null;
  image?: string | null;
  active?: boolean;
};

export type AdminProduct = {
  id: string;
  slug: string;
  name: string;
  nameAr: string;
  type: string;
  code: string;
  sizeLabel: string;
  sub: string;
  blurb: string;
  price: number;
  cost?: number | null;
  compareAtPrice?: number | null;
  sku?: string | null;
  color: string;
  accent: string;
  badge: string;
  hot: boolean;
  active: boolean;
  status?: string;
  care: string;
  lowStockLimit?: number | null;
  image: string;
  images: string[];
  variants: string[];
  sizes: ProductSize[];
  updatedAt?: string;
  collections?: { id: string; name: string }[];
  drops?: { id: string; name: string; status: string }[];
  scheduledFor?: string | null;
};

export type ProductsResponse = {
  ok: true;
  products: AdminProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type OrderItem = {
  id: number;
  productId: string;
  name: string;
  sku?: string | null;
  size: string;
  color: string;
  price: number;
  qty: number;
  image: string | null;
};

export type AdminOrder = {
  id: string;
  number: string;
  status: string;
  fulfillmentStatus?: string;
  paymentMethod: string;
  paymentStatus: string;
  paymentRef: string | null;
  subtotal: number;
  shipping: number;
  total: number;
  discountAmount?: number;
  couponCode?: string | null;
  customerName: string;
  phone: string;
  email: string | null;
  city: string;
  address: string;
  notes: string | null;
  orderSource?: string;
  shippingProvider?: string | null;
  trackingNumber?: string | null;
  shippingCost?: number | null;
  dispatchDate?: string | null;
  estimatedDelivery?: string | null;
  deliveryNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItem[];
};

export type OrdersResponse = {
  ok: true;
  orders: AdminOrder[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
};

export type OrderEvent = {
  id: string;
  type: string;
  visibility?: string;
  note?: string | null;
  createdAt: string;
  admin?: { id: string; name: string; role: string } | null;
};

export type OrderNote = {
  id: string;
  body: string;
  createdAt: string;
  admin?: { id: string; name: string } | null;
};

export type PaymentSubmission = {
  id: string;
  status: string;
  amount?: number | null;
  reference?: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  verifiedBy?: { name: string } | null;
};

export type OrderDetail = AdminOrder & {
  events?: OrderEvent[];
  adminNotes?: OrderNote[];
  paymentSubmissions?: PaymentSubmission[];
  refunds?: { id: string; amount: number; createdAt: string; reason?: string | null }[];
  customer?: { id: string; name: string } | null;
};

export type OrderRisk = {
  score: number;
  level: string;
  factors: { label: string; weight: number }[];
} | null;

export type OrderDetailResponse = {
  ok: true;
  order: OrderDetail;
  risk: OrderRisk;
  returns: { id: string; status: string; createdAt: string }[];
  exchanges: { id: string; status: string; createdAt: string }[];
};

export type OverviewResponse = {
  ok: true;
  totalOrders: number;
  activeOrders: number;
  totalRevenue: number;
  collectedRevenue: number;
  pendingRevenue: number;
  paidOrders: number;
  pendingPayments: number;
  aov: number;
  statusCounts: Record<string, number>;
  paymentCounts: Record<string, number>;
  recentOrders: Pick<AdminOrder, 'id' | 'number' | 'status' | 'paymentStatus' | 'total' | 'createdAt' | 'customerName' | 'city' | 'paymentMethod'>[];
  topProducts: { productId: string; name: string; qty: number; revenue: number }[];
  lowStock: { productId: string; name: string; size: string; stock: number; threshold: number; out: boolean }[];
  outOfStock: { productId: string; name: string; size: string; stock: number }[];
  attention: { verificationOrders: number; delayedOrders: number; failedDeliveries: number; outOfStockCount: number };
  activeProducts: number;
  unreadNotifications: number;
};

export type InventoryProduct = {
  id: string;
  name: string;
  sku: string;
  lowStockLimit: number | null;
  sizes: { size: string; stock: number; sku: string; active: boolean; priceOverride: number | null; image: string | null }[];
};

export type InventoryResponse = {
  ok: true;
  movements: {
    id: string;
    productId: string;
    productName: string;
    size: string;
    color: string | null;
    delta: number;
    previousQty: number;
    newQty: number;
    reason: string;
    note: string | null;
    adminName: string;
    createdAt: string;
  }[];
  products: InventoryProduct[];
  lowStockCount: number;
};

export type CustomerRow = {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  city: string | null;
  createdAt: string;
  lastOrderAt: string | null;
  ordersCount: number;
  cancelledOrders: number;
  returnedOrders: number;
  totalSpent: number;
  lifetimeValue: number;
  avgOrderValue: number;
  vip: boolean;
  isVip: boolean;
  isReturning: boolean;
  isNew: boolean;
  atRisk: boolean;
  risk: { level: string; score: number; factors?: { label: string; weight: number }[] };
  segments: { tags?: string[] };
  customTags: string[];
  tags: string[];
};

export type CustomersResponse = {
  ok: true;
  customers: CustomerRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: { totalCustomers: number; totalSpend: number; totalLifetimeValue: number } & Record<string, unknown>;
  availableTags: string[];
};

export type CustomerDetail = CustomerRow & {
  notes: { id: string; body: string; createdAt: string; admin?: { name: string } | null }[];
  orders: (AdminOrder & { refunds?: { amount: number }[] })[];
  risk: { level: string; score: number; factors?: { label: string; weight: number }[] };
};

export type FinanceDashboard = {
  currency: string;
  range: { period: string; from: string; to: string; label: string };
  overview: {
    grossRevenue: string;
    netRevenue: string;
    cogs: string;
    grossProfit: string;
    operatingExpenses: string;
    advertisingSpend: string;
    netProfit: string;
    profitMarginPct: string;
    totalOrders: number;
    recognizedOrders: number;
    averageOrderValue: string;
    roas: string;
    availableCash: string;
    inventoryValuation: string;
  };
  pnl: Record<string, string | number>;
  marketing: Record<string, string | number>;
  [key: string]: unknown;
};

export type FinanceResponse = { ok: true; finance: FinanceDashboard };

export type MetaResponse = {
  ok: true;
  meta: Record<string, unknown>;
  finance?: {
    range: { label: string };
    marketing: Record<string, string | number>;
    pnl: { breakEvenRoas: string; advertisingSpend: string; netProfit: string };
  };
};

export type DropItem = {
  id: string;
  name: string;
  slug: string;
  number: number | null;
  description: string | null;
  status: string;
  releaseDate: string | null;
  earlyAccessAt: string | null;
  closeAt: string | null;
  isCurrent: boolean;
  products: { id: string; name: string; images?: string }[];
  accessCodeCount: number;
  scheduled?: { launch?: string | null; close?: string | null };
};

export type DropsResponse = {
  ok: true;
  drops: DropItem[];
  products: { id: string; name: string; image: string }[];
};

export type StoreControlState = {
  id?: string;
  mode: string;
  checkoutEnabled: boolean;
  hasPassword?: boolean;
  maintenanceTitle?: string | null;
  maintenanceMessage?: string | null;
  comingSoonTitle?: string | null;
  comingSoonMessage?: string | null;
  comingSoonMediaUrl?: string | null;
  emergencyTitle?: string | null;
  emergencyMessage?: string | null;
  updatedAt?: string;
};

export type StoreControlResponse = { ok: true; control: StoreControlState };

export type NotificationsResponse = {
  ok: true;
  unread: number;
  notifications: {
    id: string;
    type: string;
    category: string;
    title: string;
    body: string;
    data?: Record<string, unknown> | null;
    relatedOrderId?: string | null;
    relatedProductId?: string | null;
    createdAt: string;
    read: boolean;
  }[];
};

export type PreferencesResponse = {
  ok: true;
  soundEnabled: boolean;
  events: { type: string; label: string; enabled: boolean }[];
};

export type PushStatusResponse = {
  ok: true;
  publicKey?: string;
  browserPushEnabled: boolean;
  deviceCount: number;
  devices: { id: string; platform: string; deviceName: string | null; lastSeenAt: string; enabled: boolean }[];
};

export type AutomationRule = {
  id: string;
  name: string;
  description?: string | null;
  trigger: string;
  actions: { type: string; title?: string; body?: string; message?: string }[];
  enabled: boolean;
  lastRunAt?: string | null;
  createdAt?: string;
  runsCount?: number;
};

export type AutomationRun = {
  id: string;
  ruleId: string;
  status: string;
  eventKey: string;
  error?: string | null;
  createdAt: string;
  rule?: { name?: string };
};

export type AutomationsResponse = { ok: true; rules: AutomationRule[] };
export type AutomationRunsResponse = { ok: true; runs: AutomationRun[] };

export type OperationsResponse = {
  ok: true;
  returns?: Record<string, unknown>[];
  exchanges?: Record<string, unknown>[];
  providers?: Record<string, unknown>[];
  [key: string]: unknown;
};

export type MediaUploadResponse = {
  ok: true;
  asset: { id: string; url: string; filename?: string };
};

export type MutationResult = { ok: true } & Record<string, unknown>;
