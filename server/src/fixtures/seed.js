export const seedData = {
  branches: [
    {
      id: 'branch_001',
      companyId: 'company_001',
      name: 'Sucursal Centro',
      slug: 'centro',
      city: 'Santiago',
    },
    {
      id: 'branch_002',
      companyId: 'company_001',
      name: 'Sucursal Providencia',
      slug: 'providencia',
      city: 'Santiago',
    },
    {
      id: 'branch_003',
      companyId: 'company_002',
      name: 'Sucursal Costera',
      slug: 'costera',
      city: 'Valparaíso',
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
    },
    {
      id: 'company_002',
      name: 'Riboyo Fictional Kitchen',
      slug: 'riboyo-fictional-kitchen',
      status: 'active',
      createdAt: '2026-01-11T12:00:00.000Z',
    },
  ],
  users: [],
  roleAssignments: [],
  sessions: [],
  recoveryChallenges: [],
  auditEvents: [],
};
