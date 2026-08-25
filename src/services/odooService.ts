/**
 * Odoo ERP интеграцийн давхарга.
 *
 * ⚠️ ЧУХАЛ: Odoo JSON-RPC руу browser-оос ШУУД хандахгүй. Шалтгаан:
 *   1. Odoo API key / нууц үг frontend bundle-д ил гарна
 *   2. Odoo нь CORS-г үндсэндээ зөвшөөрдөггүй
 *
 * Тиймээс энэ модуль хоёр горимоор ажиллана:
 *   - `bridge`  — Zity Chef backend дээрх `/api/odoo/*` proxy руу хүсэлт илгээнэ (production зам)
 *   - `simulated` — proxy байхгүй үед UI-г бүрэн ажиллуулах симуляц (dev/demo)
 *
 * Горим нь автоматаар тодорхойлогдоно: bridge endpoint хариу өгвөл `bridge`, эс бөгөөс `simulated`.
 */

import { ApiError, chefRequest } from './apiClient';
import { OdooConfig, OdooReconciliationSummary, OdooSyncLog, Order, OrderStatus, Product } from '../types';
import { isDemoMode } from '../lib/env';
import { MOCK_PRODUCTS } from '../constants/mockData';

export type OdooMode = 'bridge' | 'simulated';

interface OdooBridgeOrderResponse {
  success?: boolean;
  message?: string;
  odooOrderRef?: string;
  name?: string;
  id?: number | string;
  odooOrderId?: number | string;
  duplicate?: boolean;
}

interface OdooOrderStatusPayload {
  externalOrderId?: string;
  odooOrderRef?: string;
  odooOrderId?: number | string;
  state?: string;
  invoiceStatus?: string;
  invoiceRef?: string;
  amountTotal?: number;
}

interface OdooInvoicePayload {
  success?: boolean;
  message?: string;
  invoiceRef?: string;
  name?: string;
  id?: number | string;
}

interface OdooProductPayload {
  id?: number | string;
  odooId?: number | string;
  productId?: number | string;
  sku?: string;
  defaultCode?: string;
  default_code?: string;
  name?: string;
  displayName?: string;
  display_name?: string;
  price?: number;
  listPrice?: number;
  list_price?: number;
  priceUnit?: number;
  qtyAvailable?: number;
  qty_available?: number;
  virtualAvailable?: number;
  virtual_available?: number;
  stock?: number;
  unit?: string;
  uomName?: string;
  uom_name?: string;
  category?: string;
  categoryName?: string;
  categ_name?: string;
  image?: string;
  imageUrl?: string;
  image_url?: string;
  active?: boolean;
}

const MAX_LOGS = 30;
const DEFAULT_PRODUCT_IMAGE =
  'https://images.unsplash.com/photo-1542838132-92c53300491e?auto=format&fit=crop&w=600&q=80';

function toNumber(value: unknown, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function toText(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback;
}

function toOdooId(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError) return error.userMessage;
  return error instanceof Error ? error.message : 'Тодорхойгүй алдаа.';
}

function toCategorySlug(category: string): string {
  const value = category.toLowerCase();
  if (value.includes('мах')) return 'meat';
  if (value.includes('ногоо')) return 'vegetables';
  if (value.includes('сүү') || value.includes('өндөг')) return 'dairy';
  if (value.includes('жимс')) return 'fruits';
  if (value.includes('ундаа')) return 'drinks';
  if (value.includes('амтлагч') || value.includes('соус')) return 'spices';
  return 'zity-chef';
}

function mapOdooState(state: string | undefined): OrderStatus | null {
  switch ((state ?? '').toLowerCase()) {
    case 'draft':
    case 'sent':
      return 'pending';
    case 'sale':
      return 'odoo_synced';
    case 'done':
      return 'delivered';
    case 'cancel':
    case 'cancelled':
      return 'cancelled';
    default:
      return null;
  }
}

export function mapOdooProduct(payload: OdooProductPayload, index: number): Product {
  const odooId = toOdooId(payload.odooId ?? payload.id ?? payload.productId);
  const name = toText(payload.name ?? payload.displayName ?? payload.display_name, `Odoo бараа ${index + 1}`);
  const sku = toText(payload.sku ?? payload.defaultCode ?? payload.default_code, `ODOO-${odooId ?? index + 1}`);
  const category = toText(payload.category ?? payload.categoryName ?? payload.categ_name, 'Odoo ERP');
  const price = toNumber(payload.price ?? payload.listPrice ?? payload.list_price ?? payload.priceUnit, 0);
  const stock = Math.floor(
    toNumber(payload.stock ?? payload.qtyAvailable ?? payload.qty_available ?? payload.virtualAvailable ?? payload.virtual_available, 0)
  );

  return {
    id: `odoo-${odooId ?? sku}`,
    odooId,
    sku,
    name,
    price,
    image: toText(payload.imageUrl ?? payload.image_url ?? payload.image, DEFAULT_PRODUCT_IMAGE),
    category,
    categorySlug: toCategorySlug(category),
    description: `${name} — Odoo ERP каталогоос синк хийсэн бараа.`,
    stock,
    unit: toText(payload.unit ?? payload.uomName ?? payload.uom_name, 'ш'),
    brand: 'Odoo ERP',
    tags: ['Odoo ERP'],
    isLiveSynced: true,
  };
}

class OdooService {
  private mode: OdooMode = 'simulated';

  private config: OdooConfig = {
    // Empty until the bridge reports them. These used to come from VITE_ODOO_*,
    // which put the Odoo host, database name and API account e-mail into the
    // JavaScript every visitor downloads — the storefront never needed any of
    // it, and only the admin screen displays it.
    url: '',
    db: '',
    username: '',
    // API key нь зөвхөн backend дээр байна — frontend хэзээ ч барихгүй
    apiKey: '',
    isConnected: false,
    autoSync: true,
    lastSyncTime: null,
  };

  private syncLogs: OdooSyncLog[] = [];
  private pendingOrderIds = new Set<string>();

  getConfig(): OdooConfig {
    return { ...this.config };
  }

  getMode(): OdooMode {
    return this.mode;
  }

  getLogs(): OdooSyncLog[] {
    return [...this.syncLogs];
  }

  /** Зөвхөн холболтын хаяг/DB-г шинэчилнэ. Нууц түлхүүр энд хадгалагдахгүй. */
  updateConfig(newConfig: Partial<Pick<OdooConfig, 'url' | 'db' | 'username' | 'autoSync'>>): void {
    this.config = { ...this.config, ...newConfig };
    this.addLog(
      'Odoo тохиргоо шинэчлэгдлээ',
      'success',
      `Endpoint: ${this.config.url} · DB: ${this.config.db}`
    );
  }

  /** Backend дээрх Odoo bridge ажиллаж байгаа эсэхийг шалгана */
  async testConnection(): Promise<{ success: boolean; message: string; mode: OdooMode }> {
    try {
      const response = await chefRequest<{
        connected?: boolean;
        db?: string;
        host?: string;
        version?: string;
        mode?: string;
        lastSyncTime?: string;
      }>('/odoo/status', { timeoutMs: 6000 });

      this.mode = 'bridge';
      this.config.isConnected = response?.connected !== false;
      this.config.lastSyncTime = response?.lastSyncTime || new Date().toISOString();
      // Which Odoo we are talking to is reported by the bridge that actually
      // holds the credentials, rather than baked into the client at build time.
      if (response?.db) this.config.db = response.db;
      if (response?.host) this.config.url = response.host;

      const message = this.config.isConnected
        ? `Odoo ERP холбогдлоо${response?.version ? ` (v${response.version})` : ''}.`
        : 'Odoo bridge хариу өгсөн ч ERP холболт идэвхгүй байна.';

      this.addLog('Odoo холболт шалгах', this.config.isConnected ? 'success' : 'warning', message);
      return { success: this.config.isConnected, message, mode: 'bridge' };
    } catch (error) {
      this.mode = 'simulated';
      this.config.isConnected = false;

      const detail = error instanceof ApiError ? error.userMessage : 'Odoo bridge олдсонгүй.';
      const message = `${detail} Симуляц горимд ажиллаж байна.`;
      this.addLog('Odoo холболт шалгах', 'warning', message);
      return { success: false, message, mode: 'simulated' };
    }
  }

  /** Odoo-с барааны каталог татах (bridge горимд). Симуляцад локал каталог буцаана. */
  async fetchProducts(): Promise<{ products: Product[]; mode: OdooMode }> {
    try {
      const response = await chefRequest<{ products?: OdooProductPayload[] }>('/odoo/products', {
        timeoutMs: 10_000,
      });

      if (Array.isArray(response?.products) && response.products.length > 0) {
        const products = response.products
          .filter((product) => product.active !== false)
          .map((product, index) => mapOdooProduct(product, index));

        this.mode = 'bridge';
        this.config.isConnected = true;
        this.config.lastSyncTime = new Date().toISOString();
        this.addLog(
          'Odoo бараа татах',
          'success',
          `${products.length} барааны үнэ/нөөц Odoo-с шинэчлэгдлээ.`
        );
        return { products, mode: 'bridge' };
      }

      throw new ApiError('http', '/odoo/products', 'Хоосон каталог.', 204);
    } catch (error) {
      this.mode = 'simulated';
      this.config.lastSyncTime = new Date().toISOString();
      this.addLog(
        'Odoo бараа татах',
        'warning',
        `${describeError(error)} Локал каталог (${MOCK_PRODUCTS.length} бараа) ашиглалаа.`
      );
      return { products: MOCK_PRODUCTS, mode: 'simulated' };
    }
  }

  /**
   * Захиалгыг Odoo `sale.order` болгож бүртгэнэ.
   *
   * Bridge байхгүй үед:
   *   - демо горимд — симуляцын reference үүсгээд `success: true` (UI урсгал тасрахгүй)
   *   - production-д — `success: false`. ERP дээр захиалга үүсээгүй атлаа "амжилттай"
   *     гэж харуулбал ажилтан захиалгыг хаанаас ч олохгүй, хэрэглэгч хүлээсээр
   *     үлдэнэ. Тиймээс илэн далангүй амжилтгүй гэж тэмдэглэнэ.
   */
  async pushOrderToOdoo(
    order: Order
  ): Promise<{ odooOrderRef: string; odooOrderId?: number; success: boolean; mode: OdooMode }> {
    if (this.pendingOrderIds.has(order.id)) {
      this.addLog('Odoo захиалга үүсгэх', 'warning', `${order.id} захиалга Odoo руу аль хэдийн илгээгдэж байна.`);
      return { odooOrderRef: order.odooOrderRef, odooOrderId: order.odooOrderId, success: false, mode: this.mode };
    }

    this.pendingOrderIds.add(order.id);

    try {
      // Bridge нь Chef-ийн өгөгдлийн сан дахь захиалгыг хайдаг тул түлхүүр нь
      // Chef-ийн өгсөн дугаар байх ёстой. Өмнө нь Delguur-ийн локал id (`ZD-…`)
      // илгээдэг байсан бөгөөд тэр дугаар Chef-д огт байдаггүй тул энэ дуудлага
      // ҮРГЭЛЖ 404 өгч, захиалга Odoo дээр байсаар байтал хэрэглэгчид "Синк
      // амжилтгүй" гэж харагддаг байв.
      const bridgeKey = order.chefOrderRef || order.id;
      const response = await chefRequest<OdooBridgeOrderResponse>('/odoo/orders', {
        method: 'POST',
        timeoutMs: 12_000,
        body: {
          idempotencyKey: bridgeKey,
          externalOrderId: bridgeKey,
          chefOrderRef: order.chefOrderRef,
          partner: {
            name: order.address.phone,
            phone: order.address.phone,
            street: `${order.address.district}, ${order.address.khoroo}, ${order.address.streetBuilding}`,
            comment: order.address.notes,
          },
          lines: order.items.map((item) => ({
            odooId: item.odooId,
            productId: item.id,
            sku: item.sku,
            name: item.name,
            quantity: item.quantity,
            priceUnit: item.discountPrice ?? item.price,
          })),
          currency: 'MNT',
          amountTotal: order.totalAmount,
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          discount: order.discountAmount,
          paymentMethod: order.paymentMethod,
          deliveryMode: order.deliveryMode,
          pickupTime: order.pickupTime,
        },
      });

      if (response?.success === false) {
        throw new Error(response.message || 'Odoo bridge захиалга үүсгэсэнгүй.');
      }

      const odooOrderRef = response?.odooOrderRef || response?.name || `SO-${response?.id ?? order.id}`;
      const odooOrderId = toOdooId(response?.odooOrderId ?? response?.id);
      this.mode = 'bridge';
      this.config.isConnected = true;
      this.config.lastSyncTime = new Date().toISOString();

      this.addLog(
        'Odoo захиалга үүсгэх',
        'success',
        `${order.id} → Odoo ${odooOrderRef} (${order.totalAmount.toLocaleString('mn-MN')}₮)${
          response?.duplicate ? ' · давхар үүсгэлгүй өмнөхийг буцаав' : ''
        }`
      );

      return { odooOrderRef, odooOrderId, success: true, mode: 'bridge' };
    } catch (error) {
      this.mode = 'simulated';
      this.config.isConnected = false;

      if (isDemoMode()) {
        const odooOrderRef = `SIM-SO-${new Date().getFullYear()}-${order.id.slice(-4)}`;
        this.addLog(
          'Odoo захиалга үүсгэх',
          'warning',
          `Odoo bridge олдсонгүй. ${order.id} захиалгад ДЕМО reference (${odooOrderRef}) олголоо.`
        );
        return { odooOrderRef, success: true, mode: 'simulated' };
      }

      this.addLog(
        'Odoo захиалга үүсгэх',
        'error',
        `${describeError(error)} ${order.id} захиалга ERP дээр бүртгэгдээгүй — дахин илгээх шаардлагатай.`
      );

      return { odooOrderRef: 'Синк амжилтгүй', success: false, mode: 'simulated' };
    } finally {
      this.pendingOrderIds.delete(order.id);
    }
  }

  /** Odoo sale.order state-үүдийг Delguur төлөв рүү map хийж татна */
  async fetchOrderStatuses(
    orders: Order[]
  ): Promise<{ success: boolean; message: string; updates: { orderId: string; status?: OrderStatus; invoiceRef?: string; odooOrderId?: number }[] }> {
    // Chef backend захиалгыг үүсмэгц Odoo руу өөрөө синк хийдэг тул "pending"
    // төлөвтэй захиалгын бодит дугаар энэ дуудлагаар л ирнэ.
    const candidates = orders.filter(
      (order) =>
        (order.odooSync.status === 'success' || order.odooSync.status === 'pending') &&
        Boolean(order.chefOrderRef)
    );
    if (candidates.length === 0) {
      return { success: true, message: 'Odoo төлөв шалгах захиалга алга.', updates: [] };
    }

    try {
      const response = await chefRequest<{ orders?: OdooOrderStatusPayload[] }>('/odoo/orders/status', {
        method: 'POST',
        timeoutMs: 10_000,
        body: {
          orders: candidates.map((order) => ({
            // Chef-ийн дугаараар — локал id нь Chef-д байхгүй (дээрхийг үз).
            externalOrderId: order.chefOrderRef || order.id,
            odooOrderRef: order.odooOrderRef,
            odooOrderId: order.odooOrderId,
          })),
        },
      });

      const payload = Array.isArray(response.orders) ? response.orders : [];
      const updates = payload.map((item) => ({
        orderId: toText(item.externalOrderId, ''),
        status: mapOdooState(item.state) ?? undefined,
        invoiceRef: toText(item.invoiceRef, ''),
        odooOrderId: toOdooId(item.odooOrderId),
      })).filter((item) => item.orderId);

      this.mode = 'bridge';
      this.config.isConnected = true;
      this.config.lastSyncTime = new Date().toISOString();
      this.addLog('Odoo төлөв татах', 'success', `${updates.length} захиалгын төлөв Odoo-с шинэчлэгдлээ.`);
      return { success: true, message: 'Odoo төлөв шинэчлэгдлээ.', updates };
    } catch (error) {
      this.addLog('Odoo төлөв татах', 'error', describeError(error));
      return { success: false, message: describeError(error), updates: [] };
    }
  }

  /** Paid / COD delivered захиалгуудад Odoo invoice үүсгэнэ */
  async createInvoice(order: Order): Promise<{ success: boolean; message: string; invoiceRef?: string }> {
    try {
      const response = await chefRequest<OdooInvoicePayload>('/odoo/invoices', {
        method: 'POST',
        timeoutMs: 12_000,
        body: {
          externalOrderId: order.id,
          odooOrderRef: order.odooOrderRef,
          odooOrderId: order.odooOrderId,
          paymentMethod: order.paymentMethod,
          paymentStatus: order.paymentStatus,
          amountTotal: order.totalAmount,
        },
      });

      if (response.success === false) throw new Error(response.message || 'Odoo invoice үүссэнгүй.');
      const invoiceRef = response.invoiceRef || response.name || `INV-${response.id ?? order.id}`;
      this.addLog('Odoo invoice үүсгэх', 'success', `${order.id} → ${invoiceRef}`);
      return { success: true, message: 'Odoo invoice үүслээ.', invoiceRef };
    } catch (error) {
      this.addLog('Odoo invoice үүсгэх', 'error', `${order.id}: ${describeError(error)}`);
      return { success: false, message: describeError(error) };
    }
  }

  /** Backend дээр хадгалсан sync log-уудыг уншина */
  async fetchPersistentLogs(): Promise<{ success: boolean; logs: OdooSyncLog[]; message: string }> {
    try {
      const response = await chefRequest<{ logs?: OdooSyncLog[] }>('/odoo/logs', { timeoutMs: 8000 });
      const logs = Array.isArray(response.logs) ? response.logs : [];
      this.syncLogs = [...logs, ...this.syncLogs].slice(0, MAX_LOGS);
      return { success: true, logs: this.getLogs(), message: 'Odoo log шинэчлэгдлээ.' };
    } catch (error) {
      return { success: false, logs: this.getLogs(), message: describeError(error) };
    }
  }

  /** Delguur/Chef order ба Odoo sale.order-ийг backend дээр тулгуулна */
  async reconcileOrders(): Promise<{ success: boolean; summary: OdooReconciliationSummary }> {
    const fallback: OdooReconciliationSummary = {
      checkedOrders: 0,
      missingInOdoo: 0,
      missingInDelguur: 0,
      amountMismatches: 0,
      statusMismatches: 0,
      message: '',
    };

    try {
      const response = await chefRequest<Partial<OdooReconciliationSummary>>('/odoo/reconcile', {
        method: 'POST',
        timeoutMs: 15_000,
      });
      const summary = {
        ...fallback,
        ...response,
        message: response.message || 'Odoo reconciliation дууслаа.',
      };
      this.addLog('Odoo reconciliation', 'success', summary.message);
      return { success: true, summary };
    } catch (error) {
      const summary = { ...fallback, message: describeError(error) };
      this.addLog('Odoo reconciliation', 'error', summary.message);
      return { success: false, summary };
    }
  }

  addLog(action: string, status: OdooSyncLog['status'], message: string): void {
    this.syncLogs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      action,
      status,
      message,
    });

    if (this.syncLogs.length > MAX_LOGS) {
      this.syncLogs.length = MAX_LOGS;
    }
  }
}

export const odooService = new OdooService();
