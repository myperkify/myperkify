/**
 * Fills the database with the same [SAMPLE] data the mock API serves: fictional shops, deals,
 * demo staff and order history. It wipes every table first, so it is for development only.
 *
 *   npm run db:seed -- --yes
 */
import { loadEnvConfig } from '@next/env';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

loadEnvConfig(process.cwd());

async function main() {
  if (!process.argv.includes('--yes')) {
    console.error('This wipes every table and loads sample data. Run again with --yes.');
    process.exit(1);
  }
  if (process.env.VERCEL_ENV === 'production') {
    console.error('Refusing to seed a production deployment.');
    process.exit(1);
  }

  const url = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (!url) throw new Error('DIRECT_URL is not set. See docs/09-accounts-setup.md.');

  // Imported here so env vars are loaded first.
  const schema = await import('../src/server/db/schema');
  const { getDb } = await import('../src/mocks/db');
  const { CATEGORIES } = await import('../src/mocks/seed/deals');
  const { UNIVERSITIES } = await import('../src/mocks/seed/universities');

  const client = postgres(url, { prepare: false, max: 1, ssl: 'require' });
  const db = drizzle(client, { schema });
  const mock = getDb();
  const date = (ms: number | null) => (ms === null ? null : new Date(ms));

  await db.transaction(async (tx) => {
    const tables = [
      'audit_log',
      'contact_messages',
      'business_applications',
      'reports',
      'receipts',
      'settlements',
      'ledger_entries',
      'order_items',
      'orders',
      'claims',
      'cart_items',
      'saved_deals',
      'deal_options',
      'deal_branches',
      'deals',
      'branches',
      'merchants',
      'categories',
      'sessions',
      'auth_codes',
      'verification_submissions',
      'student_profiles',
      'users',
      'universities',
      'settings',
    ];
    await tx.execute(sql.raw(`TRUNCATE ${tables.map((t) => `"${t}"`).join(', ')} CASCADE`));

    await tx.insert(schema.settings).values({
      id: 1,
      commissionRate: String(mock.settings.commissionRate),
      holdThreshold: mock.settings.threshold,
    });

    await tx.insert(schema.universities).values(
      UNIVERSITIES.map((u) => ({
        id: u.id,
        name: u.name,
        city: u.city,
        emailDomains: u.emailDomains,
      })),
    );

    await tx.insert(schema.categories).values(
      CATEGORIES.filter((c) => c.id !== 'all').map((c, i) => ({
        id: c.id,
        label: c.label,
        sortOrder: i,
      })),
    );

    // People. Orders in the sample history belong to one demo student.
    const people = [...mock.users.values()];
    await tx.insert(schema.users).values([
      ...people.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email.trim().toLowerCase(),
        role: u.role,
        merchantId: u.merchantId,
        branchId: u.branchId,
      })),
      {
        id: 'user_sample',
        name: 'Sample student',
        email: 'student@lums.edu.pk',
        role: 'student' as const,
      },
    ]);
    await tx.insert(schema.studentProfiles).values([
      ...people
        .filter((u) => u.role === 'student')
        .map((u) => ({
          userId: u.id,
          universityId: u.universityId || null,
          status: u.status,
          method: u.method,
          methodLabel: u.methodLabel,
          rejectionReason: u.rejectionReason,
          submittedAt: u.submittedAt ? new Date(u.submittedAt) : null,
        })),
      {
        userId: 'user_sample',
        universityId: 'lums',
        status: 'verified' as const,
        method: 'email' as const,
        verifiedAt: new Date(),
      },
    ]);

    // Shops, branches and deals.
    const merchants = [...mock.merchants.values()];
    await tx.insert(schema.merchants).values(
      merchants.map((m) => ({
        id: m.id,
        slug: m.slug,
        name: m.name,
        initials: m.initials,
        color: m.color,
        categoryId: m.categoryId,
        description: m.description,
        status: m.status,
        ownerUserId:
          people.find((u) => u.role === 'merchant_owner' && u.merchantId === m.id)?.id ?? null,
        ownerName: m.ownerName,
        ownerEmail: m.ownerEmail,
        phone: m.phone,
        branchesNote: m.branchesNote,
        rejectionReason: m.rejectionReason,
        createdAt: new Date(m.createdAt),
      })),
    );

    const branchRows = merchants.flatMap((m) =>
      m.branches.map((b, i) => ({
        id: b.id,
        merchantId: m.id,
        name: b.name,
        city: b.city,
        address: b.address,
        opensAt: b.opensAt,
        closesAt: b.closesAt,
        sortOrder: i,
      })),
    );
    if (branchRows.length) await tx.insert(schema.branches).values(branchRows);

    await tx.insert(schema.deals).values(
      mock.deals.map((d) => ({
        id: d.id,
        slug: d.slug,
        merchantId: d.merchantId,
        categoryId: d.categoryId,
        status: d.status,
        mode: d.mode,
        title: d.title,
        description: d.description,
        deliveryFee: d.deliveryFee,
        maxQuantity: d.maxQuantity,
        claimsPerDay: d.claimsPerDay,
        display: {
          heading: d.heading,
          summaryLine: d.summaryLine,
          stamp: d.stamp,
          stampLong: d.stampLong,
          location: d.location,
          priceUnit: d.priceUnit,
          artSeed: d.artSeed,
          image: d.image,
          facts: d.facts,
          branchesHeading: d.branchesHeading,
          terms: d.terms,
          optionsLegend: d.optionsLegend,
          deliveryEstimate: d.deliveryEstimate,
          endsLabel: d.endsLabel,
          relatedHeading: d.relatedHeading,
        },
      })),
    );
    const dealBranchRows = mock.deals.flatMap((d) =>
      d.branches.map((b) => ({ dealId: d.id, branchId: b.id })),
    );
    if (dealBranchRows.length) await tx.insert(schema.dealBranches).values(dealBranchRows);
    await tx.insert(schema.dealOptions).values(
      mock.deals.flatMap((d) =>
        d.options.map((o, i) => ({
          id: o.id,
          dealId: d.id,
          label: o.label,
          subLabel: o.subLabel,
          regularPrice: o.regularPrice,
          studentPrice: o.studentPrice,
          sortOrder: i,
        })),
      ),
    );

    // Order history and the commission it earned.
    const orders = [...mock.orders.values()];
    if (orders.length) {
      await tx.insert(schema.orders).values(
        orders.map((o) => ({
          id: o.id,
          number: o.number,
          studentId: o.studentId,
          studentName: o.studentName,
          studentUniversity: o.studentUniversity,
          merchantId: o.merchantId,
          source: o.source,
          claimId: o.claimId,
          subtotal: o.subtotal,
          discount: o.discount,
          deliveryFee: o.deliveryFee,
          total: o.total,
          paymentMethod: o.paymentMethod,
          status: o.status,
          deliveryAddress: o.deliveryAddress,
          branchName: o.branchName,
          checkoutId: o.checkoutId,
          createdAt: new Date(o.createdAt),
          completedAt: date(o.completedAt),
        })),
      );
      await tx.insert(schema.orderItems).values(
        orders.flatMap((o) =>
          o.items.map((item) => ({
            orderId: o.id,
            dealId: item.dealId,
            title: item.title,
            regularPrice: item.regularPrice,
            studentPrice: item.studentPrice,
            quantity: item.quantity,
          })),
        ),
      );
    }
    if (mock.ledger.length) {
      await tx.insert(schema.ledgerEntries).values(
        mock.ledger.map((e) => ({
          id: e.id,
          merchantId: e.merchantId,
          orderId: e.orderId,
          orderNumber: e.orderNumber,
          type: e.type,
          amount: e.amount,
          saleValue: e.saleValue,
          rateSnapshot: e.rateSnapshot === null ? null : String(e.rateSnapshot),
          createdAt: new Date(e.createdAt),
        })),
      );
    }
  });

  const counts = await db.execute<{ table: string; rows: number }>(sql`
    select 'users' as table, count(*)::int as rows from users
    union all select 'universities', count(*)::int from universities
    union all select 'merchants', count(*)::int from merchants
    union all select 'branches', count(*)::int from branches
    union all select 'deals', count(*)::int from deals
    union all select 'deal_options', count(*)::int from deal_options
    union all select 'orders', count(*)::int from orders
    union all select 'ledger_entries', count(*)::int from ledger_entries`);
  console.table([...counts]);
  await client.end();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
