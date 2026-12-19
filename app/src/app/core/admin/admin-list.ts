import type { AdminCompanySummary } from '../http/api-client.service';

export function filterAdminCompanies(
  companies: AdminCompanySummary[],
  query: string,
  status: string,
): AdminCompanySummary[] {
  const term = query.trim().toLocaleLowerCase();
  return companies.filter(company => (!status || company.status === status)
    && [company.slug, company.name, company.id].some(value => value.toLocaleLowerCase().includes(term)));
}

export function paginate<T>(items: T[], page: number, pageSize: number): T[] {
  if (!Number.isInteger(page) || page < 1 || !Number.isInteger(pageSize) || pageSize < 1) return [];
  return items.slice((page - 1) * pageSize, page * pageSize);
}
