import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

function loadEnv() {
  const file = path.resolve(process.cwd(), ".env.local");
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match && process.env[match[1]!] === undefined) process.env[match[1]!] = match[2]!;
  }
}

loadEnv();

const id = () => crypto.randomUUID();
const iso = (offsetDays = 0) => new Date(Date.now() + offsetDays * 86_400_000).toISOString();

async function main() {
  const { getDb, migrate } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/auth/password");
  const { saveObject } = await import("../src/lib/providers/storage");
  const { demoImage } = await import("./lib/png");

  const db = getDb();
  migrate(db);

  if (process.env.NODE_ENV === "production") {
    throw new Error("Refusing to seed demo data in production.");
  }

  const existing = db.prepare("SELECT value FROM app_settings WHERE key = 'seed.version'").get();
  if (existing && process.env.SEED_FORCE !== "true") {
    console.log("Demo data already present. Re-run with SEED_FORCE=true to add it again (deduplicated by email).");
    return;
  }

  const adminEmail = process.env.SEED_ADMIN_EMAIL || "admin@wingerconnect.demo";
  const adminPassword = process.env.SEED_ADMIN_PASSWORD || "DevAdmin!2026";
  const sellerPassword = process.env.SEED_SELLER_PASSWORD || "DevSeller!2026";
  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD || "DevCustomer!2026";

  const categories = [
    ["Gemstones & Minerals", "gemstones", "Cut stones, rough parcels and mineral specimens with documented provenance."],
    ["Paintings & Prints", "paintings", "Original canvases, Tingatinga panels and limited edition prints."],
    ["Handmade Crafts", "crafts", "Carved wood, metalwork and sculptural pieces made by hand."],
    ["Textiles & Batik", "textiles", "Kitenge, batik and woven cloth by Tanzanian workshops."],
    ["Baskets & Weaving", "baskets", "Sisal, milulu and palm weaving from village cooperatives."],
    ["Jewellery", "jewellery", "Beadwork, brass and silver set with local stones."],
  ] as const;

  const insertCategory = db.prepare(
    "INSERT OR IGNORE INTO categories (id, name, slug, description, is_active, sort_order) VALUES (?, ?, ?, ?, 1, ?)",
  );
  categories.forEach(([name, slug, description], index) => {
    insertCategory.run(id(), name, slug, description, index);
  });
  const categoryIds = Object.fromEntries(
    (db.prepare("SELECT id, slug FROM categories").all() as { id: string; slug: string }[]).map((c) => [
      c.slug,
      c.id,
    ]),
  ) as Record<string, string>;

  function upsertUser(input: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    roles: string[];
  }): string {
    const existingUser = db
      .prepare("SELECT id FROM users WHERE lower(email) = lower(?)")
      .get(input.email) as { id: string } | undefined;
    if (existingUser) {
      for (const role of input.roles) {
        db.prepare("INSERT OR IGNORE INTO user_roles (user_id, role, granted_at) VALUES (?, ?, ?)").run(
          existingUser.id,
          role,
          iso(),
        );
      }
      return existingUser.id;
    }
    const userId = id();
    db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, status, phone_verified_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
    ).run(
      userId,
      input.fullName,
      input.email,
      input.phone,
      hashPassword(input.password),
      iso(-30),
      iso(-30),
      iso(),
    );
    for (const role of input.roles) {
      db.prepare("INSERT INTO user_roles (user_id, role, granted_at) VALUES (?, ?, ?)").run(userId, role, iso(-30));
    }
    return userId;
  }

  const adminId = upsertUser({
    fullName: "Platform Administrator (demo)",
    email: adminEmail,
    phone: "+255700000001",
    password: adminPassword,
    roles: ["ADMIN", "SUPPORT", "CUSTOMER"],
  });
  const customerId = upsertUser({
    fullName: "Demo Customer",
    email: "customer@wingerconnect.demo",
    phone: "+255700000002",
    password: customerPassword,
    roles: ["CUSTOMER"],
  });
  db.prepare(
    `INSERT OR IGNORE INTO addresses (id, user_id, label, recipient_name, phone, region, district, street, delivery_notes, is_default, created_at, updated_at)
     VALUES (?, ?, 'Home', 'Demo Customer', '+255700000002', 'Dar es Salaam', 'Kinondoni', 'Mikocheni B, Sam Nujoma Road', 'Call on arrival (demo address)', 1, ?, ?)`,
  ).run(id(), customerId, iso(-10), iso(-10));

  interface SellerSeed {
    key: string;
    shopName: string;
    email: string;
    phone: string;
    region: string;
    district: string;
    description: string;
    craftFocus: string;
    products: {
      title: string;
      category: string;
      sku: string;
      priceTzs: number;
      quantity: number;
      description: string;
      colors: [string, string, string];
    }[];
  }

  const sellers: SellerSeed[] = [
    {
      key: "amina",
      shopName: "Demo Winger: Mama Amina Stone Studio",
      email: "amina@wingerconnect.demo",
      phone: "+255700000010",
      region: "Arusha",
      district: "Arusha City",
      craftFocus: "Gemstones",
      description:
        "Demo seller record used for development. Represents a small family gemstone cutting workshop in Arusha. Contains no real verification or business claims.",
      products: [
        {
          title: "Tanzanite faceted stone 2.10 ct (demo listing)",
          category: "gemstones",
          sku: "AMN-TZ-210",
          priceTzs: 1_450_000,
          quantity: 3,
          description:
            "Development seed listing. Violet-blue faceted tanzanite, 2.10 carats, cut in Arusha. Certificate review is pending, so authenticity is not asserted. Do not treat this as a real product.",
          colors: ["#2b1d5c", "#6f4bd8", "#e6d6ff"],
        },
        {
          title: "Tsavorite rough parcel 12 g (demo listing)",
          category: "gemstones",
          sku: "AMN-TS-012",
          priceTzs: 780_000,
          quantity: 6,
          description:
            "Development seed listing. Green tsavorite rough parcel from the Umba valley region stock. Sample data only - not an offer for sale.",
          colors: ["#0d3b2e", "#2f8f63", "#d8f3e4"],
        },
        {
          title: "Pink spinel crystal specimen (demo listing)",
          category: "gemstones",
          sku: "AMN-SP-001",
          priceTzs: 260_000,
          quantity: 0,
          description:
            "Development seed listing shown in the sold-out state. Natural spinel crystal specimen on matrix. Sample data for testing stock behaviour.",
          colors: ["#5c1030", "#c0537f", "#ffd9e8"],
        },
      ],
    },
    {
      key: "kisutu",
      shopName: "Demo Winger: Kisutu Canvas Collective",
      email: "kisutu@wingerconnect.demo",
      phone: "+255700000011",
      region: "Dar es Salaam",
      district: "Ilala",
      craftFocus: "Paintings",
      description:
        "Demo seller record used for development. Represents an artist collective producing canvases and Tingatinga panels in Dar es Salaam. Not a verified business.",
      products: [
        {
          title: "Dawn at Ngorongoro - oil on canvas (demo listing)",
          category: "paintings",
          sku: "KIS-OL-090",
          priceTzs: 620_000,
          quantity: 2,
          description:
            "Development seed listing. 90x60 cm oil on stretched canvas depicting the crater rim at dawn. Demonstration catalogue entry only.",
          colors: ["#3a1f14", "#c4643b", "#f7e2c8"],
        },
        {
          title: "Market Day - Tingatinga panel (demo listing)",
          category: "paintings",
          sku: "KIS-TG-045",
          priceTzs: 320_000,
          quantity: 5,
          description:
            "Development seed listing. 45x45 cm enamel on board in the Tingatinga tradition. Demonstration catalogue entry only.",
          colors: ["#123a4d", "#2e9bb0", "#f4d35e"],
        },
      ],
    },
    {
      key: "neema",
      shopName: "Demo Winger: Neema Weave House",
      email: "neema@wingerconnect.demo",
      phone: "+255700000012",
      region: "Mbeya",
      district: "Mbeya City",
      craftFocus: "Weaving and textiles",
      description:
        "Demo seller record used for development. Represents a weaving cooperative working with sisal and milulu. Not a verified business.",
      products: [
        {
          title: "Hand-carved ebony bowl (demo listing)",
          category: "crafts",
          sku: "NEE-EB-024",
          priceTzs: 185_000,
          quantity: 8,
          description:
            "Development seed listing. 24 cm bowl carved from reclaimed ebony offcuts, finished with food-safe oil. Sample data only.",
          colors: ["#1b1b1b", "#4a3b2f", "#d9c7a7"],
        },
        {
          title: "Makonde ujamaa sculpture (demo listing)",
          category: "crafts",
          sku: "NEE-MK-050",
          priceTzs: 540_000,
          quantity: 1,
          description:
            "Development seed listing. 50 cm carved Makonde ujamaa pole in the family-tree tradition. Sample data only.",
          colors: ["#231207", "#7a4a22", "#e8cfa4"],
        },
        {
          title: "Kitenge table runner (demo listing)",
          category: "textiles",
          sku: "NEE-KT-180",
          priceTzs: 95_000,
          quantity: 12,
          description:
            "Development seed listing. 180 cm double-sided kitenge runner with hand-rolled edges. Sample data only.",
          colors: ["#123f2c", "#3f8f6a", "#f0e2c4"],
        },
        {
          title: "Woven sisal basket set of three (demo listing)",
          category: "baskets",
          sku: "NEE-SS-003",
          priceTzs: 140_000,
          quantity: 10,
          description:
            "Development seed listing. Three nested sisal baskets woven in natural and dyed fibre. Sample data only.",
          colors: ["#4a3a1c", "#b08d4f", "#f6ecd6"],
        },
        {
          title: "Beaded brass collar necklace (demo listing)",
          category: "jewellery",
          sku: "NEE-BR-011",
          priceTzs: 210_000,
          quantity: 4,
          description:
            "Development seed listing. Brass collar with Maasai beadwork in ochre and turquoise. Sample data only.",
          colors: ["#3d2a10", "#c9a227", "#f6e7c1"],
        },
      ],
    },
  ];

  const sellerIds: Record<string, string> = {};
  const sellerUserIds: Record<string, string> = {};

  for (const seller of sellers) {
    const userId = upsertUser({
      fullName: `${seller.shopName} (demo)`,
      email: seller.email,
      phone: seller.phone,
      password: sellerPassword,
      roles: ["CUSTOMER", "WINGER"],
    });
    let wingerId = (
      db.prepare("SELECT id FROM winger_profiles WHERE user_id = ?").get(userId) as { id: string } | undefined
    )?.id;
    if (!wingerId) {
      wingerId = id();
      db.prepare(
        `INSERT INTO winger_profiles (id, user_id, shop_name, slug, description, region, district, public_phone, public_email, craft_focus, status, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'APPROVED', 1, ?, ?)`,
      ).run(
        wingerId,
        userId,
        seller.shopName,
        `demo-${seller.key}`,
        seller.description,
        seller.region,
        seller.district,
        seller.phone,
        seller.email,
        seller.craftFocus,
        iso(-40),
        iso(),
      );
    }
    sellerIds[seller.key] = wingerId;
    sellerUserIds[seller.key] = userId;

    const caseExists = db
      .prepare("SELECT id FROM verification_cases WHERE winger_id = ? AND decision_reason LIKE 'SEEDED DEMO DATA%'")
      .get(wingerId) as { id: string } | undefined;
    if (!caseExists) {
      db.prepare(
        `INSERT INTO verification_cases (id, winger_id, status, submitted_at, reviewed_by, reviewed_at, decision_reason, expires_at, created_at)
         VALUES (?, ?, 'APPROVED', ?, ?, ?, ?, ?, ?)`,
      ).run(
        id(),
        wingerId,
        iso(-40),
        adminId,
        iso(-38),
        "SEEDED DEMO DATA - this record simulates an approved review so the demo catalogue can render. It is not a real verification and the public badge is disabled for demo sellers.",
        iso(300),
        iso(-40),
      );
    }

    for (const product of seller.products) {
      const existingProduct = db
        .prepare("SELECT id FROM products WHERE winger_id = ? AND sku = ?")
        .get(wingerId, product.sku) as { id: string } | undefined;
      let productId = existingProduct?.id;
      if (!productId) {
        productId = id();
        db.prepare(
          `INSERT INTO products (id, winger_id, category_id, sku, slug, title, description, status, price_minor, currency, quantity, reserved_quantity, region, district, is_demo, created_at, updated_at, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, 'TZS', ?, 0, ?, ?, 1, ?, ?, ?)`,
        ).run(
          productId,
          wingerId,
          categoryIds[product.category]!,
          product.sku,
          `${product.sku.toLowerCase()}-demo`,
          product.title,
          product.description,
          product.priceTzs * 100,
          product.quantity,
          seller.region,
          seller.district,
          iso(-30),
          iso(),
          iso(-28),
        );
        db.prepare(
          `INSERT INTO inventory_movements (id, product_id, delta, balance_after, reason, actor_id, note, created_at)
           VALUES (?, ?, ?, ?, 'INITIAL_STOCK', NULL, ?, ?)`,
        ).run(id(), productId, product.quantity, product.quantity, "Seeded demo stock", iso(-30));
      }

      const hasImage = db.prepare("SELECT 1 FROM product_images WHERE product_id = ?").get(productId);
      if (!hasImage) {
        for (const variant of [0, 1]) {
          const buffer = demoImage({
            from: product.colors[0],
            to: product.colors[1],
            accent: product.colors[2],
            seed: product.sku.length + variant * 11,
          });
          const stored = await saveObject({
            scope: "PUBLIC",
            originalName: `${product.sku}-${variant}.png`,
            declaredMime: "image/png",
            data: buffer,
            ownerSegment: userId,
          });
          db.prepare(
            `INSERT INTO product_images (id, product_id, object_key, alt_text, sort_order, is_primary)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(
            id(),
            productId,
            stored.objectKey,
            `${product.title} demonstration image (generated)`,
            variant,
            variant === 0 ? 1 : 0,
          );
        }
      }
    }
  }

  // One certificate left unreviewed and one rejected, so the review workflow is visible
  // without ever claiming a verified authenticity.
  const tanzaniteId = (
    db.prepare("SELECT id FROM products WHERE sku = 'AMN-TZ-210'").get() as { id: string } | undefined
  )?.id;
  if (tanzaniteId && !db.prepare("SELECT 1 FROM authenticity_certificates WHERE product_id = ?").get(tanzaniteId)) {
    const certBuffer = demoImage({
      from: "#1d2430",
      to: "#3b4a5f",
      accent: "#cfe3f5",
      seed: 3,
      width: 700,
      height: 900,
    });
    const stored = await saveObject({
      scope: "PRIVATE",
      originalName: "demo-tanzanite-certificate.png",
      declaredMime: "image/png",
      data: certBuffer,
      ownerSegment: sellerUserIds.amina!,
    });
    db.prepare(
      `INSERT INTO authenticity_certificates (id, product_id, object_key, certificate_no, issuer, issued_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'PENDING_REVIEW', ?)`,
    ).run(
      id(),
      tanzaniteId,
      stored.objectKey,
      "DEMO-CERT-0001",
      "Demo Issuing Office (seed data)",
      iso(-20),
      iso(-20),
    );
  }

  // Two pending applications so the admin queue is not empty in development.
  const pendingApplicants = [
    {
      fullName: "Demo Applicant: Zawadi Metalworks",
      email: "zawadi.pending@wingerconnect.demo",
      phone: "+255700000020",
      shopName: "Demo Winger: Zawadi Metalworks",
      slug: "demo-zawadi-pending",
      region: "Dodoma",
      district: "Dodoma City",
      description:
        "Demo application record used for development. Represents a brass and copper workshop applying for review. Submitted documents are placeholder files.",
    },
    {
      fullName: "Demo Applicant: Kilimanjaro Bead Studio",
      email: "beadstudio.pending@wingerconnect.demo",
      phone: "+255700000021",
      shopName: "Demo Winger: Kilimanjaro Bead Studio",
      slug: "demo-beadstudio-pending",
      region: "Kilimanjaro",
      district: "Moshi Urban",
      description:
        "Demo application record used for development. Represents a beadwork studio applying for review. Submitted documents are placeholder files.",
    },
  ];

  for (const applicant of pendingApplicants) {
    const userId = upsertUser({
      fullName: applicant.fullName,
      email: applicant.email,
      phone: applicant.phone,
      password: sellerPassword,
      roles: ["CUSTOMER", "WINGER"],
    });
    let wingerId = (
      db.prepare("SELECT id FROM winger_profiles WHERE user_id = ?").get(userId) as { id: string } | undefined
    )?.id;
    if (!wingerId) {
      wingerId = id();
      db.prepare(
        `INSERT INTO winger_profiles (id, user_id, shop_name, slug, description, region, district, public_phone, public_email, status, is_demo, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', 1, ?, ?)`,
      ).run(
        wingerId,
        userId,
        applicant.shopName,
        applicant.slug,
        applicant.description,
        applicant.region,
        applicant.district,
        applicant.phone,
        applicant.email,
        iso(-3),
        iso(-3),
      );
    }
    const caseExists = db.prepare("SELECT id FROM verification_cases WHERE winger_id = ?").get(wingerId);
    if (!caseExists) {
      const caseId = id();
      db.prepare(
        `INSERT INTO verification_cases (id, winger_id, status, submitted_at, created_at) VALUES (?, ?, 'PENDING', ?, ?)`,
      ).run(caseId, wingerId, iso(-2), iso(-2));
      const docBuffer = demoImage({
        from: "#2c2c2c",
        to: "#6b6b6b",
        accent: "#e9e2d0",
        seed: 5,
        width: 640,
        height: 400,
      });
      for (const documentType of ["NATIONAL_ID", "SHOP_PHOTO"] as const) {
        const stored = await saveObject({
          scope: "PRIVATE",
          originalName: `${documentType.toLowerCase()}-placeholder.png`,
          declaredMime: "image/png",
          data: docBuffer,
          ownerSegment: userId,
        });
        db.prepare(
          `INSERT INTO verification_documents (id, case_id, document_type, object_key, original_name, mime_type, size_bytes, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'image/png', ?, 'PENDING', ?)`,
        ).run(
          id(),
          caseId,
          documentType,
          stored.objectKey,
          `${documentType.toLowerCase()}-placeholder.png`,
          stored.size,
          iso(-2),
        );
      }
    }
  }

  db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('seed.version', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
  ).run("1", adminId, iso());

  const counts = db
    .prepare(
      `SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM products) AS products,
              (SELECT COUNT(*) FROM verification_cases WHERE status = 'PENDING') AS pending`,
    )
    .get() as { users: number; products: number; pending: number };

  console.log("Seeded clearly-labelled demo data (no real sellers, no real verification).");
  console.log(`  users: ${counts.users} | products: ${counts.products} | pending applications: ${counts.pending}`);
  console.log("");
  console.log("Development sign-in details:");
  console.log(`  Admin    ${adminEmail} / ${adminPassword} (TOTP enrolment is required before privileged actions)`);
  console.log(`  Customer customer@wingerconnect.demo / ${customerPassword}`);
  console.log(`  Winger   amina@wingerconnect.demo / ${sellerPassword}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
