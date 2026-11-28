export {
  getProducts,
  getProductById,
  getPopularProducts,
  getAllProductsForExport,
  subscribeToProducts,
  createProduct,
  updateProduct,
  deleteProduct,
  reorderProducts,
  saveProductSortOrders,
  readOneProductForTest,
} from "./productService";

export {
  saveProductEditorChanges,
  type ProductEditorSaveInput,
  type ProductEditorSaveResult,
} from "./productEditorSaveService";

export {
  getCategories,
  getCategoryById,
  getAllCategoriesForExport,
  subscribeToCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  reorderCategories,
  readOneCategoryForTest,
} from "./categoryService";

export {
  getModifierGroups,
  subscribeToModifierGroups,
  createModifierGroup,
  updateModifierGroup,
  deleteModifierGroup,
  duplicateModifierGroup,
  reorderModifierGroups,
  getModifierOptions,
  subscribeToModifierOptions,
  createModifierOption,
  updateModifierOption,
  deleteModifierOption,
  reorderModifierOptions,
  linkProductModifierGroup,
  updateProductModifierGroup,
  unlinkProductModifierGroup,
  getProductModifierGroups,
  getProductModifierOptions,
  reorderProductModifierGroups,
  syncProductModifierLinks,
  loadProductBuilderConfig,
  subscribeToProductBuilderConfig,
  getBusinessRules,
  subscribeToBusinessRules,
  createBusinessRule,
  updateBusinessRule,
  deleteBusinessRule,
  createProductSuggestion,
  updateProductSuggestion,
  deleteProductSuggestion,
  upsertInventoryLink,
} from "./modifierService";

export {
  getCustomers,
  getCustomerById,
  getTopCustomers,
  subscribeToCustomers,
  createCustomer,
  updateCustomer,
  deleteCustomer,
  getOrCreateGuestCustomer,
  GUEST_CUSTOMER_ID,
} from "./customerService";

export {
  getOrders,
  getOrderById,
  getOrdersByCustomer,
  getOrderStats,
  subscribeToOrders,
  createOrder,
  updateOrder,
  updateOrderStatus,
  updateOrderItemExtras,
  deleteOrder,
} from "./orderService";

export {
  getBanners,
  subscribeToBanners,
  subscribeToAllBanners,
  createBanner,
  updateBanner,
  deleteBanner,
  reorderBanners,
} from "./bannerService";

export {
  uploadImageWithProgress,
  uploadProductImage,
  uploadCategoryImage,
  uploadBannerImage,
  uploadSettingsImage,
  uploadModifierOptionImage,
  deleteImageByUrl,
  deleteImage,
  storagePathFromUrl,
  uploadTestImage,
} from "./storageService";

export {
  getSettings,
  subscribeToSettings,
  updateSettings,
} from "./settingsService";

export {
  testFirebaseConnection,
  runFirestoreWriteTest,
  isConnectionHealthy,
} from "./connectionService";

export type { ConnectionTestResult } from "./connectionService";
