import { sql } from 'drizzle-orm';
import {
  bigserial,
  boolean,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * The MyPerkify database, from docs/05 "Conceptual data model".
 * Money is whole rupees in integers, never floats. Never add a CNIC or national ID column. [REQ]
 * Ids are text so the seeded sample data keeps the ids the app already uses.
 */

const id = () =>
  text('id')
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const at = (name: string) => timestamp(name, { withTimezone: true });

export const userRole = pgEnum('user_role', ['student', 'merchant_owner', 'cashier', 'admin']);
export const verificationStatus = pgEnum('verification_status', [
  'unverified',
  'pending',
  'verified',
  'rejected',
]);
export const verificationMethod = pgEnum('verification_method', ['email', 'card']);
export const merchantStatus = pgEnum('merchant_status', [
  'applied',
  'active',
  'on_hold',
  'suspended',
  'rejected',
]);
export const dealStatus = pgEnum('deal_status', ['draft', 'live', 'ended']);
export const dealMode = pgEnum('deal_mode', ['in_store', 'online', 'both']);
export const claimStatus = pgEnum('claim_status', ['pending', 'redeemed', 'expired', 'cancelled']);
export const orderSource = pgEnum('order_source', ['in_store', 'online']);
export const orderStatus = pgEnum('order_status', [
  'placed',
  'processing',
  'dispatched',
  'completed',
  'cancelled',
]);
export const paymentMethod = pgEnum('payment_method', ['cash_counter', 'cod', 'bank_transfer']);
export const ledgerType = pgEnum('ledger_type', ['commission', 'settlement', 'adjustment']);
export const settlementStatus = pgEnum('settlement_status', ['submitted', 'confirmed', 'rejected']);

// ---------- People ----------

export const universities = pgTable('universities', {
  id: id(),
  name: text('name').notNull(),
  city: text('city').notNull(),
  emailDomains: text('email_domains')
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  isActive: boolean('is_active').notNull().default(true),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull().default(''),
    /** Always stored lowercased and trimmed. */
    email: text('email').notNull(),
    role: userRole('role').notNull().default('student'),
    /** A shop owner or cashier belongs to one shop; a cashier also to one branch (D-10, D-12). */
    merchantId: text('merchant_id'),
    branchId: text('branch_id'),
    disabledAt: at('disabled_at'),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('users_email_unique').on(t.email)],
);

export const studentProfiles = pgTable('student_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  universityId: text('university_id').references(() => universities.id),
  status: verificationStatus('status').notNull().default('unverified'),
  method: verificationMethod('method'),
  methodLabel: text('method_label'),
  rejectionReason: text('rejection_reason'),
  submittedAt: at('submitted_at'),
  verifiedAt: at('verified_at'),
  verifiedBy: text('verified_by').references(() => users.id),
  /** Annual re-verification (proposed, B-16). */
  expiresAt: at('expires_at'),
});

/** A student card photo waiting for review. The file sits in the private bucket. */
export const verificationSubmissions = pgTable('verification_submissions', {
  id: id(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  method: verificationMethod('method').notNull(),
  /** Path in the private `student-cards` bucket. Cleared when the image is deleted. */
  fileRef: text('file_ref'),
  status: verificationStatus('status').notNull().default('pending'),
  reviewerId: text('reviewer_id').references(() => users.id),
  rejectionReason: text('rejection_reason'),
  createdAt: createdAt(),
  reviewedAt: at('reviewed_at'),
});

// ---------- Sign-in ----------

/** One-time sign-in and email-verification codes. Only a hash is stored. */
export const authCodes = pgTable(
  'auth_codes',
  {
    id: id(),
    email: text('email').notNull(),
    purpose: text('purpose', { enum: ['sign_in', 'verify_email'] }).notNull(),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: at('expires_at').notNull(),
    usedAt: at('used_at'),
    createdAt: createdAt(),
  },
  (t) => [index('auth_codes_email_idx').on(t.email, t.purpose, t.createdAt)],
);

/** Server-side sessions. The cookie holds a random token; only its hash is stored here. */
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    expiresAt: at('expires_at').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('sessions_token_unique').on(t.tokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
);

// ---------- Shops and deals ----------

export const categories = pgTable('categories', {
  id: id(),
  label: text('label').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
});

export const merchants = pgTable(
  'merchants',
  {
    id: id(),
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    initials: text('initials').notNull(),
    color: text('color').notNull(),
    categoryId: text('category_id').references(() => categories.id),
    description: text('description').notNull().default(''),
    status: merchantStatus('status').notNull().default('applied'),
    ownerUserId: text('owner_user_id').references(() => users.id),
    ownerName: text('owner_name').notNull().default(''),
    ownerEmail: text('owner_email').notNull().default(''),
    phone: text('phone').notNull().default(''),
    branchesNote: text('branches_note').notNull().default(''),
    rejectionReason: text('rejection_reason'),
    /** Null means the platform default from settings. */
    commissionRate: numeric('commission_rate', { precision: 5, scale: 4 }),
    /** Where students send transfers: the shop's own account (B-17). */
    payoutDetails: jsonb('payout_details').$type<{
      accountTitle?: string;
      bank?: string;
      iban?: string;
      raastId?: string;
      wallet?: string;
    }>(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('merchants_slug_unique').on(t.slug)],
);

export const branches = pgTable(
  'branches',
  {
    id: id(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    city: text('city').notNull(),
    address: text('address').notNull(),
    opensAt: text('opens_at').notNull(),
    closesAt: text('closes_at').notNull(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [index('branches_merchant_idx').on(t.merchantId)],
);

/** Presentation fields the deal page shows, kept together so the table stays simple. */
export type DealDisplay = {
  heading: string;
  summaryLine: string;
  stamp: { offer: string; label: string };
  stampLong: string;
  location: string;
  priceUnit: string | null;
  artSeed: number;
  image: string | null;
  facts: { icon: 'calendar' | 'clock' | 'store' | 'shield'; label: string }[];
  branchesHeading: string;
  terms: { label: string; value: string }[];
  optionsLegend: string;
  deliveryEstimate: string;
  endsLabel: string;
  relatedHeading: string;
};

export const deals = pgTable(
  'deals',
  {
    id: id(),
    slug: text('slug').notNull(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id, { onDelete: 'cascade' }),
    categoryId: text('category_id').references(() => categories.id),
    status: dealStatus('status').notNull().default('draft'),
    mode: dealMode('mode').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    maxQuantity: integer('max_quantity').notNull().default(1),
    claimsPerDay: integer('claims_per_day').notNull().default(1),
    startsAt: at('starts_at'),
    endsAt: at('ends_at'),
    display: jsonb('display').$type<DealDisplay>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('deals_slug_unique').on(t.slug),
    index('deals_live_idx').on(t.status, t.categoryId),
  ],
);

/** The branches a deal is valid at. */
export const dealBranches = pgTable(
  'deal_branches',
  {
    dealId: text('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.dealId, t.branchId] })],
);

/** The sellable item, such as Large 14". The student price is only ever sent to verified students. */
export const dealOptions = pgTable(
  'deal_options',
  {
    id: id(),
    dealId: text('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    subLabel: text('sub_label').notNull().default(''),
    regularPrice: integer('regular_price').notNull(),
    studentPrice: integer('student_price').notNull(),
    stock: integer('stock'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    index('deal_options_deal_idx').on(t.dealId),
    check('student_price_below_regular', sql`${t.studentPrice} < ${t.regularPrice}`),
  ],
);

export const savedDeals = pgTable(
  'saved_deals',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dealId: text('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.dealId] })],
);

export const cartItems = pgTable(
  'cart_items',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    dealId: text('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    optionId: text('option_id')
      .notNull()
      .references(() => dealOptions.id, { onDelete: 'cascade' }),
    quantity: integer('quantity').notNull().default(1),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('cart_items_unique').on(t.userId, t.optionId)],
);

// ---------- Claims, orders and money ----------

export const claims = pgTable(
  'claims',
  {
    id: id(),
    code: text('code').notNull(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id),
    dealId: text('deal_id')
      .notNull()
      .references(() => deals.id),
    optionId: text('option_id')
      .notNull()
      .references(() => dealOptions.id),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id),
    branchId: text('branch_id')
      .notNull()
      .references(() => branches.id),
    /** The student price at the moment of claiming. */
    amount: integer('amount').notNull(),
    status: claimStatus('status').notNull().default('pending'),
    expiresAt: at('expires_at').notNull(),
    approvedBy: text('approved_by').references(() => users.id),
    approvedAt: at('approved_at'),
    createdAt: createdAt(),
  },
  (t) => [
    // A code is unique among live claims at the same shop.
    uniqueIndex('claims_live_code_unique')
      .on(t.merchantId, t.code)
      .where(sql`${t.status} = 'pending'`),
    index('claims_user_idx').on(t.userId, t.createdAt),
    index('claims_merchant_idx').on(t.merchantId, t.status),
  ],
);

export const orders = pgTable(
  'orders',
  {
    id: id(),
    number: text('number').notNull(),
    studentId: text('student_id')
      .notNull()
      .references(() => users.id),
    /** Kept so receipts and history stay right after a profile changes. */
    studentName: text('student_name').notNull(),
    studentUniversity: text('student_university').notNull(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id),
    source: orderSource('source').notNull(),
    claimId: text('claim_id').references(() => claims.id),
    subtotal: integer('subtotal').notNull(),
    discount: integer('discount').notNull(),
    deliveryFee: integer('delivery_fee').notNull().default(0),
    total: integer('total').notNull(),
    paymentMethod: paymentMethod('payment_method').notNull(),
    status: orderStatus('status').notNull().default('placed'),
    deliveryAddress: text('delivery_address'),
    branchName: text('branch_name'),
    checkoutId: text('checkout_id'),
    createdAt: createdAt(),
    completedAt: at('completed_at'),
  },
  (t) => [
    uniqueIndex('orders_number_unique').on(t.number),
    // One order per claim, so a double tap on Approve can never make two.
    uniqueIndex('orders_claim_unique').on(t.claimId),
    index('orders_merchant_idx').on(t.merchantId, t.createdAt),
    index('orders_student_idx').on(t.studentId, t.createdAt),
  ],
);

export const orderItems = pgTable('order_items', {
  id: id(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  dealId: text('deal_id').references(() => deals.id),
  optionId: text('option_id').references(() => dealOptions.id),
  title: text('title').notNull(),
  regularPrice: integer('regular_price').notNull(),
  studentPrice: integer('student_price').notNull(),
  quantity: integer('quantity').notNull(),
});

/** Append-only. Never update a row; correct it with an adjustment. */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: id(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id),
    orderId: text('order_id').references(() => orders.id),
    orderNumber: text('order_number'),
    type: ledgerType('type').notNull(),
    /** Positive adds to what the shop owes. Negative reduces it. */
    amount: integer('amount').notNull(),
    saleValue: integer('sale_value'),
    rateSnapshot: numeric('rate_snapshot', { precision: 5, scale: 4 }),
    createdBy: text('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('ledger_merchant_idx').on(t.merchantId, t.createdAt),
    // Commission is written once per completed order.
    uniqueIndex('ledger_commission_once')
      .on(t.orderId)
      .where(sql`${t.type} = 'commission'`),
  ],
);

export const settlements = pgTable(
  'settlements',
  {
    id: id(),
    merchantId: text('merchant_id')
      .notNull()
      .references(() => merchants.id),
    amount: integer('amount').notNull(),
    reference: text('reference').notNull(),
    proofRef: text('proof_ref'),
    status: settlementStatus('status').notNull().default('submitted'),
    confirmedBy: text('confirmed_by').references(() => users.id),
    createdAt: createdAt(),
    confirmedAt: at('confirmed_at'),
  },
  (t) => [index('settlements_merchant_idx').on(t.merchantId, t.createdAt)],
);

export const receipts = pgTable('receipts', {
  id: id(),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  transactionId: text('transaction_id').notNull(),
  fileRef: text('file_ref'),
  emailedAt: at('emailed_at'),
});

// ---------- Platform ----------

export const reports = pgTable('reports', {
  id: id(),
  userId: text('user_id').references(() => users.id),
  dealId: text('deal_id').references(() => deals.id),
  claimId: text('claim_id').references(() => claims.id),
  reason: text('reason').notNull().default(''),
  status: text('status').notNull().default('open'),
  createdAt: createdAt(),
});

export const businessApplications = pgTable('business_applications', {
  id: id(),
  merchantId: text('merchant_id').references(() => merchants.id),
  payload: jsonb('payload').notNull(),
  createdAt: createdAt(),
});

export const contactMessages = pgTable('contact_messages', {
  id: id(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  topic: text('topic'),
  message: text('message').notNull(),
  createdAt: createdAt(),
});

/** Single-row platform settings. The values are defaults for D-05. */
export const settings = pgTable('settings', {
  id: integer('id').primaryKey().default(1),
  commissionRate: numeric('commission_rate', { precision: 5, scale: 4 }).notNull().default('0.05'),
  holdThreshold: integer('hold_threshold').notNull().default(2000),
});

export const auditLog = pgTable(
  'audit_log',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actorId: text('actor_id').references(() => users.id),
    action: text('action').notNull(),
    entity: text('entity').notNull(),
    entityId: text('entity_id'),
    metadata: jsonb('metadata'),
    createdAt: createdAt(),
  },
  (t) => [index('audit_entity_idx').on(t.entity, t.entityId)],
);
