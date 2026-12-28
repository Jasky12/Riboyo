import { AsyncLocalStorage } from 'node:async_hooks';
import { IdentityRepository, type IdentityRows } from '../repositories/identity.repository.ts';
import { randomUUID } from 'node:crypto';
import { testSeedData } from '../fixtures/seed.js';
import type { AuthSession, RecoveryChallenge, RoleAssignment, StoredUser } from '../domain/auth-models.ts';
import type { AdminAuditEvent, Branch, Company, CreateProbeInput, DemoState, Menu, MenuCategory, MenuProduct, Probe, ProductModifierGroup, SeedData, StaffInvitation, DiningSector, DiningTable, DiningVisit, DiningOrder } from '../domain/models.ts';

function clone<T>(value: T): T {
  return structuredClone(value);
}

export class MemoryStore extends IdentityRepository {
  private readonly baseAccounts=new Map<string,import('../application/accounts.ts').Ledger>();
  private readonly accountTransactions = new AsyncLocalStorage<Map<string,import('../application/accounts.ts').Ledger>>();
  get accounts() { return this.accountTransactions.getStore() ?? this.baseAccounts; }
  private readonly base: Omit<SeedData,keyof IdentityRows>;
  readonly transaction = new AsyncLocalStorage<Omit<SeedData,keyof IdentityRows>>();
  private get data() { return this.transaction.getStore() ?? this.base; }
  get runtime() { return this.base; }
  hasOperationalContext() { return this.transaction.getStore() !== undefined; }
  runOperationalTransaction<T>(data: any, accounts: Map<string,import('../application/accounts.ts').Ledger>, work: () => T | Promise<T>) {
    return this.transaction.run(data, () => this.accountTransactions.run(accounts, work));
  }
  private nextProbeNumber = 1;

  constructor(initialData: SeedData = testSeedData as SeedData, current?: () => IdentityRows) {
    const data = clone(initialData);
    super(current ?? (() => data), Boolean(current));
    const { probes, menus, categories, products, sectors, tables, visits, orders } = data;
    this.base = { probes, menus, categories, products, sectors, tables, visits, orders };
    this.data.orders ??= [];
  }
  listOrders(companyId:string,branchId:string):DiningOrder[]{return clone((this.data.orders??[]).filter(o=>o.companyId===companyId&&o.branchId===branchId));}
  getOrder(id:string):DiningOrder|undefined{const o=this.data.orders?.find(x=>x.id===id);return o?clone(o):undefined;}
  createOrder(input:Omit<DiningOrder,'id'|'createdAt'|'updatedAt'>):DiningOrder{const now=new Date().toISOString();const o={...input,id:this.newId('order'),createdAt:now,updatedAt:now};this.data.orders!.push(o);return clone(o);}
  updateOrder(id:string,patch:Partial<Pick<DiningOrder,'status'|'waiterId'|'lines'>>):DiningOrder{const o=this.data.orders?.find(x=>x.id===id);if(!o)throw new Error('Order not found');Object.assign(o,patch,{updatedAt:new Date().toISOString()});return clone(o);}

  getState(): DemoState {
    const company = this.identity.companies[0];
    if (!company) {
      throw new Error('Seed data must contain a company');
    }
    return {
      company: clone(company),
      branches: clone(this.identity.branches),
      probes: clone(this.data.probes),
    };
  }

  createProbe(input: CreateProbeInput): Probe {
    const probe: Probe = {
      id: `probe_${String(this.nextProbeNumber++).padStart(3, '0')}`,
      companyId: input.companyId,
      branchId: input.branchId,
      label: input.label,
      createdAt: new Date().toISOString(),
    };
    this.data.probes.push(probe);
    return clone(probe);
  }

  listMenusForBranch(companyId: string, branchId: string): Menu[] { return clone(this.data.menus.filter((item) => item.companyId === companyId && item.branchId === branchId)); }
  getMenu(menuId: string): Menu | undefined { const item = this.data.menus.find((menu) => menu.id === menuId); return item ? clone(item) : undefined; }
  createMenu(input: Omit<Menu, 'id' | 'createdAt' | 'updatedAt'>): Menu {
    const now = new Date().toISOString();
    const item: Menu = { id: this.newId('menu'), createdAt: now, updatedAt: now, ...input };
    this.data.menus.push(item);
    return clone(item);
  }
  updateMenu(menuId: string, patch: Partial<Pick<Menu, 'name' | 'description' | 'published'>>): Menu {
    const item = this.data.menus.find((menu) => menu.id === menuId);
    if (!item) throw new Error('Menu not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteMenu(menuId: string): void { const index = this.data.menus.findIndex((menu) => menu.id === menuId); if (index >= 0) this.data.menus.splice(index, 1); }

  listCategoriesForBranch(companyId: string, branchId: string): MenuCategory[] { return clone(this.data.categories.filter((item) => item.companyId === companyId && item.branchId === branchId).sort((a, b) => a.sortOrder - b.sortOrder)); }
  getCategory(categoryId: string): MenuCategory | undefined { const item = this.data.categories.find((category) => category.id === categoryId); return item ? clone(item) : undefined; }
  createCategory(input: Omit<MenuCategory, 'id' | 'createdAt' | 'updatedAt'>): MenuCategory {
    const now = new Date().toISOString();
    const item: MenuCategory = { id: this.newId('category'), createdAt: now, updatedAt: now, ...input };
    this.data.categories.push(item);
    return clone(item);
  }
  updateCategory(categoryId: string, patch: Partial<Pick<MenuCategory, 'name' | 'icon' | 'sortOrder' | 'visible'>>): MenuCategory {
    const item = this.data.categories.find((category) => category.id === categoryId);
    if (!item) throw new Error('Category not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteCategory(categoryId: string): void { const index = this.data.categories.findIndex((category) => category.id === categoryId); if (index >= 0) this.data.categories.splice(index, 1); }

  listProductsForBranch(companyId: string, branchId: string): MenuProduct[] { return clone(this.data.products.filter((item) => item.companyId === companyId && item.branchId === branchId)); }
  getProduct(productId: string): MenuProduct | undefined { const item = this.data.products.find((product) => product.id === productId); return item ? clone(item) : undefined; }
  createProduct(input: Omit<MenuProduct, 'id' | 'createdAt' | 'updatedAt'>): MenuProduct {
    const now = new Date().toISOString();
    const item: MenuProduct = { id: this.newId('product'), createdAt: now, updatedAt: now, ...input };
    this.data.products.push(item);
    return clone(item);
  }
  updateProduct(productId: string, patch: Partial<Omit<MenuProduct, 'id' | 'companyId' | 'branchId' | 'createdAt' | 'updatedAt'>>): MenuProduct {
    const item = this.data.products.find((product) => product.id === productId);
    if (!item) throw new Error('Product not found');
    Object.assign(item, patch, { updatedAt: new Date().toISOString() });
    return clone(item);
  }
  deleteProduct(productId: string): void { const index = this.data.products.findIndex((product) => product.id === productId); if (index >= 0) this.data.products.splice(index, 1); }

  listSectors(companyId: string, branchId: string): DiningSector[] { return clone(this.data.sectors.filter(x => x.companyId === companyId && x.branchId === branchId)); }
  getSector(id: string): DiningSector | undefined { const x=this.data.sectors.find(v=>v.id===id); return x?clone(x):undefined; }
  createSector(input: Omit<DiningSector,'id'|'createdAt'>): DiningSector { const x={...input,id:this.newId('sector'),createdAt:new Date().toISOString()}; this.data.sectors.push(x); return clone(x); }
  renameSector(id:string,name:string){const s=this.data.sectors.find(s=>s.id===id)!;s.name=name;return clone(s)}
  deleteSector(id:string):void{this.data.sectors=this.data.sectors.filter(x=>x.id!==id);}
  listTables(companyId:string, branchId:string):DiningTable[]{return clone(this.data.tables.filter(x=>x.companyId===companyId&&x.branchId===branchId));}
  getTable(id:string):DiningTable|undefined{const x=this.data.tables.find(v=>v.id===id);return x?clone(x):undefined;}
  findTableByQr(qrToken:string):DiningTable|undefined{const x=this.data.tables.find(v=>v.qrToken===qrToken);return x?clone(x):undefined;}
  createTable(input:Omit<DiningTable,'id'>):DiningTable{const x={...input,id:this.newId('table')};this.data.tables.push(x);return clone(x);}
  updateTable(id:string,patch:Partial<Pick<DiningTable,'name'|'sectorId'|'capacity'|'status'|'assignedUserId'|'qrToken'|'qrRevokedAt'|'activeVisitId'>>):DiningTable{const x=this.data.tables.find(v=>v.id===id);if(!x)throw new Error('Table not found');Object.assign(x,patch);return clone(x);}
  deleteTable(id:string):void{this.data.tables=this.data.tables.filter(x=>x.id!==id);}
  listVisits(companyId:string,branchId:string):DiningVisit[]{return clone(this.data.visits.filter(x=>x.companyId===companyId&&x.branchId===branchId));}
  createVisit(input:Omit<DiningVisit,'id'>):DiningVisit{const x={...input,id:this.newId('visit')};this.data.visits.push(x);return clone(x);}
  updateVisit(id:string,patch:Partial<Pick<DiningVisit,'endedAt'|'expiresAt'>>):DiningVisit{const x=this.data.visits.find(v=>v.id===id);if(!x)throw new Error('Visit not found');Object.assign(x,patch);return clone(x);}

  getModifierGroups(productId: string): ProductModifierGroup[] { return clone(this.data.products.find((product) => product.id === productId)?.modifiers ?? []); }

  private newId(prefix: string): string {
    if (this.persistent) return randomUUID();
    return `${prefix}_${randomUUID().replaceAll('-', '').slice(0, 16)}`;
  }
}
