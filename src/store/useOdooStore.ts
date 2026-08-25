import { create } from 'zustand';
import { OdooConfig, OdooReconciliationSummary, OdooSyncLog } from '../types';
import { odooService, OdooMode } from '../services/odooService';
import { useCatalogStore } from './useCatalogStore';
import { useOrderStore } from './useOrderStore';

interface OdooState {
  config: OdooConfig;
  logs: OdooSyncLog[];
  mode: OdooMode;
  isSyncing: boolean;
  isRetryingFailed: boolean;
  isSyncingStatuses: boolean;
  isCreatingInvoices: boolean;
  isReconciling: boolean;
  isTesting: boolean;
  lastResult: { ok: boolean; message: string } | null;
  reconciliation: OdooReconciliationSummary | null;

  updateConfig: (newConfig: Partial<Pick<OdooConfig, 'url' | 'db' | 'username' | 'autoSync'>>) => void;
  testConnection: () => Promise<boolean>;
  triggerSync: () => Promise<void>;
  retryFailedOrders: () => Promise<number>;
  retryFailedOdooOrders: () => Promise<number>;
  syncOrderStatuses: () => Promise<number>;
  createMissingInvoices: () => Promise<number>;
  loadPersistentLogs: () => Promise<void>;
  reconcileOrders: () => Promise<void>;
  clearResult: () => void;
}

function snapshot() {
  return {
    config: odooService.getConfig(),
    logs: odooService.getLogs(),
    mode: odooService.getMode(),
  };
}

export const useOdooStore = create<OdooState>((set) => ({
  ...snapshot(),
  isSyncing: false,
  isRetryingFailed: false,
  isSyncingStatuses: false,
  isCreatingInvoices: false,
  isReconciling: false,
  isTesting: false,
  lastResult: null,
  reconciliation: null,

  updateConfig: (newConfig) => {
    odooService.updateConfig(newConfig);
    set({ ...snapshot() });
  },

  testConnection: async () => {
    set({ isTesting: true, lastResult: null });
    const result = await odooService.testConnection();
    set({ ...snapshot(), isTesting: false, lastResult: { ok: result.success, message: result.message } });
    return result.success;
  },

  triggerSync: async () => {
    set({ isSyncing: true, lastResult: null });

    // Odoo bridge болон Zity Chef каталогийг зэрэг шинэчилнэ
    const [odooResult] = await Promise.all([
      odooService.fetchProducts(),
      useCatalogStore.getState().loadProducts({ force: true }),
    ]);

    if (odooResult.mode === 'bridge') {
      useCatalogStore.getState().applyOdooProducts(odooResult.products);
    }

    set({
      ...snapshot(),
      isSyncing: false,
      lastResult: {
        ok: odooResult.mode === 'bridge',
        message:
          odooResult.mode === 'bridge'
            ? `Odoo-с ${odooResult.products.length} бараа шинэчлэгдлээ.`
            : 'Odoo bridge холбогдоогүй тул Zity Chef / локал каталогоор шинэчиллээ.',
      },
    });
  },

  retryFailedOrders: async () => {
    const failedOrders = useOrderStore
      .getState()
      .orders.filter((order) => order.odooSync.status === 'failed' || order.chefSync.status === 'failed');

    if (failedOrders.length === 0) {
      set({ lastResult: { ok: true, message: 'Дахин илгээх захиалга алга.' } });
      return 0;
    }

    set({ isRetryingFailed: true, lastResult: null });

    await failedOrders.reduce(
      (promise, order) => promise.then(() => useOrderStore.getState().retrySync(order.id)),
      Promise.resolve()
    );

    const remaining = useOrderStore
      .getState()
      .orders.filter((order) => order.odooSync.status === 'failed' || order.chefSync.status === 'failed').length;
    const fixed = Math.max(0, failedOrders.length - remaining);

    odooService.addLog(
      'Амжилтгүй синкүүдийг дахин илгээх',
      remaining === 0 ? 'success' : fixed > 0 ? 'warning' : 'error',
      `${fixed}/${failedOrders.length} захиалга амжилттай дахин синк хийгдлээ.`
    );

    set({
      ...snapshot(),
      isRetryingFailed: false,
      lastResult: {
        ok: remaining === 0,
        message:
          remaining === 0
            ? 'Бүх амжилтгүй синк дахин илгээгдлээ.'
            : `${remaining} захиалга амжилтгүй хэвээр байна.`,
      },
    });

    return fixed;
  },

  retryFailedOdooOrders: async () => {
    const failedOrders = useOrderStore
      .getState()
      .orders.filter((order) => order.odooSync.status === 'failed');

    if (failedOrders.length === 0) {
      set({ lastResult: { ok: true, message: 'Дахин илгээх Odoo захиалга алга.' } });
      return 0;
    }

    set({ isRetryingFailed: true, lastResult: null });

    await failedOrders.reduce(
      (promise, order) => promise.then(() => useOrderStore.getState().retrySync(order.id)),
      Promise.resolve()
    );

    const remaining = useOrderStore
      .getState()
      .orders.filter((order) => order.odooSync.status === 'failed').length;
    const fixed = Math.max(0, failedOrders.length - remaining);

    odooService.addLog(
      'Odoo failed sync retry',
      remaining === 0 ? 'success' : fixed > 0 ? 'warning' : 'error',
      `${fixed}/${failedOrders.length} Odoo захиалга дахин синк хийгдлээ.`
    );

    set({
      ...snapshot(),
      isRetryingFailed: false,
      lastResult: {
        ok: remaining === 0,
        message: remaining === 0 ? 'Бүх Odoo алдаа дахин илгээгдлээ.' : `${remaining} Odoo алдаа үлдлээ.`,
      },
    });

    return fixed;
  },

  syncOrderStatuses: async () => {
    set({ isSyncingStatuses: true, lastResult: null });
    const result = await odooService.fetchOrderStatuses(useOrderStore.getState().orders);

    if (result.success && result.updates.length > 0) {
      useOrderStore.setState((state) => ({
        orders: state.orders.map((order) => {
          const update = result.updates.find((item) => item.orderId === order.id);
          if (!update) return order;

          return {
            ...order,
            status: update.status ?? order.status,
            odooOrderId: update.odooOrderId ?? order.odooOrderId,
            odooInvoiceRef: update.invoiceRef || order.odooInvoiceRef,
            paymentStatus:
              update.status === 'delivered' && order.paymentMethod === 'cod'
                ? 'paid'
                : order.paymentStatus,
          };
        }),
      }));
    }

    set({
      ...snapshot(),
      isSyncingStatuses: false,
      lastResult: { ok: result.success, message: result.message },
    });

    return result.updates.length;
  },

  createMissingInvoices: async () => {
    const invoiceable = useOrderStore
      .getState()
      .orders.filter(
        (order) =>
          order.odooSync.status === 'success' &&
          !order.odooInvoiceRef &&
          (order.paymentStatus === 'paid' || order.status === 'delivered')
      );

    if (invoiceable.length === 0) {
      set({ lastResult: { ok: true, message: 'Invoice үүсгэх захиалга алга.' } });
      return 0;
    }

    set({ isCreatingInvoices: true, lastResult: null });
    let created = 0;

    for (const order of invoiceable) {
      const result = await odooService.createInvoice(order);
      if (!result.success || !result.invoiceRef) continue;
      created += 1;
      useOrderStore.setState((state) => ({
        orders: state.orders.map((item) =>
          item.id === order.id ? { ...item, odooInvoiceRef: result.invoiceRef } : item
        ),
      }));
    }

    set({
      ...snapshot(),
      isCreatingInvoices: false,
      lastResult: {
        ok: created === invoiceable.length,
        message: `${created}/${invoiceable.length} Odoo invoice үүслээ.`,
      },
    });

    return created;
  },

  loadPersistentLogs: async () => {
    const result = await odooService.fetchPersistentLogs();
    set({
      ...snapshot(),
      lastResult: { ok: result.success, message: result.message },
    });
  },

  reconcileOrders: async () => {
    set({ isReconciling: true, lastResult: null });
    const result = await odooService.reconcileOrders();
    set({
      ...snapshot(),
      isReconciling: false,
      reconciliation: result.summary,
      lastResult: { ok: result.success, message: result.summary.message },
    });
  },

  clearResult: () => set({ lastResult: null }),
}));
