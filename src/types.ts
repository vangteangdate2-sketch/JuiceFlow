export type AppLanguage = 'en' | 'km';

export type AppFontSize = 'compact' | 'default' | 'large';

export type AppTab =
  | 'dashboard'
  | 'sales'
  | 'products'
  | 'inventory'
  | 'expenses'
  | 'reports'
  | 'settings';

export type PaymentMethod = 'cash' | 'khqr' | 'aba' | 'acleda';

export type IngredientUnit = 'g' | 'kg' | 'ml' | 'L' | 'pcs';

export type NetSizeUnit = 'ml' | 'L' | 'g' | 'kg';

export type ProductType = 'PACKAGED' | 'PREPARED_TO_ORDER';

export type StockClassification = 'packaged' | 'ingredient';

export type DefaultProductCategory =
  | 'juice'
  | 'smoothie'
  | 'tea'
  | 'coffee'
  | 'specialty'
  | 'packaged'
  | 'snack';

export type ProductCategory = string;

export type CategoryScope = 'product' | 'inventory' | 'both';

export type CategoryColorKey =
  | 'emerald'
  | 'amber'
  | 'sky'
  | 'teal'
  | 'indigo'
  | 'purple'
  | 'orange'
  | 'rose'
  | 'lime'
  | 'stone';

export interface CategoryItem {
  id: string;
  name: string;
  nameVi?: string;
  scope: CategoryScope;
  color?: CategoryColorKey;
  sortOrder: number;
  isSystem?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export type ExpenseCategory =
  | 'ingredients'
  | 'packaging'
  | 'utilities'
  | 'rent'
  | 'equipment'
  | 'transport'
  | 'household'
  | 'travel'
  | 'other';

export type ExpenseScope = 'business' | 'household';

export type MovementType =
  | 'opening_stock'
  | 'purchase'
  | 'sale_consumption'
  | 'void_restore'
  | 'return_restore'
  | 'stock_count'
  | 'adjustment'
  | 'damaged'
  | 'expired';

export interface RecipeItem {
  ingredientId: string;
  quantity: number;
  unit?: IngredientUnit; // Optional display/entry unit; converted to ingredient's base unit on deduction
}

export interface PackOption {
  id: string;
  label: string; // e.g., "Carton (24 pcs)", "6-Pack"
  unitsPerPack: number; // e.g., 24, 6
  costKhr: number; // Entered manually (e.g., 12000) — never auto-derived from unit selling price
  priceKhr: number; // Entered manually (e.g., 15000) — independent of unitsPerPack * unitPrice
  barcode?: string; // Optional dedicated carton/pack barcode
  sellableOnPos?: boolean; // True when this carton/pack can be sold directly on POS; false = restock-only pack
}

export interface PackagingBarcode {
  id?: string;
  barcode: string;
  label: string; // e.g., "Carton (24 bottles)", "6-Pack"
  unitsPerPack: number; // e.g., 24, 6
  costKhr?: number;
  priceKhr?: number;
  sellableOnPos?: boolean;
}

export interface ProductVariant {
  id: string;
  name: string; // e.g., "Small", "Medium", "Large", "Standard"
  nameVi: string;
  priceKhr: number;
  costPriceKhr?: number;
  barcode?: string;
  recipe: RecipeItem[];
  recipeVersion: number;
}

export interface Product {
  id: string;
  name: string;
  nameVi: string;
  brand?: string;
  netSizeValue?: string; // e.g., "500", "1.5" (Retail Packaged only)
  netSizeUnit?: NetSizeUnit; // 'ml' | 'L' | 'g' | 'kg'
  category: ProductCategory;
  categoryId?: string;
  productType: ProductType;
  priceKhr: number;
  costPriceKhr: number;
  markupPercent?: number;
  manualPriceOverride?: boolean;
  allowSingleUnitSale?: boolean; // Defaults to true; set to false for Carton/Pack-Only wholesale retail products
  imageUrl: string;
  active: boolean;
  // Barcode & packaging identifiers (primarily for PACKAGED retail items)
  barcode?: string;
  packSizes?: PackOption[];
  packagingBarcodes?: PackagingBarcode[];
  // Direct stock balance for PACKAGED items
  stockQty: number;
  reorderLevel: number;
  unit: IngredientUnit;
  supplier: string;
  // Default recipe for Made-to-Order items
  recipe: RecipeItem[];
  recipeVersion: number;
  // Multi-variant definitions (Small / Medium / Large or single Standard variant)
  variants: ProductVariant[];
  createdAt?: string;
  updatedAt?: string;
}

export interface Ingredient {
  id: string;
  name: string;
  nameVi: string;
  categoryId?: string;
  barcode?: string;
  unit: IngredientUnit;
  stockQty: number;
  reorderLevel: number;
  unitCostKhr: number;
  supplier: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SaleDeductionSnapshot {
  itemId: string;
  itemName: string;
  itemClassification: StockClassification;
  unit: IngredientUnit;
  qtyPerSaleUnit: number; // Exact stock deducted per 1 unit of this SaleItem
  totalDeductedQty: number;
  unitCostKhr: number;
}

export interface SaleItem {
  lineId?: string;
  productId: string;
  categoryId?: string;
  variantId?: string;
  variantName?: string;
  variantNameVi?: string;
  packId?: string;
  packLabel?: string;
  unitsPerPack?: number;
  productType?: ProductType;
  recipeVersion?: number;
  productName: string;
  productNameVi: string;
  quantity: number;
  returnedQty?: number;
  unitPriceKhr: number;
  unitCogsKhr: number;
  lineTotalKhr: number;
  deductions?: SaleDeductionSnapshot[];
}

export interface SaleReturnItem {
  lineId: string;
  productId: string;
  variantId?: string;
  productName: string;
  quantity: number;
  refundAmountKhr: number;
  restoredCogsKhr: number;
}

export interface SaleReturnRecord {
  id: string;
  returnDate: string; // YYYY-MM-DD (Asia/Phnom_Penh)
  createdAt: string;
  recordedBy: string;
  reason: string;
  refundTotalKhr: number;
  restoredCogsKhr: number;
  items: SaleReturnItem[];
}

export type SaleStatus = 'completed' | 'partially_returned' | 'refunded' | 'voided';

export type KhqrProviderName = 'bakong' | 'aba_payway' | 'acleda';

export type KhqrSessionStatus = 'pending' | 'paid' | 'expired' | 'overridden';

export type KhqrVerificationMethod = 'webhook' | 'poll' | 'manual_override' | null;

export interface KhqrSettlementMeta {
  orderId: string;
  provider: KhqrProviderName;
  status: Extract<KhqrSessionStatus, 'paid' | 'overridden'>;
  verificationMethod: KhqrVerificationMethod;
  settledAt: string;
}

export interface KhqrCreateOrderItem {
  name: string;
  variantOrPack?: string;
  quantity: number;
  unitsPerPack?: number;
  unit?: string;
  lineTotalKhr: number;
}

export interface KhqrCreateRequest {
  orderId: string;
  orderNumber: string;
  amountKhr: number;
  amountUsd: number;
  currency?: 'KHR' | 'USD';
  paymentMethod: PaymentMethod;
  cashier: string;
  customerName?: string;
  note?: string;
  items: KhqrCreateOrderItem[];
}

export interface KhqrCreateResponse {
  orderId: string;
  orderNumber: string;
  provider: KhqrProviderName;
  status: KhqrSessionStatus;
  qrString: string;
  qrMd5: string;
  amountKhr: number;
  amountUsd: number;
  currency: 'KHR' | 'USD';
  expiresAt: string;
}

export interface KhqrStatusResponse {
  orderId: string;
  provider: KhqrProviderName;
  status: KhqrSessionStatus;
  settledAt: string | null;
  verificationMethod: KhqrVerificationMethod;
  expiresAt: string;
}

export interface KhqrOverrideResponse {
  ok: boolean;
  orderId: string;
  provider: KhqrProviderName;
  status: KhqrSessionStatus;
  settledAt: string | null;
  verificationMethod: KhqrVerificationMethod;
}

export interface Sale {
  id: string;
  clientTxId?: string;
  orderNumber: string;
  saleDate: string; // YYYY-MM-DD (Asia/Phnom_Penh)
  items: SaleItem[];
  subtotalKhr?: number;
  totalKhr: number;
  refundedKhr?: number;
  netTotalKhr?: number;
  cogsKhr: number;
  refundedCogsKhr?: number;
  paymentMethod: PaymentMethod;
  cash_received_usd?: number | null;
  cash_received_khr?: number | null;
  exchange_rate_used?: number | null;
  change_given_khr?: number | null;
  khqrOrderId?: string;
  khqrProvider?: KhqrProviderName;
  khqrVerificationMethod?: KhqrVerificationMethod;
  khqrSettledAt?: string;
  customerName: string;
  note: string;
  recordedBy: string;
  status: SaleStatus;
  returns?: SaleReturnRecord[];
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  createdAt: string;
}

export interface Expense {
  id: string;
  expenseDate: string; // YYYY-MM-DD (Asia/Phnom_Penh)
  title: string;
  category: ExpenseCategory;
  scope: ExpenseScope;
  amountKhr: number;
  paymentMethod: PaymentMethod;
  vendor: string;
  note: string;
  linkedIngredientId: string;
  isInventoryPurchase?: boolean; // True for legacy linked ingredient purchases so reports never double-count with COGS
  recordedBy: string;
  createdAt: string;
}

export interface StockMovement {
  id: string;
  itemId?: string; // Unified item ID (product.id or ingredient.id); mirrors ingredientId for backward compat
  itemName?: string;
  itemClassification?: StockClassification;
  ingredientId: string; // Preserved for backward compatibility with legacy Firestore docs
  ingredientName: string;
  movementType: MovementType;
  deltaQty: number;
  unit: IngredientUnit;
  unitCostKhr?: number;
  totalCostKhr: number;
  referenceId: string;
  movementDate: string; // YYYY-MM-DD (Asia/Phnom_Penh)
  note: string;
  recordedBy: string;
  createdAt: string;
}

export interface PurchaseRecord {
  id: string;
  purchaseDate: string; // YYYY-MM-DD (Asia/Phnom_Penh)
  itemId: string;
  itemName: string;
  itemClassification: StockClassification;
  quantity: number; // Base units added to inventory
  packCount?: number;
  unitsPerPack?: number;
  unit: IngredientUnit;
  totalCostKhr: number;
  unitCostKhr: number;
  paymentMethod: PaymentMethod;
  supplier: string;
  barcodeScanned?: string;
  note: string;
  recordedBy: string;
  createdAt: string;
}

export type BarcodeFormat =
  | 'EAN_13'
  | 'EAN_8'
  | 'UPC_A'
  | 'UPC_E'
  | 'CODE_128'
  | 'QR_CODE'
  | 'INTERNAL';

export type BarcodePackagingType = 'unit' | 'pack' | 'carton' | 'variant';

export type BarcodeSource = 'manufacturer' | 'internal' | 'open_food_facts';

export type BarcodeRegistryItemType = 'product' | 'ingredient';

export interface BarcodeRegistryRecord {
  id: string; // Deterministic doc ID (bc_<hex>) strictly preserving leading zeros
  code: string; // Exact trimmed string identifier (never coerced to number)
  format: BarcodeFormat;
  itemType?: BarcodeRegistryItemType;
  productId?: string;
  ingredientId?: string;
  variantId?: string;
  packagingType: BarcodePackagingType;
  label: string;
  unitsPerScan: number; // >= 1 (e.g., 1 for single unit, 6 for 6-pack, 24 for carton)
  active: boolean;
  source: BarcodeSource;
  createdAt?: string;
  updatedAt?: string;
}

export interface ExternalBarcodePrefill {
  barcode: string;
  source: 'open_food_facts';
  name: string;
  nameVi?: string;
  brand?: string;
  suggestedCategory?: ProductCategory;
  packQuantityText?: string;
  imageUrl?: string;
}

export interface BarcodeResolutionResult {
  found: boolean;
  code: string;
  format: BarcodeFormat;
  source: 'firestore_registry' | 'local_registry' | 'open_food_facts' | 'not_found';
  itemType?: BarcodeRegistryItemType;
  product?: Product;
  ingredient?: Ingredient;
  variant?: ProductVariant;
  pack?: PackOption;
  registryRecord?: BarcodeRegistryRecord;
  unitsPerScan: number;
  packagingType?: BarcodePackagingType;
  packLabel?: string;
  externalPrefill?: ExternalBarcodePrefill | null;
  lookedUpExternally: boolean;
}

export interface WorkspaceSettings {
  workspaceId: string;
  inviteCode: string;
  name: string;
  location: string;
  currency: 'KHR';
  usdRate: number;
  posExchangeRate?: number;
  language: AppLanguage;
  familyMembers: string[];
  activeOperator: string;
  lowStockDefault: number;
  allowNegativeStock?: boolean;
  enableOpenFoodFactsLookup?: boolean;
  timezone?: string; // 'Asia/Phnom_Penh'
}

export interface BiometricSecurityConfig {
  enabled: boolean;
  biometricEnrolled: boolean;
  credentialId: string | null;
  pinHash: string | null;
  pinSalt: string | null;
  lockOnBackground: boolean;
}
