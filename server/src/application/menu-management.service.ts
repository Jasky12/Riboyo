import { randomBytes, randomUUID } from 'node:crypto';
import { AppError } from '../domain/errors.ts';
import type { LocaleCode } from '../domain/auth-models.ts';
import type { Branch, CurrencyCode, Menu, MenuCatalog, MenuCategory, MenuProduct, ProductModifierGroup, ProductModifierOption } from '../domain/models.ts';
import { assertRecord, requiredText } from '../domain/validation.ts';
import { AuthService, type AuthContext } from './auth.service.ts';
import type { OperationalRepository } from '../repositories/operational.repository.ts';

const LOCALES: readonly LocaleCode[] = ['es', 'en', 'fr', 'ht', 'pt', 'it'];
const ALLERGEN_LIMIT = 24;

export interface MenuProductInput {
  categoryId: string;
  name: string;
  description: string;
  price: number;
  imageUrl?: string | null;
  translations?: Partial<Record<LocaleCode, { name: string; description: string }>>;
  allergens?: string[];
  available?: boolean;
  availableDays?: number[];
  station?: 'kitchen' | 'bar';
  modifiers?: ProductModifierGroup[];
  published?: boolean;
}

export class MenuManagementService {
  private readonly auth: AuthService;
  private readonly store: OperationalRepository;
  constructor(auth: AuthService, store: OperationalRepository) { this.auth = auth; this.store = store; }

  catalog(sessionToken: string | undefined, requestedBranchId?: string): MenuCatalog {
    const context = this.menuContext(sessionToken, false);
    const branch = this.resolveBranch(context, requestedBranchId);
    this.auth.requireBranchAction(context, branch.id, 'read');
    return {
      branch,
      menus: this.store.listMenusForBranch(context.user.companyId as string, branch.id),
      categories: this.store.listCategoriesForBranch(context.user.companyId as string, branch.id),
      products: this.store.listProductsForBranch(context.user.companyId as string, branch.id),
    };
  }

  createMenu(sessionToken: string | undefined, input: unknown): Menu {
    const context = this.menuContext(sessionToken);
    assertRecord(input);
    this.assertAllowed(input, new Set(['branchId', 'name', 'description', 'published']));
    const branch = this.resolveBranch(context, this.optionalId(input['branchId']));
    this.auth.requireBranchAction(context, branch.id, 'create');
    const menu = this.store.createMenu({
      companyId: context.user.companyId as string,
      branchId: branch.id,
      name: requiredText(input['name'], 'name', 120),
      description: optionalText(input['description'], 'description', 240),
      published: input['published'] === undefined ? false : booleanField(input['published'], 'published'),
    });
    this.audit(context, menu.companyId, 'menu.created');
    return menu;
  }

  updateMenu(sessionToken: string | undefined, menuId: string, input: unknown): Menu {
    const context = this.menuContext(sessionToken);
    const menu = this.requireMenu(context, menuId);
    this.auth.requireBranchAction(context, menu.branchId, 'update');
    assertRecord(input);
    this.assertAllowed(input, new Set(['name', 'description', 'published']));
    const patch: Partial<Pick<Menu, 'name' | 'description' | 'published'>> = {};
    if ('name' in input) patch.name = requiredText(input['name'], 'name', 120);
    if ('description' in input) patch.description = optionalText(input['description'], 'description', 240);
    if ('published' in input) patch.published = booleanField(input['published'], 'published');
    const updated = this.store.updateMenu(menu.id, patch);
    this.audit(context, menu.companyId, updated.published !== menu.published ? 'menu.published' : 'menu.updated');
    return updated;
  }

  deleteMenu(sessionToken: string | undefined, menuId: string): void {
    const context = this.menuContext(sessionToken);
    const menu = this.requireMenu(context, menuId);
    this.auth.requireBranchAction(context, menu.branchId, 'delete');
    this.store.deleteMenu(menu.id);
    this.audit(context, menu.companyId, 'menu.deleted');
  }

  createCategory(sessionToken: string | undefined, input: unknown): MenuCategory {
    const context = this.menuContext(sessionToken);
    assertRecord(input);
    this.assertAllowed(input, new Set(['branchId', 'name', 'icon', 'sortOrder', 'visible']));
    const branch = this.resolveBranch(context, this.optionalId(input['branchId']));
    this.auth.requireBranchAction(context, branch.id, 'create');
    const name = requiredText(input['name'], 'name', 80);
    const category = this.store.createCategory({
      companyId: context.user.companyId as string,
      branchId: branch.id,
      name,
      slug: uniqueSlug(name, this.store.listCategoriesForBranch(context.user.companyId as string, branch.id).map((item) => item.slug)),
      icon: optionalText(input['icon'], 'icon', 12),
      sortOrder: integerField(input['sortOrder'] ?? this.store.listCategoriesForBranch(context.user.companyId as string, branch.id).length + 1, 'sortOrder', 0, 999),
      visible: input['visible'] === undefined ? true : booleanField(input['visible'], 'visible'),
    });
    this.audit(context, category.companyId, 'category.created');
    return category;
  }

  updateCategory(sessionToken: string | undefined, categoryId: string, input: unknown): MenuCategory {
    const context = this.menuContext(sessionToken);
    const category = this.requireCategory(context, categoryId);
    this.auth.requireBranchAction(context, category.branchId, 'update');
    assertRecord(input);
    this.assertAllowed(input, new Set(['name', 'icon', 'sortOrder', 'visible']));
    const patch: Partial<Pick<MenuCategory, 'name' | 'icon' | 'sortOrder' | 'visible'>> = {};
    if ('name' in input) patch.name = requiredText(input['name'], 'name', 80);
    if ('icon' in input) patch.icon = optionalText(input['icon'], 'icon', 12);
    if ('sortOrder' in input) patch.sortOrder = integerField(input['sortOrder'], 'sortOrder', 0, 999);
    if ('visible' in input) patch.visible = booleanField(input['visible'], 'visible');
    const updated = this.store.updateCategory(category.id, patch);
    this.audit(context, category.companyId, 'category.updated');
    return updated;
  }

  deleteCategory(sessionToken: string | undefined, categoryId: string): void {
    const context = this.menuContext(sessionToken);
    const category = this.requireCategory(context, categoryId);
    this.auth.requireBranchAction(context, category.branchId, 'delete');
    if (this.store.listProductsForBranch(category.companyId, category.branchId).some((product) => product.categoryId === category.id)) {
      throw new AppError('CATEGORY_IN_USE', 409, 'The category still has products assigned');
    }
    this.store.deleteCategory(category.id);
    this.audit(context, category.companyId, 'category.deleted');
  }

  createProduct(sessionToken: string | undefined, input: unknown): MenuProduct {
    const context = this.menuContext(sessionToken);
    assertRecord(input);
    this.assertAllowed(input, new Set(['branchId', 'categoryId', 'name', 'description', 'price', 'imageUrl', 'translations', 'allergens', 'availableDays', 'available', 'station', 'modifiers', 'published']));
    const branch = this.resolveBranch(context, this.optionalId(input['branchId']));
    this.auth.requireBranchAction(context, branch.id, 'create');
    const category = this.requireCategoryForBranch(context, requiredText(input['categoryId'], 'categoryId', 120), branch.id);
    const product = this.store.createProduct({
      companyId: context.user.companyId as string,
      branchId: branch.id,
      categoryId: category.id,
      name: requiredText(input['name'], 'name', 120),
      description: requiredText(input['description'], 'description', 600),
      price: priceField(input['price']),
      currency: branch.currency,
      imageUrl: imageField(input['imageUrl']),
      translations: translationsField(input['translations']),
      allergens: allergensField(input['allergens']),
      availableDays: daysField(input['availableDays']),
      available: input['available'] === undefined ? true : booleanField(input['available'], 'available'),
      station: stationField(input['station']),
      modifiers: modifiersField(input['modifiers']),
      published: input['published'] === undefined ? false : booleanField(input['published'], 'published'),
    });
    this.audit(context, product.companyId, 'product.created');
    return product;
  }

  updateProduct(sessionToken: string | undefined, productId: string, input: unknown): MenuProduct {
    const context = this.menuContext(sessionToken);
    const product = this.requireProduct(context, productId);
    this.auth.requireBranchAction(context, product.branchId, 'update');
    assertRecord(input);
    this.assertAllowed(input, new Set(['categoryId', 'name', 'description', 'price', 'imageUrl', 'translations', 'allergens', 'availableDays', 'available', 'station', 'modifiers', 'published']));
    const patch: Partial<Omit<MenuProduct, 'id' | 'companyId' | 'branchId' | 'createdAt' | 'updatedAt'>> = {};
    if ('categoryId' in input) patch.categoryId = this.requireCategoryForBranch(context, requiredText(input['categoryId'], 'categoryId', 120), product.branchId).id;
    if ('name' in input) patch.name = requiredText(input['name'], 'name', 120);
    if ('description' in input) patch.description = requiredText(input['description'], 'description', 600);
    if ('price' in input) patch.price = priceField(input['price']);
    if ('imageUrl' in input) patch.imageUrl = imageField(input['imageUrl']);
    if ('translations' in input) patch.translations = translationsField(input['translations']);
    if ('allergens' in input) patch.allergens = allergensField(input['allergens']);
    if ('availableDays' in input) patch.availableDays = daysField(input['availableDays']);
    if ('available' in input) patch.available = booleanField(input['available'], 'available');
    if ('station' in input) patch.station = stationField(input['station']);
    if ('modifiers' in input) patch.modifiers = modifiersField(input['modifiers']);
    if ('published' in input) patch.published = booleanField(input['published'], 'published');
    const updated = this.store.updateProduct(product.id, patch);
    const action = 'published' in input && updated.published !== product.published ? 'product.publication_updated' : 'available' in input && updated.available !== product.available ? 'product.availability_updated' : 'product.updated';
    this.audit(context, product.companyId, action);
    return updated;
  }

  deleteProduct(sessionToken: string | undefined, productId: string): void {
    const context = this.menuContext(sessionToken);
    const product = this.requireProduct(context, productId);
    this.auth.requireBranchAction(context, product.branchId, 'delete');
    this.store.deleteProduct(product.id);
    this.audit(context, product.companyId, 'product.deleted');
  }

  publishedCatalog(sessionToken: string | undefined, requestedBranchId?: string, now = new Date()): MenuCatalog {
    const catalog = this.catalog(sessionToken, requestedBranchId);
    return MenuManagementService.visible(catalog, now);
  }

  static visible(catalog: MenuCatalog, now: Date): MenuCatalog {
    const weekday = new Intl.DateTimeFormat('en-US', {
      weekday: 'short', timeZone: catalog.branch.timeZone
    }).format(now);
    const day = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].indexOf(weekday) + 1;
    const visibleCategoryIds = new Set(catalog.categories.filter((category) => category.visible).map((category) => category.id));
    return { ...catalog, menus: catalog.menus.filter((menu) => menu.published), categories: catalog.categories.filter((category) => category.visible), products: catalog.products.filter((product) => product.published && product.available && isProductAvailableOnDay(product, day) && visibleCategoryIds.has(product.categoryId)) };
  }

  private menuContext(sessionToken: string | undefined, manage = true): AuthContext {
    const context = this.auth.requireContext(sessionToken);
    const portalRole = context.roleCodes.includes('owner') || context.roleCodes.includes('branch_admin');
    if (!portalRole || context.roleCodes.includes('super_admin') || !context.user.companyId || !context.permissions.includes('menu:read') || (manage && context.roleCodes.includes('owner') && !context.permissions.includes('menu:manage'))) {
      throw new AppError('AUTH_FORBIDDEN', 403, 'Company menu access is required');
    }
    return context;
  }

  private resolveBranch(context: AuthContext, requestedBranchId?: string): Branch {
    const companyId = context.user.companyId as string;
    const branchId = requestedBranchId || context.session.activeBranchId;
    if (!context.roleCodes.includes('owner') && !context.roles.some(r => r.role === 'branch_admin' && r.branchId === branchId)) {
      throw new AppError('AUTH_FORBIDDEN', 403, 'Menu access denied for this branch');
    }
    const branch = branchId ? this.store.getBranch(branchId) : undefined;
    if (!branch || branch.companyId !== companyId || branch.status === 'inactive') throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested branch was not found');
    return branch;
  }

  private requireMenu(context: AuthContext, menuId: string): Menu {
    const item = this.store.getMenu(menuId);
    if (!item || item.companyId !== context.user.companyId) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested menu was not found');
    this.resolveBranch(context, item.branchId);
    return item;
  }
  private requireCategory(context: AuthContext, categoryId: string): MenuCategory {
    const item = this.store.getCategory(categoryId);
    if (!item || item.companyId !== context.user.companyId) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested category was not found');
    this.resolveBranch(context, item.branchId);
    return item;
  }
  private requireCategoryForBranch(context: AuthContext, categoryId: string, branchId: string): MenuCategory {
    const category = this.requireCategory(context, categoryId);
    if (category.branchId !== branchId) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested category was not found');
    return category;
  }
  private requireProduct(context: AuthContext, productId: string): MenuProduct {
    const item = this.store.getProduct(productId);
    if (!item || item.companyId !== context.user.companyId) throw new AppError('RESOURCE_NOT_FOUND', 404, 'The requested product was not found');
    this.resolveBranch(context, item.branchId);
    return item;
  }
  private assertAllowed(input: Record<string, unknown>, allowed: Set<string>): void { for (const key of Object.keys(input)) if (!allowed.has(key)) throw new AppError('INVALID_FIELD', 400, `${key} cannot be changed`, { field: key }); }
  private optionalId(value: unknown): string | undefined { return value === undefined || value === null || value === '' ? undefined : requiredText(value, 'branchId', 120); }
  private audit(context: AuthContext, companyId: string, action: import('../domain/models.ts').AdminAuditEvent['action']): void { this.store.createAuditEvent({ actorUserId: context.user.id, companyId, action }); }
}

function optionalText(value: unknown, field: string, max: number): string | null { if (value === undefined || value === null || value === '') return null; if (typeof value !== 'string' || value.trim().length > max) throw new AppError('INVALID_FIELD', 400, `${field} is invalid`, { field }); return value.trim() || null; }
function booleanField(value: unknown, field: string): boolean { if (typeof value !== 'boolean') throw new AppError('INVALID_FIELD', 400, `${field} must be boolean`, { field }); return value; }
function integerField(value: unknown, field: string, min: number, max: number): number { if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) throw new AppError('INVALID_FIELD', 400, `${field} must be an integer from ${min} to ${max}`, { field }); return value; }
function priceField(value: unknown): number { return integerField(value, 'price', 0, 100000000); }
function stationField(value: unknown): 'kitchen' | 'bar' { if (value === undefined || value === null || value === '') return 'kitchen'; if (value === 'kitchen' || value === 'bar') return value; throw new AppError('INVALID_FIELD', 400, 'station is not supported', { field: 'station' }); }
function imageField(value: unknown): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || value.length > 2_500_000) throw new AppError('INVALID_FIELD', 400, 'imageUrl is invalid or too large', { field: 'imageUrl' });
  if (value.startsWith('data:')) {
    const match = value.match(/^data:image\/(png|jpeg|webp);base64,([a-z0-9+/=]+)$/i);
    if (!match) throw new AppError('INVALID_FIELD', 400, 'imageUrl must be a PNG, JPEG or WebP image', { field: 'imageUrl' });
    const bytes = Buffer.from(match[2], 'base64');
    const valid = match[1].toLowerCase() === 'png'
      ? bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
      : match[1].toLowerCase() === 'jpeg'
        ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP';
    if (bytes.length > 2_000_000 || !valid) throw new AppError('INVALID_FIELD', 400, 'imageUrl contents do not match its declared format', { field: 'imageUrl' });
    const dimensions = imageDimensions(match[1].toLowerCase(), bytes);
    if (!dimensions || !Number.isInteger(dimensions.width) || !Number.isInteger(dimensions.height) || dimensions.width < 1 || dimensions.height < 1 || dimensions.width > 8192 || dimensions.height > 8192 || dimensions.width * dimensions.height > 16_777_216)
      throw new AppError('INVALID_FIELD', 400, 'imageUrl dimensions are invalid or too large', { field: 'imageUrl' });
  }
  if (value.startsWith('/') && (value.includes('\\') || value.split('/').some(part => part === '..'))) throw new AppError('INVALID_FIELD', 400, 'imageUrl path is invalid', { field: 'imageUrl' });
  if (!value.startsWith('/') && !value.startsWith('data:image/')) throw new AppError('INVALID_FIELD', 400, 'imageUrl must be a local image path', { field: 'imageUrl' });
  return value;
}
function imageDimensions(format: string, bytes: Buffer): { width: number; height: number } | null {
  if (format === 'png') {
    if (bytes.length < 24 || bytes.toString('ascii', 12, 16) !== 'IHDR') return null;
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (format === 'webp') {
    if (bytes.length < 24 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WEBP') return null;
    if (bytes.toString('ascii', 12, 16) === 'VP8X' && bytes.length >= 30) return { width: 1 + bytes[24] + (bytes[25] << 8) + (bytes[26] << 16), height: 1 + bytes[27] + (bytes[28] << 8) + (bytes[29] << 16) };
    if (bytes.toString('ascii', 12, 16) === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
      return { width: 1 + ((bytes[21] | (bytes[22] << 8)) & 0x3fff), height: 1 + (((bytes[22] >> 6) | (bytes[23] << 2) | (bytes[24] << 10)) & 0x3fff) };
    }
    if (bytes.toString('ascii', 12, 16) === 'VP8 ' && bytes.length >= 30 && bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
    return null;
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 3 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    while (offset < bytes.length && bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (marker === 0xd8 || marker === 0xd9) continue;
    if (offset + 1 >= bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if ((marker >= 0xc0 && marker <= 0xc3) || (marker >= 0xc5 && marker <= 0xc7) || (marker >= 0xc9 && marker <= 0xcb) || (marker >= 0xcd && marker <= 0xcf)) {
      if (length < 7) return null;
      return { width: bytes.readUInt16BE(offset + 5), height: bytes.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  return null;
}
function allergensField(value: unknown): string[] { if (value === undefined || value === null) return []; if (!Array.isArray(value) || value.length > ALLERGEN_LIMIT || value.some((item) => typeof item !== 'string' || item.trim().length === 0 || item.trim().length > 40)) throw new AppError('INVALID_FIELD', 400, 'allergens are invalid', { field: 'allergens' }); return [...new Set(value.map((item) => (item as string).trim().toLocaleLowerCase()))]; }
function translationsField(value: unknown): Partial<Record<LocaleCode, { name: string; description: string }>> {
  if (value === undefined || value === null) return {};
  assertRecord(value);
  const output: Partial<Record<LocaleCode, { name: string; description: string }>> = {};
  for (const key of Object.keys(value)) {
    if (!LOCALES.includes(key as LocaleCode)) throw new AppError('INVALID_FIELD', 400, 'Unsupported translation locale', { field: 'translations' });
    assertRecord(value[key]);
    output[key as LocaleCode] = { name: requiredText(value[key]['name'], `translations.${key}.name`, 120), description: requiredText(value[key]['description'], `translations.${key}.description`, 600) };
  }
  return output;
}
function modifiersField(value: unknown): ProductModifierGroup[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 12) throw new AppError('INVALID_FIELD', 400, 'modifiers are invalid', { field: 'modifiers' });
  return value.map((group) => {
    assertRecord(group);
    const min = integerField(group['min'] ?? 0, 'modifiers.min', 0, 20);
    const max = integerField(group['max'] ?? 1, 'modifiers.max', min, 20);
    if (!Array.isArray(group['options']) || group['options'].length < 1 || group['options'].length > 30) throw new AppError('INVALID_FIELD', 400, 'modifier options are invalid', { field: 'modifiers' });
    const options: ProductModifierOption[] = group['options'].map((option) => { assertRecord(option); return { id: typeof option['id'] === 'string' && option['id'] ? option['id'] : `option_${randomUUID().replaceAll('-', '').slice(0, 12)}`, name: requiredText(option['name'], 'modifier option name', 80), price: priceField(option['price'] ?? 0) }; });
    return { id: typeof group['id'] === 'string' && group['id'] ? group['id'] : `modifier_${randomUUID().replaceAll('-', '').slice(0, 12)}`, name: requiredText(group['name'], 'modifier name', 80), min, max, options };
  });
}
function uniqueSlug(name: string, existing: string[]): string { const base = name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || `categoria-${randomBytes(3).toString('hex')}`; return existing.includes(base) ? `${base}-${randomBytes(2).toString('hex')}` : base; }

function daysField(value: unknown): number[] {
  if (value === undefined) return [1,2,3,4,5,6,7];
  if (!Array.isArray(value) || !value.length || value.length > 7 ||
      value.some(day => !Number.isInteger(day) || day < 1 || day > 7) ||
      new Set(value).size !== value.length) {
    throw new AppError('INVALID_FIELD', 400, 'Select one or more weekdays', { field: 'availableDays' });
  }
  return [...value].sort((a,b) => a-b);
}

/** A missing or legacy empty schedule means the product is available every day. */
function isProductAvailableOnDay(product: Pick<MenuProduct, 'availableDays'>, day: number): boolean {
  return product.availableDays === undefined || product.availableDays.length === 0 || product.availableDays.includes(day);
}
