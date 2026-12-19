import { describe, expect, it } from 'vitest';
import { adminCopy } from './admin-copy';
import { filterAdminCompanies, paginate } from './admin-list';

describe('Super Admin copy', () => {
  it('keeps the same complete set of dashboard labels in all six locales', () => {
    const locales = ['es', 'en', 'fr', 'ht', 'pt', 'it'] as const;
    const keys = Object.keys(adminCopy.es).sort();

    for (const locale of locales) {
      const copy = adminCopy[locale];
      expect(Object.keys(copy).sort()).toEqual(keys);
      for (const value of Object.values(copy)) expect(value.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('Super Admin company list', () => {
  const companies = Array.from({ length: 12 }, (_, index) => ({
    id: `company_${index + 1}`,
    name: index % 2 ? `Demo ${index + 1}` : `Kitchen ${index + 1}`,
    slug: `sample-${index + 1}`,
    status: index % 3 ? 'active' as const : 'suspended' as const,
    createdAt: new Date(2026, 0, index + 1).toISOString(),
    ownerCount: 0,
    owners: [],
    branchCount: 1,
    userCount: 0,
  }));

  it('paginates filtered results without duplicates or skipped entries', () => {
    const filtered = filterAdminCompanies(companies, 'sample', 'active');
    const first = paginate(filtered, 1, 5);
    const second = paginate(filtered, 2, 5);
    expect(filtered.length).toBe(8);
    expect(first).toHaveLength(5);
    expect(second).toHaveLength(3);
    expect([...first, ...second].map(company => company.id)).toEqual(filtered.map(company => company.id));
    expect(paginate(filtered, 3, 5)).toEqual([]);
  });

  it('searches IDs and applies status before pagination', () => {
    expect(filterAdminCompanies(companies, 'COMPANY_4', 'suspended').map(company => company.id)).toEqual(['company_4']);
    expect(filterAdminCompanies(companies, 'does-not-exist', 'suspended')).toEqual([]);
  });
});
