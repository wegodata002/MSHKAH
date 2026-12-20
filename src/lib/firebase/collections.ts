export const COLLECTIONS = {
  categories: "categories",
  products: "products",
  customers: "customers",
  orders: "orders",
  settings: "settings",
  banners: "banners",
  users: "users",
  uiTranslations: "ui_translations",
  assistant: "assistant",
  connectionTest: "connection-test",
  modifierGroups: "modifier_groups",
  modifierOptions: "modifier_options",
  productModifierGroups: "product_modifier_groups",
  productModifierOptions: "product_modifier_options",
  businessRules: "business_rules",
  suggestions: "suggestions",
  inventoryLinks: "inventory_links",
  pdfMenuTemplates: "pdfMenuTemplates",
  pdfMenuCategorySettings: "pdfMenuCategorySettings",
  pdfMenuProductSettings: "pdfMenuProductSettings",
  pdfMenuPages: "pdfMenuPages",
  printJobs: "printJobs",
  printAgentHeartbeats: "printAgentHeartbeats",
  /** Server only: the current printing outage (for the one email per outage). */
  printAlerts: "printAlerts",
  payments: "payments",
  ingredients: "ingredients",
  ingredientCategories: "ingredientCategories",
  purchaseUnits: "purchaseUnits",
  measureUnits: "measureUnits",
  dishRecipes: "dishRecipes",
  productCostLinks: "productCostLinks",
  ingredientPriceHistory: "ingredientPriceHistory",
  costingSettings: "costingSettings",
  costingSnapshots: "costingSnapshots",
  costingImportHistory: "costingImportHistory",
  breakEvenFixedCosts: "breakEvenFixedCosts",
  breakEvenVariableCosts: "breakEvenVariableCosts",
  breakEvenSettings: "breakEvenSettings",
  breakEvenSnapshots: "breakEvenSnapshots",
  cashFlowEntries: "cashFlowEntries",
  cashFlowSettings: "cashFlowSettings",
  suppliers: "suppliers",
  supplierPayments: "supplierPayments",
  supplierOpenings: "supplierOpenings",
  supplierOffers: "supplierOffers",
  purchaseInvoices: "purchaseInvoices",
  archivePurchaseInvoices: "archivePurchaseInvoices",
  archiveInventoryMovements: "archiveInventoryMovements",
  invoicePurgeBackups: "invoicePurgeBackups",
  invoiceAuditLog: "invoiceAuditLog",
  supplierItemMaps: "supplierItemMaps",
  purchasePriceRecords: "purchasePriceRecords",
  inventoryMovements: "inventoryMovements",
  inventoryBalances: "inventoryBalances",
  posImports: "posImports",
  posProductMaps: "posProductMaps",
  posColumnMaps: "posColumnMaps",
  posZReports: "posZReports",
  posFinanceEntries: "posFinanceEntries",
  stockCounts: "stockCounts",
  stockCountSessions: "stockCountSessions",
  reportRuns: "reportRuns",
  productChangeHistory: "productChangeHistory",
  salesAiReports: "salesAiReports",
  loyaltySettings: "loyaltySettings",
  loyaltyMembers: "loyaltyMembers",
  loyaltyPointsLedger: "loyaltyPointsLedger",
  loyaltyEnrollmentTokens: "loyaltyEnrollmentTokens",
  loyaltyRateLimit: "loyaltyRateLimit",
  /** Personal club coupons, one document per code (server only). */
  loyaltyCoupons: "loyaltyCoupons",
  /** One document per email hash → member id; guarantees one member per email (server only). */
  loyaltyEmailIndex: "loyaltyEmailIndex",
  /** Coffee card actions at the counter (cups, free cup, 10% used, undo) — server only. */
  loyaltyCoffeeLedger: "loyaltyCoffeeLedger",
  /** Couriers and waiters who sign in with a personal 4-digit code (server only; no client rule). */
  staffMembers: "staffMembers",
  /** Admin → Orders → "Close ready orders": one document per close — who, when, how many (server only). */
  orderDayCloses: "orderDayCloses",
  /** Admin → Reports → unfinished payments → bulk cancel: one document per action — who, when, which (server only). */
  orderBulkCancels: "orderBulkCancels",
  /** Admin → Sales: one document per sale (server only; no client rule). Copied onto `products.sales`. */
  sales: "sales",
  /** Admin → Sales → Bundles: one document per bundle (server only; no client rule). Read by the menu through /api/catalog/bundles. */
  bundles: "bundles",
  /** Devices signed in to the waiter screen (server only). */
  staffDevices: "staffDevices",
  /** Old one-time 6-digit pairing codes (no longer created; server only). */
  staffDevicePairings: "staffDevicePairings",
  /** The waiters' QR secret, `staffJoinKeys/waiter` (server only; read by the admin-only API). */
  staffJoinKeys: "staffJoinKeys",
  /** Store coupons by code (Admin → Coupons), e.g. MISHKAT10 (server only). */
  storeCoupons: "storeCoupons",
  /** The store-coupon discount the server priced for an order, by order id — used for the card charge (server only). */
  orderCoupons: "orderCoupons",
  /** Server-only computed figures (e.g. "popularity": best sellers). */
  stats: "stats",
} as const;

export const DEFAULT_STORE_ID = "mishkah";

export const STORAGE_PATHS = {
  products: "products",
  banners: "banners",
  categories: "categories",
  settings: "settings",
  modifiers: "modifiers",
  invoices: "purchase-invoices",
  invoiceFiles: "invoice-files",
  posZReports: "pos-z-reports",
  test: "test",
} as const;
