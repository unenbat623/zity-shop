import { beforeEach, describe, expect, it } from 'vitest';
import { DELIVERY_FEE, FREE_DELIVERY_THRESHOLD, MIN_ORDER_AMOUNT, useCartStore } from './useCartStore';
import { Product } from '../types';

/** Catalog products are uuids in the real store, and the cart now requires it. */
const CATALOG_ID = '00000000-0000-4000-8000-000000000001';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: CATALOG_ID,
    sku: 'TEST-001',
    name: 'Туршилтын бараа',
    price: 10_000,
    image: '',
    category: 'Хүнсний ногоо',
    categorySlug: 'vegetables',
    description: '',
    stock: 5,
    unit: 'кг',
    ...overrides,
  };
}

beforeEach(() => {
  useCartStore.getState().clearCart();
  useCartStore.setState({ deliveryMode: 'delivery' });
});

describe('нөөцийн хязгаар', () => {
  it('нөөцөөс илүү нэмэхийг зөвшөөрөхгүй', () => {
    const product = makeProduct({ stock: 3 });
    const store = useCartStore.getState();

    expect(store.addItem(product, 3).ok).toBe(true);
    expect(useCartStore.getState().getItemQuantity(CATALOG_ID)).toBe(3);

    // Нөөц дүүрсэн — дахин нэмэх боломжгүй
    const result = useCartStore.getState().addItem(product, 1);
    expect(result.ok).toBe(false);
    expect(useCartStore.getState().getItemQuantity(CATALOG_ID)).toBe(3);
  });

  it('нөөцөөс хэтэрсэн хүсэлтийг нөөцөөр хязгаарлана', () => {
    const product = makeProduct({ stock: 4 });
    const result = useCartStore.getState().addItem(product, 10);

    expect(result.ok).toBe(true);
    expect(useCartStore.getState().getItemQuantity(CATALOG_ID)).toBe(4);
  });

  it('нөөцгүй барааг огт нэмэхгүй', () => {
    const result = useCartStore.getState().addItem(makeProduct({ stock: 0 }));

    expect(result.ok).toBe(false);
    expect(useCartStore.getState().items).toHaveLength(0);
  });
});

describe('дүнгийн тооцоо', () => {
  it('хямдралтай үнийг ашиглана', () => {
    useCartStore.getState().addItem(makeProduct({ price: 10_000, discountPrice: 8_000 }), 2);
    expect(useCartStore.getState().getSubtotal()).toBe(16_000);
  });

  it('купон хувиар хямдруулна', () => {
    useCartStore.getState().addItem(makeProduct({ price: 10_000, stock: 10 }), 3);
    useCartStore.getState().applyCoupon('zity10');

    expect(useCartStore.getState().getSubtotal()).toBe(30_000);
    expect(useCartStore.getState().getDiscountAmount()).toBe(3_000);
  });

  it('буруу купоныг хүлээж авахгүй', () => {
    const result = useCartStore.getState().applyCoupon('BURUU');
    expect(result.ok).toBe(false);
    expect(useCartStore.getState().discountPercentage).toBe(0);
  });

  it('босгоос доош дүнд хүргэлтийн төлбөр авна', () => {
    useCartStore.getState().addItem(makeProduct({ price: 12_000, stock: 10 }), 1);
    expect(useCartStore.getState().getDeliveryFee()).toBe(DELIVERY_FEE);
  });

  it('босго давсан үед хүргэлт үнэгүй', () => {
    useCartStore.getState().addItem(makeProduct({ price: FREE_DELIVERY_THRESHOLD, stock: 10 }), 1);
    expect(useCartStore.getState().getDeliveryFee()).toBe(0);
  });

  it('очиж авах үед хүргэлтийн төлбөргүй', () => {
    useCartStore.getState().addItem(makeProduct({ price: 12_000, stock: 10 }), 1);
    useCartStore.getState().setDeliveryMode('pickup');
    expect(useCartStore.getState().getDeliveryFee()).toBe(0);
  });

  it('нийт дүн = дүн - хямдрал + хүргэлт', () => {
    useCartStore.getState().addItem(makeProduct({ price: 20_000, stock: 10 }), 1);
    useCartStore.getState().applyCoupon('ZITY10');

    const store = useCartStore.getState();
    expect(store.getTotalPrice()).toBe(20_000 - 2_000 + DELIVERY_FEE);
  });

  it('нийт дүн сөрөг болохгүй', () => {
    useCartStore.getState().addItem(makeProduct({ price: 100, stock: 10 }), 1);
    useCartStore.setState({ discountPercentage: 100 });
    expect(useCartStore.getState().getTotalPrice()).toBeGreaterThanOrEqual(0);
  });
});

describe('checkout шалгалт', () => {
  it('хоосон сагсыг зогсооно', () => {
    expect(useCartStore.getState().getCheckoutIssue()).toBe('Сагс хоосон байна.');
  });

  it('хүргэлтийн доод дүнг шалгана', () => {
    useCartStore.getState().addItem(makeProduct({ price: MIN_ORDER_AMOUNT - 1_000, stock: 10 }), 1);
    expect(useCartStore.getState().getCheckoutIssue()).toContain('доод дүн');
  });

  it('очиж авах цаг сонгоогүйг илрүүлнэ', () => {
    useCartStore.getState().addItem(makeProduct({ price: 30_000, stock: 10 }), 1);
    useCartStore.getState().setDeliveryMode('pickup');
    expect(useCartStore.getState().getCheckoutIssue()).toBe('Очиж авах цагаа сонгоно уу.');
  });

  it('бүх нөхцөл хангагдсан үед асуудалгүй', () => {
    useCartStore.getState().addItem(makeProduct({ price: 30_000, stock: 10 }), 1);
    expect(useCartStore.getState().getCheckoutIssue()).toBeNull();
  });
});

describe('тоо ширхэг өөрчлөх', () => {
  it('1-ээс бууруулбал сагснаас хасагдана', () => {
    useCartStore.getState().addItem(makeProduct(), 1);
    useCartStore.getState().decreaseQuantity(CATALOG_ID);
    expect(useCartStore.getState().items).toHaveLength(0);
  });

  it('setQuantity нөөцөөр хязгаарлагдана', () => {
    useCartStore.getState().addItem(makeProduct({ stock: 5 }), 1);
    const result = useCartStore.getState().setQuantity(CATALOG_ID, 99);

    expect(result.ok).toBe(false);
    expect(useCartStore.getState().getItemQuantity(CATALOG_ID)).toBe(5);
  });

  it('0 болговол хасагдана', () => {
    useCartStore.getState().addItem(makeProduct(), 2);
    useCartStore.getState().setQuantity(CATALOG_ID, 0);
    expect(useCartStore.getState().items).toHaveLength(0);
  });
});

describe('каталогтой тааруулах', () => {
  it('үнэ өөрчлөгдсөн барааг шинэ үнээр шинэчилнэ', () => {
    useCartStore.getState().addItem(makeProduct({ price: 10_000, stock: 10 }), 2);

    const result = useCartStore
      .getState()
      .reconcileWithCatalog([makeProduct({ price: 12_000, stock: 10 })]);

    expect(result.repriced).toEqual(['Туршилтын бараа']);
    expect(useCartStore.getState().getSubtotal()).toBe(24_000);
  });

  it('хямдралтай болсон барааны хямдралт үнээр тооцно', () => {
    useCartStore.getState().addItem(makeProduct({ price: 10_000, stock: 10 }), 1);

    useCartStore
      .getState()
      .reconcileWithCatalog([makeProduct({ price: 10_000, discountPrice: 8_000, stock: 10 })]);

    expect(useCartStore.getState().getSubtotal()).toBe(8_000);
  });

  it('каталогоос хасагдсан барааг тэмдэглэж checkout-г хаана', () => {
    useCartStore.getState().addItem(makeProduct({ price: 30_000, stock: 10 }), 1);

    const result = useCartStore.getState().reconcileWithCatalog([
      makeProduct({ id: 'other', sku: 'OTHER-1', name: 'Өөр бараа' }),
    ]);

    expect(result.unavailable).toEqual(['Туршилтын бараа']);
    expect(useCartStore.getState().items[0].isUnavailable).toBe(true);
    expect(useCartStore.getState().getCheckoutIssue()).toContain('дэлгүүрт байхгүй болсон');
  });

  it('ID солигдсон ч SKU-гаар таарвал бараа алдагдахгүй', () => {
    useCartStore.getState().addItem(makeProduct({ price: 10_000, stock: 10 }), 1);

    const result = useCartStore
      .getState()
      .reconcileWithCatalog([makeProduct({ id: 'chef-uuid-1', price: 11_000, stock: 10 })]);

    expect(result.unavailable).toHaveLength(0);
    expect(useCartStore.getState().items[0].id).toBe('chef-uuid-1');
    expect(useCartStore.getState().getSubtotal()).toBe(11_000);
  });

  it('нөөц багассан бол тоо ширхгийг буулгана', () => {
    useCartStore.getState().addItem(makeProduct({ stock: 10 }), 6);

    const result = useCartStore.getState().reconcileWithCatalog([makeProduct({ stock: 2 })]);

    expect(result.reducedQuantity).toEqual(['Туршилтын бараа']);
    expect(useCartStore.getState().getItemQuantity(CATALOG_ID)).toBe(2);
  });

  it('хоосон каталог сагсыг устгахгүй', () => {
    useCartStore.getState().addItem(makeProduct(), 1);
    const result = useCartStore.getState().reconcileWithCatalog([]);

    expect(result.unavailable).toHaveLength(0);
    expect(useCartStore.getState().items).toHaveLength(1);
  });
});

/**
 * When the Chef backend is unreachable the catalog falls back to a bundled
 * offline copy whose products carry placeholder ids ("p1") and prices that are
 * not the live ones. The server rejects those ids outright — `store_products.id`
 * is a uuid column — so a customer used to fill a basket at prices we would not
 * honour and only hit the wall at checkout. The cart is persisted, so a stale
 * one also outlives the outage that produced it.
 */
describe('офлайн каталогийн хуучирсан бараа', () => {
  it('placeholder id-тэй барааг захиалахыг зогсооно', () => {
    const offlineProduct = makeProduct({ id: 'p1', name: 'Үхрийн цул мах' });
    useCartStore.getState().addItem(offlineProduct, 1);

    const issue = useCartStore.getState().getCheckoutIssue();

    expect(issue).toContain('Үхрийн цул мах');
    expect(issue).toContain('хуучирсан');
  });

  it('нэг хуучин бараа байхад л бүх сагсыг зогсооно', () => {
    useCartStore.getState().addItem(makeProduct(), 1);
    useCartStore.getState().addItem(makeProduct({ id: 'p7', name: 'Хуучин' }), 1);

    expect(useCartStore.getState().getCheckoutIssue()).toContain('хуучирсан');
  });

  it('каталогийн жинхэнэ бараа хэвийн өнгөрнө', () => {
    useCartStore.getState().addItem(makeProduct({ price: MIN_ORDER_AMOUNT }), 1);

    expect(useCartStore.getState().getCheckoutIssue()).toBeNull();
  });

  it('хуучин барааг нөөцийн алдаанаас түрүүнд мэдэгдэнэ', () => {
    // Both problems at once: the stale id is the one the customer can act on,
    // and telling them to remove a product that is not really in the catalog
    // would be the more confusing message.
    useCartStore.getState().addItem(makeProduct({ id: 'p2', stock: 1 }), 1);
    useCartStore.setState((state) => ({
      items: state.items.map((item) => ({ ...item, isUnavailable: true })),
    }));

    expect(useCartStore.getState().getCheckoutIssue()).toContain('хуучирсан');
  });
});
