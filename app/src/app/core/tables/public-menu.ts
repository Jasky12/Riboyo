import { Billing } from '../billing';
import { AccentTitle } from '../accent-title';
import { Component, computed, inject, signal, viewChild, ElementRef, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { ActivatedRoute } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { switchMap, timer, catchError, of } from 'rxjs';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import {
  pencilOutline, trashOutline, paperPlaneOutline, hourglassOutline, globeOutline,
  searchOutline,
  bagHandleOutline,
  leafOutline,
  gridOutline,
  cafeOutline,
  restaurantOutline,
  iceCreamOutline,
  locationOutline,
} from 'ionicons/icons';
import { I18nService } from '../i18n/i18n.service';
import type { LocaleCode } from '../http/api-client.service';
import { copy } from './copy';
import {
  languages,
  rates,
  texts,
  convert,
  matches,
  type Menu,
  type Product,
} from './public-menu-data';
@Component({
  selector: 'rb-public-menu',
  standalone: true,
  imports: [Billing, AccentTitle, IonIcon, NgTemplateOutlet, FormsModule],
  templateUrl: './public-menu.html',
  styleUrl: './public-menu.scss',
})
export class PublicMenu {
  private readonly http=inject(HttpClient);
  shared=false;qr='';
  dialog = viewChild<ElementRef<HTMLDialogElement>>('detail');
  i = inject(I18nService);
  langs = Object.entries(languages);
  currencies = Object.keys(rates);
  l = computed(() => copy(this.i.locale()));
  t = computed(() => texts.map((x) => x[Object.keys(languages).indexOf(this.i.locale())]));
  menu = signal<Menu | null>(null);
  failed = signal(false);
  filter = signal('');
  query = signal('');
  currency = signal('');
  original = computed(() => this.menu()?.products[0]?.currency ?? 'CLP');
  current = computed(() => this.currency() || this.original());
  selected = signal<Product | null>(null);
  qty = signal(1);
  choices = signal<string[]>([]);
  order = signal<Array<{ productId: string; quantity: number; optionIds: string[] }>>([]);
  editing = -1;
  historyOpen = signal(false);
  words = computed(()=> ({
    es:'Tu pedido|Editar|Eliminar|Indicaciones (opcional)|Ej. sin cebolla, punto de cocción, alergias…|Enviar pedido|Seguir explorando|¿Enviar pedido?|El garzón deberá aprobarlo antes de enviarlo a cocina.|Volver|Confirmar pedido|Mis pedidos|Pedido|Pendiente de aprobación|Total confirmado|Pendiente|Volver al menú|Tu pedido está vacío|Guardar cambios|Total',
    en:'Your order|Edit|Remove|Notes (optional)|E.g. no onion, allergies…|Send order|Keep browsing|Send order?|Your server must approve it before it goes to the kitchen.|Back|Confirm order|My orders|Order|Pending approval|Confirmed total|Pending|Back to menu|Your order is empty|Save changes|Total',
    fr:'Votre commande|Modifier|Supprimer|Notes (facultatif)|Ex. sans oignon, allergies…|Envoyer|Continuer|Envoyer la commande ?|Le serveur doit approuver avant envoi en cuisine.|Retour|Confirmer|Mes commandes|Commande|En attente de validation|Total confirmé|En attente|Retour au menu|Commande vide|Enregistrer|Total',
    ht:'Kòmann ou|Modifye|Retire|Nòt (opsyonèl)|Eg. san zonyon, alèji…|Voye kòmann|Kontinye|Voye kòmann nan?|Sèvè a dwe apwouve l anvan li ale nan kwizin.|Retounen|Konfime|Kòmann mwen yo|Kòmann|Ap tann apwobasyon|Total konfime|Annatant|Retounen nan meni|Kòmann vid|Anrejistre|Total',
    pt:'Seu pedido|Editar|Excluir|Notas (opcional)|Ex. sem cebola, alergias…|Enviar pedido|Continuar|Enviar pedido?|O garçom deve aprovar antes de enviar à cozinha.|Voltar|Confirmar pedido|Meus pedidos|Pedido|Aguardando aprovação|Total confirmado|Pendente|Voltar ao menu|Pedido vazio|Salvar|Total',
    it:'Il tuo ordine|Modifica|Elimina|Note (facoltative)|Es. senza cipolla, allergie…|Invia ordine|Continua|Inviare ordine?|Il cameriere deve approvare prima di inviare in cucina.|Indietro|Conferma ordine|I miei ordini|Ordine|In attesa di approvazione|Totale confermato|In attesa|Torna al menu|Ordine vuoto|Salva|Totale'
  })[this.i.locale()].split('|'));
  instructions = signal('');
submitted = signal<Array<{ lines: ReturnType<PublicMenu['summary']>; note:string; id: string; status: string; total: number; createdAt: string }>>([]);
  cartCount = computed(() => this.order().reduce((total, line) => total + line.quantity, 0));
  summary = computed(() => this.order().flatMap(line => {
    const product = this.menu()?.products.find(p => p.id === line.productId);
    if (!product) return [];
    const extras = product.modifiers.flatMap(g => g.options).filter(o => line.optionIds.includes(o.id));
    const subtotal = line.quantity * extras.reduce((sum, o) => sum + o.price, product.price);
    return [{product, extras, subtotal, quantity: line.quantity}];
  }));
  total = computed(() => this.summary().reduce((sum, line) => sum + line.subtotal, 0));
  confirmedTotal = computed(() => this.submitted().filter(x => ['CONFIRMED','PREPARING','READY','DELIVERED'].includes(x.status)).reduce((s, x) => s + x.total, 0));
  pendingTotal = computed(()=>this.submitted().filter(x=>x.status==='PENDING_CONFIRMATION').reduce((sum,o)=>sum+o.total,0));
  groups = computed(() => {
    const m = this.menu();
    return (
      m?.categories
        .filter((c) => !this.filter() || c.id === this.filter())
        .map((c) => ({
          ...c,
          items: m.products.filter(
            (p) => p.categoryId === c.id && matches(p, this.i.locale(), this.query()),
          ),
        }))
        .filter((c) => c.items.length) ?? []
    );
  });
  diner=signal('');
  restore(id:string){
    this.diner.set(id);
    if(!id){this.order.set([]);this.instructions.set('');this.submitted.set([]);this.historyOpen.set(false);return}
    try{
      const saved=JSON.parse(sessionStorage.getItem('riboyo.cart.'+id)||'null');
      if(saved&&Array.isArray(saved.lines)){
        this.order.set(saved.lines.filter((line:{productId:string})=>this.menu()?.products.some(p=>p.id===line.productId)));
        this.instructions.set(saved.note||'');
      }
    }catch{}
    this.refreshOrders();
  }
  constructor() {
    effect(()=>{
      const id=this.diner();if(!id)return;
      const cart={lines:this.order(),note:this.instructions()};
      try{sessionStorage.setItem('riboyo.cart.'+id,JSON.stringify(cart))}catch{}
    });
    timer(0,5000).pipe(takeUntilDestroyed()).subscribe(()=>this.refreshOrders());
    effect(() => {
      if (!this.selected()) this.dialog()?.nativeElement.close();
    });
    addIcons({
      pencilOutline, trashOutline, paperPlaneOutline, hourglassOutline, globeOutline,
      searchOutline,
      bagHandleOutline,
      leafOutline,
      gridOutline,
      cafeOutline,
      restaurantOutline,
      iceCreamOutline,
      locationOutline,
    });
    const http = this.http;
    inject(ActivatedRoute)
      .params.pipe(
        switchMap(({ qr }) => {
          this.diner.set('');this.qr=qr;
          this.order.set([]); this.instructions.set(""); this.submitted.set([]); this.historyOpen.set(false);
          this.menu.set(null);
          this.filter.set('');
          this.query.set('');
          this.currency.set('');
          this.selected.set(null);
          return timer(0, 60000).pipe(
            switchMap(() =>
              http
                .get<Menu>('/api/public/tables/' + encodeURIComponent(qr) + '/menu')
                .pipe(catchError(() => of(null))),
            ),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((m) => {
        this.failed.set(!m);
        this.menu.set(m);
        if (m) {this.order.update(lines => lines.filter(line => m.products.some(p => p.id === line.productId)));this.refreshOrders();}
        if (!m?.categories.some((c) => c.id === this.filter())) this.filter.set('');
        const p = this.selected();
        if (p && JSON.stringify(p) !== JSON.stringify(m?.products.find((x) => x.id === p.id)))
          this.selected.set(null);
      });
  }
  lang(s: string) {
    this.i.setLocale(s as LocaleCode);
  }
  item(p: Product) {
    return p.translations[this.i.locale()] ?? p;
  }
  price(n: number, c: string) {
    return (
      new Intl.NumberFormat(this.i.locale() === 'es' ? 'es-CL' : this.i.locale(), {
        maximumFractionDigits: c === 'CLP' ? 0 : 2,
      }).format(n) +
      ' ' +
      c
    );
  }
  amount(p: Product, n = p.price) {
    return (p.currency === 'CLP' ? '$' : '') + this.price(n, p.currency);
  }
  approx(p: Product, n = p.price) {
    return this.price(convert(n, p.currency, this.current()), this.current());
  }
  photo(p: Product) {
    const u = p.imageUrl ?? '';
    return /^\/(?![\/\\])|^data:image\//.test(u) && !/[\\\s]/.test(u) ? u : '';
  }
  sprite(p: Product) {
    return /^\/qa-carta.png#[0-5]$/.test(this.photo(p));
  }
  offset(p: Product) {
    const n = Number(this.photo(p).slice(-1));
    return (
      'translate(-' + [530, 871, 1220][n % 3] / 15.85 + '%,-' + (n < 3 ? 254 : 594) / 9.92 + '%)'
    );
  }
  icon(name: string) {
    return /beb|drink|boiss/i.test(name)
      ? 'cafe-outline'
      : /post|dess/i.test(name)
        ? 'ice-cream-outline'
        : /entra|salad/i.test(name)
          ? 'leaf-outline'
          : 'restaurant-outline';
  }
  toggle(id: string) {
    this.choices.update((a) => (a.includes(id) ? a.filter((x) => x !== id) : [...a, id]));
  }
  addToOrder() {
    const product = this.selected();
    if (!product) return;
    if (product.modifiers.some(g => this.count(g) < g.min)) return;
    const optionIds = [...this.choices()].sort();
    this.order.update((lines) => {
      if(this.editing >= 0) return lines.map((line,i)=>i===this.editing ? {...line,quantity:this.qty(),optionIds}:line);
      const existing = lines.find((line) => line.productId === product.id && JSON.stringify(line.optionIds) === JSON.stringify(optionIds));
      if (existing) return lines.map((line) => line === existing ? { ...line, quantity: Math.min(99, line.quantity + this.qty()) } : line);
      return [...lines, { productId: product.id, quantity: this.qty(), optionIds }];
    });
    this.dialog()?.nativeElement.close();
  }
  changeLine(index: number, delta: number) {
    this.order.update(lines => lines.map((line, i) => i === index ? { ...line, quantity: Math.max(1, Math.min(99, line.quantity + delta)) } : line));
  }
  removeLine(index: number) { this.order.update(lines => lines.filter((_, i) => i !== index)); }
  editLine(index: number) {
    const line = this.order()[index]; const p = this.menu()?.products.find(x => x.id === line?.productId);
    if (!p) return; this.editing=index; this.selected.set(p); this.qty.set(line.quantity); this.choices.set([...line.optionIds]);
    const dialog = this.dialog()?.nativeElement; dialog?.showModal();
  }
  confirmOrder() {
    if (!this.order().length) return;
    const url='/api/public/tables/'+encodeURIComponent(this.qr);
    const submit=()=>this.http.post<{id:string}>(url+'/orders',{lines:this.order(),note:this.instructions()},{withCredentials:true}).subscribe({next:()=>{this.order.set([]);this.instructions.set('');this.historyOpen.set(true);this.refreshOrders();},error:()=>this.failed.set(true)});
    submit();
  }
  refreshOrders(){const id=this.diner();if(!id||!this.qr||!this.menu())return;this.http.get<Array<{id:string;status:string;note:string;total:number;createdAt:string;lines:Array<{productId:string;quantity:number;subtotal:number;extras:Array<{id:string;name:string;price:number}>}>}>>('/api/public/tables/'+encodeURIComponent(this.qr)+'/orders',{withCredentials:true}).subscribe({next:orders=>{if(id!==this.diner()||!this.menu())return;const products=this.menu()!.products;this.submitted.set(orders.map(o=>({id:o.id,status:o.status,note:o.note,total:o.total,createdAt:o.createdAt,lines:o.lines.flatMap(l=>{const product=products.find(p=>p.id===l.productId);return product?[{product,quantity:l.quantity,subtotal:l.subtotal,extras:l.extras}]:[]})})).reverse());},error:()=>{}});}
  statusText(status:string){const labels:{[key:string]:string[]}={PENDING_CONFIRMATION:['Pendiente de aprobación','Pending approval','En attente de validation','Ap tann apwobasyon','Aguardando aprovação','In attesa di approvazione'],CONFIRMED:['Confirmado','Confirmed','Confirmé','Konfime','Confirmado','Confermato'],REJECTED:['Rechazado','Rejected','Refusé','Refize','Rejeitado','Rifiutato'],PREPARING:['En preparación','Preparing','En préparation','Ap prepare','Em preparo','In preparazione'],READY:['Listo','Ready','Prêt','Pare','Pronto','Pronto'],DELIVERED:['Entregado','Delivered','Livré','Livre','Entregue','Consegnato']};return labels[status]?.[['es','en','fr','ht','pt','it'].indexOf(this.i.locale())]??status;}
  count(g: Product['modifiers'][number]) {
    return g.options.filter((o) => this.choices().includes(o.id)).length;
  }
}
