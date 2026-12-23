export const seedData = {
  branches: [
    {
      id: 'branch_001',
      companyId: 'company_001',
      name: 'Sucursal Centro',
      slug: 'centro',
      city: 'Santiago',
      address: '', capacity: null, status: 'active', currency: 'CLP', timeZone: 'America/Santiago', paymentMethods: [], stations: [],
    },
    {
      id: 'branch_002',
      companyId: 'company_001',
      name: 'Sucursal Providencia',
      slug: 'providencia',
      city: 'Santiago',
      address: '', capacity: null, status: 'active', currency: 'CLP', timeZone: 'America/Santiago', paymentMethods: [], stations: [],
    },
    {
      id: 'branch_003',
      companyId: 'company_002',
      name: 'Sucursal Costera',
      slug: 'costera',
      city: 'Valparaíso',
      address: '', capacity: null, status: 'active', currency: 'CLP', timeZone: 'America/Santiago', paymentMethods: [], stations: [],
    },
  ],
  probes: [],
  companies: [
    {
      id: 'company_001',
      name: 'Riboyo Demo Food Group',
      slug: 'riboyo-demo-food-group',
      status: 'active',
      createdAt: '2026-01-10T12:00:00.000Z',
      category: null, rut: null, phone: null, contactEmail: null, address: null, city: null,
    },
    {
      id: 'company_002',
      name: 'Riboyo Fictional Kitchen',
      slug: 'riboyo-fictional-kitchen',
      status: 'active',
      createdAt: '2026-01-11T12:00:00.000Z',
      category: null, rut: null, phone: null, contactEmail: null, address: null, city: null,
    },
  ],
  users: [
    { id: 'user_demo_owner', email: 'owner.demo@riboyo.local', displayName: 'Owner Demo', companyId: 'company_001', status: 'active', preferredLocale: 'es', emailVerifiedAt: '2026-01-10T12:00:00.000Z', passwordHash: 'scrypt$16384$8$1$AHOH3xAEze3A8KjAOxy15Q$bkDleCdEejbtclmOpU2ZBQk-aPRux0yw8NbIeNVc-yuluoctsOCHbFKWoNRb0HpMasaDTWLl67VDQyokPECc-w', sessionVersion: 1, createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'user_demo_manager', email: 'gerente.demo@riboyo.local', displayName: 'Gerente Demo', companyId: 'company_001', status: 'active', preferredLocale: 'es', emailVerifiedAt: '2026-01-10T12:00:00.000Z', passwordHash: 'scrypt$16384$8$1$ZlDPw9bmARy7D1gATbfXAw$cZ3YriPbyx9OckaWKQi99J9amxY2Jo9vMEJHtOMGFax3m8Adzhv6bHEmHjPzql_GoSZK3Zk_pwTk_-CpMuse4Q', sessionVersion: 1, createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'user_demo_waiter', email: 'mesero.demo@riboyo.local', displayName: 'Mesero Demo', companyId: 'company_001', status: 'active', preferredLocale: 'es', emailVerifiedAt: '2026-01-10T12:00:00.000Z', passwordHash: 'scrypt$16384$8$1$AHOH3xAEze3A8KjAOxy15Q$bkDleCdEejbtclmOpU2ZBQk-aPRux0yw8NbIeNVc-yuluoctsOCHbFKWoNRb0HpMasaDTWLl67VDQyokPECc-w', sessionVersion: 1, createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'user_demo_admin', email: 'admin.demo@riboyo.local', displayName: 'Super Admin Demo', companyId: null, status: 'active', preferredLocale: 'es', emailVerifiedAt: '2026-01-10T12:00:00.000Z', passwordHash: 'scrypt$16384$8$1$uUmPvQ4a0dEBoeLOSJhwWQ$rBdKzikZpeEqmK0LZxXTpFSNPgcAmwua9kZrAwextTT3kbhLfkdKp4EYNlFAZrUsW0TEqpXY0Dpk50afHOoCkQ', sessionVersion: 1, createdAt: '2026-01-10T12:00:00.000Z' },
  ],
  roleAssignments: [
    { id: 'role_demo_owner', userId: 'user_demo_owner', companyId: 'company_001', branchId: null, role: 'owner', actions: ['read', 'create', 'update', 'delete'], createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'role_demo_manager', userId: 'user_demo_manager', companyId: 'company_001', branchId: 'branch_001', role: 'branch_admin', actions: ['read', 'create', 'update'], createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'role_demo_waiter', userId: 'user_demo_waiter', companyId: 'company_001', branchId: 'branch_001', role: 'waiter', actions: ['read'], createdAt: '2026-01-10T12:00:00.000Z' },
    { id: 'role_demo_admin', userId: 'user_demo_admin', companyId: null, branchId: null, role: 'super_admin', actions: ['read', 'create', 'update', 'delete'], createdAt: '2026-01-10T12:00:00.000Z' },
  ],
  sessions: [],
  recoveryChallenges: [],
  auditEvents: [],
  invitations: [],
  menus: [
    { id: 'menu_001', companyId: 'company_001', branchId: 'branch_001', name: 'Carta principal', description: 'Menú publicado de Sucursal Centro.', published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
  ],
  categories: [
    { id: 'category_001', companyId: 'company_001', branchId: 'branch_001', name: 'Entradas', slug: 'entradas', icon: '🥗', sortOrder: 1, visible: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'category_002', companyId: 'company_001', branchId: 'branch_001', name: 'Platos principales', slug: 'platos-principales', icon: '🍽️', sortOrder: 2, visible: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'category_003', companyId: 'company_001', branchId: 'branch_001', name: 'Pizzas', slug: 'pizzas', icon: '🍕', sortOrder: 3, visible: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'category_004', companyId: 'company_001', branchId: 'branch_001', name: 'Bebidas', slug: 'bebidas', icon: '🥤', sortOrder: 4, visible: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
  ],
  products: [
    { id: 'product_001', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_001', name: 'Bruschetta Clásica', description: 'Pan artesanal de masa madre, tomates asados lentamente, albahaca fresca, ajo confitado y aceite de oliva extra virgen, terminado con hierbas de la casa.', price: 6900, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: ['gluten'], available: true, station: 'kitchen', modifiers: [], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'product_002', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_001', name: 'Empanadas Italianas', description: 'Empanadas horneadas rellenas de queso mozzarella y albahaca.', price: 7500, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: ['gluten', 'dairy'], available: true, station: 'kitchen', modifiers: [], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'product_003', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_002', name: 'Risotto de champiñones', description: 'Risotto cremoso con champiñones salteados, queso parmesano y ciboulette.', price: 12900, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: ['dairy'], available: true, station: 'kitchen', modifiers: [], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'product_004', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_002', name: 'Crema de Tomate', description: 'Crema casera de tomates asados, servida con albahaca fresca, crutones dorados y una delicada mezcla de especias que realza el sabor de cada ingrediente.', price: 6500, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: ['gluten'], available: false, station: 'kitchen', modifiers: [], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'product_005', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_003', name: 'Pizza de la casa', description: 'Masa artesanal, salsa de tomate, mozzarella y albahaca fresca.', price: 11900, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: ['gluten', 'dairy'], available: true, station: 'kitchen', modifiers: [{ id: 'modifier_001', name: 'Toppings extra', min: 0, max: 2, options: [{ id: 'option_001', name: 'Aceitunas', price: 800 }, { id: 'option_002', name: 'Champiñones', price: 1000 }] }], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
    { id: 'product_006', companyId: 'company_001', branchId: 'branch_001', categoryId: 'category_004', name: 'Limonada de la casa', description: 'Limonada fresca con menta y hielo.', price: 3900, currency: 'CLP', imageUrl: '/mesa-riboyo.png', translations: {}, allergens: [], available: true, station: 'bar', modifiers: [], published: true, createdAt: '2026-01-10T12:00:00.000Z', updatedAt: '2026-01-10T12:00:00.000Z' },
  ],
  sectors: [{ id: 'sector_001', companyId: 'company_001', branchId: 'branch_001', name: 'Salón principal', createdAt: '2026-01-10T12:00:00.000Z' }],
  tables: Array.from({ length: 12 }, (_, i) => ({ id: `table_${String(i + 1).padStart(3, '0')}`, companyId: 'company_001', branchId: 'branch_001', sectorId: 'sector_001', name: `Mesa ${String(i + 1).padStart(2, '0')}`, capacity: i % 3 === 0 ? 6 : 4, status: [2,7,9].includes(i) ? 'occupied_unassigned' : 'free', qrToken: `demo-qr-mesa-${String(i + 1).padStart(2, '0')}`, qrRevokedAt: null, activeVisitId: null, assignedUserId: [4,6,8,11].includes(i) ? 'user_demo_manager' : null })),
  visits: [],
};

// Enriquecemos una sola vez los fixtures demo para que el menú público siempre tenga
// fotografías, traducciones y complementos reproducibles entre reinicios.
const demoLocales = ['es', 'en', 'fr', 'ht', 'pt', 'it'];
seedData.products.forEach((product, index) => {
  product.imageUrl = `/qa-carta.png#${index}`;
  product.translations = Object.fromEntries(demoLocales.map((locale) => [locale, {
    name: locale === 'es' ? product.name : `${product.name} (${locale.toUpperCase()})`,
    description: product.description,
  }]));
  if (product.modifiers.length === 0) {
    product.modifiers = [{ id: `modifier_demo_${String(index + 1).padStart(3, '0')}`, name: 'Extras', min: 0, max: 1, options: [{ id: `option_demo_${String(index + 1).padStart(3, '0')}`, name: 'Extra de temporada', price: 1000 }] }];
  }
});

// The automated suite gets a clean tenant fixture. It intentionally has no demo
// credentials, catalogue, tables or visits, so it cannot mutate manual-demo data.
export const testSeedData = {
  branches: seedData.branches.map((branch) => ({ ...branch })),
  probes: [],
  companies: seedData.companies.map((company) => ({ ...company })),
  users: [], roleAssignments: [], sessions: [], recoveryChallenges: [], auditEvents: [], invitations: [],
  menus: [], categories: [], products: [], sectors: [], tables: [], visits: [],
};
