import { AccentTitle } from '../accent-title';
import { ownerCopy } from '../owner/owner-copy';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { homeOutline, businessOutline, locationOutline, personOutline, restaurantOutline, qrCodeOutline, bagHandleOutline, barChartOutline, settingsOutline, calendarOutline, folderOutline, storefrontOutline, globeOutline, notificationsOutline, refreshOutline, searchOutline, optionsOutline, pencilOutline, copyOutline, trashOutline, checkmarkCircleOutline, cameraOutline, informationCircleOutline, languageOutline, layersOutline, pizzaOutline, leafOutline, fastFoodOutline, cafeOutline, iceCreamOutline, wineOutline, nutritionOutline, gridOutline } from 'ionicons/icons';
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { OwnerCategory, OwnerMenu, OwnerMenuCatalog, OwnerProduct, OwnerProductTranslation, ApiClientService, LocaleCode } from '../http/api-client.service';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { menuCopy, menuLocales } from './menu-copy';

type MenuTab = 'products' | 'categories' | 'menus';
type Modal = 'product' | 'category' | 'menu' | 'delete' | null;

const locales: LocaleCode[] = ['es', 'en', 'fr', 'ht', 'pt', 'it'];
const emptyTranslations = (): Record<LocaleCode, OwnerProductTranslation> => Object.fromEntries(locales.map((code) => [code, { name: '', description: '' }])) as Record<LocaleCode, OwnerProductTranslation>;

@Component({ selector: 'rb-menu-products', standalone: true, imports: [AccentTitle, IonIcon, CommonModule, FormsModule, RouterLink], templateUrl: './menu-products.component.html', styleUrl: './menu-products.component.scss', changeDetection: ChangeDetectionStrategy.OnPush })
export class MenuProductsComponent {
  private readonly change = inject(ChangeDetectorRef);
  readonly api = inject(ApiClientService);
  readonly auth = inject(AuthService);
  readonly i18n = inject(I18nService);
  private readonly router = inject(Router);
  readonly catalog = signal<OwnerMenuCatalog | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  private noticeTimer: ReturnType<typeof setTimeout> | null = null;
  readonly activeTab = signal<MenuTab>('products');
  readonly selectedCategoryId = signal('');
  readonly selectedBranchId = signal('');
  readonly search = signal('');
  readonly availability = signal<'all' | 'available' | 'soldout'>('all');
  readonly modal = signal<Modal>(null);
  readonly mobileNav = signal(false);
  readonly profileOpen = signal(false);
  readonly expandedDescriptions = signal<Set<string>>(new Set());
  readonly expandedProductDetails = signal<Set<string>>(new Set());
  readonly deleteTarget = signal<{ kind: 'product' | 'category' | 'menu'; id: string; label: string } | null>(null);
  readonly localeCodes = locales;
  readonly localeNames = menuLocales;
  readonly t = computed(() => menuCopy[this.i18n.locale()]);
  readonly nav = computed(() => ownerCopy[this.i18n.locale()]);
  readonly portalRole = computed(() => this.auth.profile()?.roles.some(role => role.role === 'owner') ? this.nav().owner : this.nav().branchAdmin);
  readonly categories = computed(() => this.catalog()?.categories ?? []);
  readonly products = computed(() => this.catalog()?.products ?? []);
  readonly menus = computed(() => this.catalog()?.menus ?? []);
  readonly addPhoto = computed(() => ({
    es: 'Agregar foto', en: 'Add photo', fr: 'Ajouter une photo',
    ht: 'Ajoute foto', pt: 'Adicionar foto', it: 'Aggiungi foto'
  })[this.i18n.locale()]);
  readonly allLabel = computed(() => ({
    es: 'Todas las categorías', en: 'All categories', fr: 'Toutes les catégories',
    ht: 'Tout kategori', pt: 'Todas as categorias', it: 'Tutte le categorie'
  })[this.i18n.locale()]);
  readonly selectedCategory = computed(() => this.selectedCategoryId() === '*' ? null : this.categories().find((category) => category.id === this.selectedCategoryId()) ?? this.categories()[0] ?? null);
  readonly visibleProducts = computed(() => {
    const categoryId = this.selectedCategory()?.id;
    const query = this.search().trim().toLocaleLowerCase();
    return this.products().filter((product) => (!categoryId || product.categoryId === categoryId) && (!query || `${product.name} ${product.description}`.toLocaleLowerCase().includes(query)) && (this.availability() === 'all' || (this.availability() === 'available' ? product.available : !product.available)));
  });

  readonly week = [1,2,3,4,5,6,7];
  readonly days = signal(this.week);
  readonly schedule = computed(() => ({
    es: ['Días disponibles','Todos los días','Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'],
    en: ['Available days','Every day','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'],
    fr: ['Jours disponibles','Tous les jours','Lundi','Mardi','Mercredi','Jeudi','Vendredi','Samedi','Dimanche'],
    ht: ['Jou disponib','Tout','Lendi','Madi','Mèkredi','Jedi','Vandredi','Samdi','Dimanch'],
    pt: ['Dias disponíveis','Todos os dias','Segunda','Terça','Quarta','Quinta','Sexta','Sábado','Domingo'],
    it: ['Giorni disponibili','Tutti i giorni','Lunedì','Martedì','Mercoledì','Giovedì','Venerdì','Sabato','Domenica']
  })[this.i18n.locale()]);
  readonly shortDays = computed(() => ({
    es: ['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'],
    en: ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'],
    fr: ['Lun','Mar','Mer','Jeu','Ven','Sam','Dim'],
    ht: ['Len','Mad','Mèk','Jedi','Van','Sam','Dim'],
    pt: ['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'],
    it: ['Lun','Mar','Mer','Gio','Ven','Sab','Dom']
  })[this.i18n.locale()]);
  daysLabel(product: OwnerProduct): string {
    const selected = product.availableDays?.length ? product.availableDays : this.week;
    if (selected.length === this.week.length) return this.schedule()[1];
    return selected.map(day => this.shortDays()[day - 1]).join(' ');
  }

  toggleDay(day: number): void {
    this.days.update(days => {
      if (days.length === 7) return [day];
      if (!days.includes(day)) return [...days, day].sort();
      return days.length === 1 ? days : days.filter(value => value !== day);
    });
  }

  readonly productForm = { id: '', categoryId: '', name: '', description: '', price: 0, imageUrl: '', translations: emptyTranslations(), allergensText: '', station: 'kitchen' as 'kitchen' | 'bar', available: true, published: true, modifierName: '', modifierOptions: '' };
  readonly photoPreview = signal('');
  private photoPreviewRequest = 0;
  readonly categoryForm = { id: '', name: '', icon: '🥗', sortOrder: 1, visible: true };
  readonly menuForm = { id: '', name: '', description: '', published: false };

  readonly section = signal(0);
  readonly primary = computed(() => this.auth.profile()?.user.preferredLocale ?? this.i18n.locale());
  readonly others = computed(() => locales.filter(code => code !== this.primary()));
  languageCount() {
    return 1 + this.others().filter(code => this.productForm.translations[code].name.trim()).length;
  }
  readonly labels = computed(() => ({
    es: ['Información','Alérgenos y opciones','de 6 idiomas','Nombre del producto','Guardar producto','Productos de la categoría'],
    en: ['Information','Allergens and options','of 6 languages','Product name','Save product','Products in category'],
    fr: ['Informations','Allergènes et options','sur 6 langues','Nom du produit','Enregistrer le produit','Produits de la catégorie'],
    ht: ['Enfòmasyon','Alèjèn ak opsyon','sou 6 lang','Non pwodwi','Anrejistre pwodwi','Pwodwi kategori'],
    pt: ['Informações','Alérgenos e opções','de 6 idiomas','Nome do produto','Salvar produto','Produtos da categoria'],
    it: ['Informazioni','Allergeni e opzioni','di 6 lingue','Nome prodotto','Salva prodotto','Prodotti della categoria']
  })[this.i18n.locale()]);
  constructor() {
    addIcons({ homeOutline, businessOutline, locationOutline, personOutline, restaurantOutline, qrCodeOutline, bagHandleOutline, barChartOutline, settingsOutline, calendarOutline, folderOutline, storefrontOutline, globeOutline, notificationsOutline, refreshOutline, searchOutline, optionsOutline, pencilOutline, copyOutline, trashOutline, checkmarkCircleOutline, cameraOutline, informationCircleOutline, languageOutline, layersOutline, pizzaOutline, leafOutline, fastFoodOutline, cafeOutline, iceCreamOutline, wineOutline, nutritionOutline, gridOutline });
    const profile = this.auth.profile();
    const initial = profile?.activeBranchId ?? profile?.branches.find(b =>
      (b as {status?:string}).status !== 'inactive' &&
      profile.roles.some(r => r.role === 'owner' || (r.role === 'branch_admin' && r.branchId === b.id))
    )?.id;
    if (initial && !profile?.activeBranchId) this.setBranch(initial);
    else this.load(initial ?? undefined);
  }

  load(branchId?: string): void {
    this.loading.set(true);
    this.api.ownerMenu(branchId || this.selectedBranchId() || undefined).subscribe({ next: (data) => { this.catalog.set(data); this.selectedBranchId.set(data.branch.id); if (this.selectedCategoryId() !== '*' && !data.categories.some((category) => category.id === this.selectedCategoryId())) this.selectedCategoryId.set(data.categories[0]?.id ?? ''); this.loading.set(false); this.error.set(''); }, error: () => { this.loading.set(false); this.error.set(this.t().error); } });
  }

  setBranch(branchId: string): void {
    this.loading.set(true);
    this.catalog.set(null);
    this.auth.switchBranch(branchId).subscribe({
      next: () => this.load(branchId),
      error: () => { this.loading.set(false); this.error.set(this.t().error); },
    });
  }
  selectCategory(categoryId: string): void { this.selectedCategoryId.set(categoryId); this.activeTab.set('products'); }
  setLocale(value: string): void { this.i18n.setLocale(value as LocaleCode); }
  image(product: OwnerProduct): string { return product.imageUrl || '/mesa-riboyo.png'; }
  icon(value: string | null) {
    if (value === 'fish') return 'restaurant-outline';
    if (value === 'fastfood') return 'fast-food-outline';
    if (value === 'icecream') return 'ice-cream-outline';
    return value && /^[a-z]+$/.test(value) ? value + '-outline' : 'nutrition-outline';
  }
  categoryCount(categoryId: string): number { return this.products().filter((product) => product.categoryId === categoryId).length; }
  categoryName(categoryId: string): string { return this.categories().find((category) => category.id === categoryId)?.name ?? this.t().categories; }
  formatPrice(value: number): string { return new Intl.NumberFormat(this.i18n.locale() === 'es' ? 'es-CL' : this.i18n.locale(), { maximumFractionDigits: 0 }).format(value); }
  initials(name: string): string { return name.split(/\s+/).slice(0, 2).map((item) => item[0]).join('').toUpperCase(); }
  descriptionNeedsMore(product: OwnerProduct): boolean { return product.description.trim().length > 52; }
  descriptionExpanded(product: OwnerProduct): boolean { return this.expandedDescriptions().has(product.id); }
  toggleDescription(product: OwnerProduct): void {
    this.expandedDescriptions.update((current) => {
      const next = new Set(current);
      if (next.has(product.id)) next.delete(product.id); else next.add(product.id);
      return next;
    });
  }
  productDetailsExpanded(product: OwnerProduct): boolean { return this.expandedProductDetails().has(product.id); }
  toggleProductDetails(product: OwnerProduct): void {
    this.expandedProductDetails.update((current) => {
      const next = new Set(current);
      if (next.has(product.id)) next.delete(product.id); else next.add(product.id);
      return next;
    });
  }
  readonly detailCopy = computed(() => ({
    es: { more: 'Ver más', less: 'Ver menos', hide: 'Ocultar', hours: 'Horarios', allergens: 'Alérgenos', schedule: 'Horario', preparation: 'Preparación' },
    en: { more: 'See more', less: 'See less', hide: 'Hide', hours: 'Hours', allergens: 'Allergens', schedule: 'Schedule', preparation: 'Preparation' },
    fr: { more: 'Voir plus', less: 'Voir moins', hide: 'Masquer', hours: 'Horaires', allergens: 'Allergènes', schedule: 'Horaire', preparation: 'Préparation' },
    ht: { more: 'Wè plis', less: 'Wè mwens', hide: 'Kache', hours: 'Orè', allergens: 'Alèjèn', schedule: 'Orè', preparation: 'Preparasyon' },
    pt: { more: 'Ver mais', less: 'Ver menos', hide: 'Ocultar', hours: 'Horários', allergens: 'Alergênicos', schedule: 'Horário', preparation: 'Preparo' },
    it: { more: 'Vedi altro', less: 'Vedi meno', hide: 'Nascondi', hours: 'Orari', allergens: 'Allergeni', schedule: 'Orario', preparation: 'Preparazione' }
  })[this.i18n.locale()]);
  allergensLabel(product: OwnerProduct): string {
    return product.allergens.length ? product.allergens.map((value) => value.charAt(0).toUpperCase() + value.slice(1)).join(', ') : '—';
  }

  can(action: 'read' | 'create' | 'update' | 'delete'): boolean {
    const profile = this.auth.profile();
    if (profile?.roles.some((role) => role.role === 'owner')) return true;
    const branchId = this.selectedBranchId() || profile?.activeBranchId || this.catalog()?.branch.id || '';
    return Boolean(profile?.branchPermissions?.[branchId]?.includes(action));
  }

  openProduct(product?: OwnerProduct): void {
    this.error.set('');
    this.section.set(0);
    const source = product ?? null;
    this.days.set(source?.availableDays ?? this.week);
    Object.assign(this.productForm, { id: source?.id ?? '', categoryId: source?.categoryId ?? this.selectedCategory()?.id ?? this.categories()[0]?.id ?? '', name: source?.name ?? '', description: source?.description ?? '', price: source?.price ?? 0, imageUrl: source ? this.image(source) : '', translations: emptyTranslations(), allergensText: source?.allergens.join(', ') ?? '', station: source?.station ?? 'kitchen', available: source?.available ?? true, published: source?.published ?? true, modifierName: source?.modifiers[0]?.name ?? '', modifierOptions: source?.modifiers[0]?.options.map((option) => `${option.name}:${option.price}`).join(', ') ?? '' });
    this.setPhotoPreview(this.productForm.imageUrl);
    for (const locale of locales) Object.assign(this.productForm.translations[locale], source?.translations[locale] ?? {});
    this.modal.set('product');
  }

  saveProduct(): void {
    if (!this.productForm.name.trim() || !this.productForm.description.trim() || !this.productForm.categoryId || !Number.isInteger(this.productForm.price) || this.productForm.price < 0) { this.section.set(0); this.error.set(this.t().error); return; }
    const translations: Partial<Record<LocaleCode, OwnerProductTranslation>> = {};
    translations[this.primary()] = { name: this.productForm.name.trim(), description: this.productForm.description.trim() };
    for (const locale of this.others()) { const item = this.productForm.translations[locale]; if (item.name.trim() || item.description.trim()) translations[locale] = { name: item.name.trim() || this.productForm.name, description: item.description.trim() || this.productForm.description }; }
    const modifiers = this.productForm.modifierName.trim() ? [{ id: '', name: this.productForm.modifierName.trim(), min: 0, max: 1, options: this.productForm.modifierOptions.split(',').map((entry) => { const [name, price] = entry.split(':'); return { id: '', name: name.trim(), price: Number(price?.trim() || 0) || 0 }; }).filter((option) => option.name) }] : [];
    const payload = { categoryId: this.productForm.categoryId, name: this.productForm.name, description: this.productForm.description, price: Number(this.productForm.price), imageUrl: this.productForm.imageUrl || null, translations, allergens: this.productForm.allergensText.split(',').map((item) => item.trim()).filter(Boolean), station: this.productForm.station, available: this.productForm.available, availableDays: this.days(), published: this.productForm.published, modifiers };
    this.busy.set(true);
    const request = this.productForm.id ? this.api.updateOwnerProduct(this.productForm.id, payload) : this.api.createOwnerProduct(payload);
    request.subscribe({ next: () => this.finish(this.t().updated), error: () => { this.busy.set(false); this.error.set(this.t().error); } });
  }

  onImageFile(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2_000_000) { this.error.set(this.t().uploadHint); return; }
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') return;
      const image = new Image();
      image.addEventListener('load', () => {
        const maxDimension = 1600;
        const scale = Math.min(1, maxDimension / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
        const outputType = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const optimized = canvas.toDataURL(outputType, outputType === 'image/jpeg' ? 0.82 : undefined);
        if (optimized.length > 2_500_000) { this.error.set(this.t().uploadHint); return; }
        this.productForm.imageUrl = optimized;
        this.photoPreview.set(optimized);
        this.change.markForCheck();
      });
      image.src = reader.result;
    });
    reader.readAsDataURL(file);
  }

  private setPhotoPreview(url: string): void {
    const request = ++this.photoPreviewRequest;
    this.photoPreview.set('');
    const match = url.match(/^\/qa-carta\.png#([0-5])$/);
    if (!match) {
      this.photoPreview.set(url);
      return;
    }
    const index = Number(match[1]);
    const image = new Image();
    image.onload = () => {
      if (request !== this.photoPreviewRequest) return;
      const canvas = document.createElement('canvas');
      const width = 322;
      const height = 145;
      canvas.width = width;
      canvas.height = height;
      const column = index % 3;
      const row = index < 3 ? 0 : 1;
      const sourceX = [530, 871, 1220][column];
      const sourceY = row === 0 ? 254 : 594;
      canvas.getContext('2d')?.drawImage(image, sourceX, sourceY, width, height, 0, 0, width, height);
      this.photoPreview.set(canvas.toDataURL('image/jpeg', 0.9));
      this.change.markForCheck();
    };
    image.src = url.split('#')[0];
  }

  openCategory(category?: OwnerCategory): void { Object.assign(this.categoryForm, { id: category?.id ?? '', name: category?.name ?? '', icon: category?.icon ?? '🥗', sortOrder: category?.sortOrder ?? this.categories().length + 1, visible: category?.visible ?? true }); this.modal.set('category'); }
  saveCategory(): void { this.busy.set(true); const request = this.categoryForm.id ? this.api.updateOwnerCategory(this.categoryForm.id, { name: this.categoryForm.name, icon: this.categoryForm.icon, sortOrder: Number(this.categoryForm.sortOrder), visible: this.categoryForm.visible }) : this.api.createOwnerCategory({ branchId: this.selectedBranchId(), name: this.categoryForm.name, icon: this.categoryForm.icon, sortOrder: Number(this.categoryForm.sortOrder), visible: this.categoryForm.visible }); request.subscribe({ next: () => this.finish(this.t().updated), error: () => { this.busy.set(false); this.error.set(this.t().error); } }); }
  openMenu(menu?: OwnerMenu): void { Object.assign(this.menuForm, { id: menu?.id ?? '', name: menu?.name ?? '', description: menu?.description ?? '', published: menu?.published ?? false }); this.modal.set('menu'); }
  saveMenu(): void { this.busy.set(true); const request = this.menuForm.id ? this.api.updateOwnerMenu(this.menuForm.id, { name: this.menuForm.name, description: this.menuForm.description, published: this.menuForm.published }) : this.api.createOwnerMenu({ branchId: this.selectedBranchId(), name: this.menuForm.name, description: this.menuForm.description, published: this.menuForm.published }); request.subscribe({ next: () => this.finish(this.t().updated), error: () => { this.busy.set(false); this.error.set(this.t().error); } }); }
  toggleAvailable(product: OwnerProduct): void { this.api.updateOwnerProduct(product.id, { available: !product.available }).subscribe({ next: () => this.load(), error: () => this.error.set(this.t().error) }); }
  togglePublished(product: OwnerProduct): void { this.api.updateOwnerProduct(product.id, { published: !product.published }).subscribe({ next: () => this.load(), error: () => this.error.set(this.t().error) }); }
  duplicateProduct(product: OwnerProduct): void { this.busy.set(true); this.api.createOwnerProduct({ categoryId: product.categoryId, name: `${product.name} (copia)`, description: product.description, price: product.price, imageUrl: product.imageUrl, translations: product.translations, allergens: product.allergens, station: product.station, available: false, availableDays: product.availableDays, published: false, modifiers: product.modifiers }).subscribe({ next: () => this.finish(this.t().created), error: () => { this.busy.set(false); this.error.set(this.t().error); } }); }
  askDelete(kind: 'product' | 'category' | 'menu', item: OwnerProduct | OwnerCategory | OwnerMenu): void { this.deleteTarget.set({ kind, id: item.id, label: item.name }); this.modal.set('delete'); }
  confirmDelete(): void { const target = this.deleteTarget(); if (!target) return; this.busy.set(true); const request = target.kind === 'product' ? this.api.deleteOwnerProduct(target.id) : target.kind === 'category' ? this.api.deleteOwnerCategory(target.id) : this.api.deleteOwnerMenu(target.id); request.subscribe({ next: () => { this.deleteTarget.set(null); this.finish(this.t().updated); }, error: () => { this.busy.set(false); this.error.set(this.t().error); } }); }
  dismiss(): void { this.modal.set(null); this.deleteTarget.set(null); }
  logout(): void { this.auth.logout().subscribe(() => void this.router.navigateByUrl('/', { replaceUrl: true })); }
  private finish(message: string): void {
    this.busy.set(false);
    this.modal.set(null);
    if (this.noticeTimer) clearTimeout(this.noticeTimer);
    this.notice.set(message);
    this.noticeTimer = setTimeout(() => {
      this.notice.set('');
      this.noticeTimer = null;
    }, 5000);
    this.load();
  }
}
