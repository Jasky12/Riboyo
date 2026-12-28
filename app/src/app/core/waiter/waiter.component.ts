import { Billing, Bill } from '../billing';
import { ActivatedRoute } from '@angular/router';
import { KitchenComponent,labels } from '../kitchen/kitchen.component';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
type Table={id:string;name:string;status:string;assignedUserId:string|null;qrToken:string};
type Order={dinerName?:string;id:string;tableId:string;status:string;createdAt:string;total:number;waiterId:string|null;lines:Array<{name:string;quantity:number;prepStatus?:string;subtotal:number;imageUrl:string|null}>};
type Dashboard={bills:Bill[];branch:{id:string;name:string};user:{id:string;displayName:string};tables:Table[];orders:Order[];staff:Array<{id:string;displayName:string}>};
const copy={
es:['Panel del Garzón','Gestiona tus mesas y pedidos en tiempo real.','Mis mesas','Pedidos en seguimiento','Nuevos pedidos','En preparación','Listos para entregar','Libre','Ocupada','En espera','Nuevo pedido','Aprobar','Rechazar','¿Aprobar pedido?','¿Rechazar pedido?','Cancelar','Sí, aprobar','Sí, rechazar','Transferir mesa','Nuevo responsable','Confirmar transferencia','Notificaciones','Entregado','Inicio','Mesas','Pedidos','Entregas','Mi turno','Cerrar sesión','Mesa','Total','Ver detalle','Cerrar','Sin pedidos pendientes','Sin mesas asignadas','Todos','Pendientes','Preparación','Listos','Pedido manual','Producto','Cantidad','Registrar pedido','Confirmar pedido manual','Idioma'],
en:['Waiter dashboard','Manage your tables and orders in real time.','My tables','Tracked orders','New orders','Preparing','Ready to deliver','Free','Occupied','Waiting','New order','Approve','Reject','Approve order?','Reject order?','Cancel','Yes, approve','Yes, reject','Transfer table','New waiter','Confirm transfer','Notifications','Delivered','Home','Tables','Orders','Deliveries','My shift','Log out','Table','Total','View details','Close','No pending orders','No assigned tables','All','Pending','Preparing','Ready','Manual order','Product','Quantity','Register order','Confirm manual order','Language'],
fr:['Tableau du serveur','Gérez vos tables et commandes en temps réel.','Mes tables','Commandes suivies','Nouvelles commandes','En préparation','Prêtes à servir','Libre','Occupée','En attente','Nouvelle commande','Approuver','Refuser','Approuver la commande ?','Refuser la commande ?','Annuler','Oui, approuver','Oui, refuser','Transférer la table','Nouveau serveur','Confirmer le transfert','Notifications','Livré','Accueil','Tables','Commandes','Livraisons','Mon service','Déconnexion','Table','Total','Détails','Fermer','Aucune commande en attente','Aucune table attribuée','Toutes','En attente','Préparation','Prêtes','Commande manuelle','Produit','Quantité','Enregistrer','Confirmer la commande','Langue'],
ht:['Panèl sèvè','Jere tab ak kòmann ou yo.','Tab mwen yo','Kòmann yo','Nouvo kòmann','Ap prepare','Pare pou sèvi','Lib','Okipe','Ap tann','Nouvo kòmann','Apwouve','Refize','Apwouve kòmann?','Refize kòmann?','Anile','Wi, apwouve','Wi, refize','Transfere tab','Nouvo sèvè','Konfime transfè','Notifikasyon','Livre','Akèy','Tab','Kòmann','Livrezon','Tou pa mwen','Dekonekte','Tab','Total','Detay','Fèmen','Pa gen kòmann','Pa gen tab','Tout','Ap tann','Preparasyon','Pare','Kòmann manyèl','Pwodwi','Kantite','Anrejistre','Konfime kòmann','Lang'],
pt:['Painel do garçom','Gerencie mesas e pedidos em tempo real.','Minhas mesas','Pedidos em acompanhamento','Novos pedidos','Em preparo','Prontos para entregar','Livre','Ocupada','Aguardando','Novo pedido','Aprovar','Rejeitar','Aprovar pedido?','Rejeitar pedido?','Cancelar','Sim, aprovar','Sim, rejeitar','Transferir mesa','Novo responsável','Confirmar transferência','Notificações','Entregue','Início','Mesas','Pedidos','Entregas','Meu turno','Sair','Mesa','Total','Ver detalhes','Fechar','Sem pedidos pendentes','Sem mesas atribuídas','Todos','Pendentes','Preparo','Prontos','Pedido manual','Produto','Quantidade','Registrar pedido','Confirmar pedido manual','Idioma'],
it:['Pannello cameriere','Gestisci tavoli e ordini in tempo reale.','I miei tavoli','Ordini in corso','Nuovi ordini','In preparazione','Pronti da servire','Libero','Occupato','In attesa','Nuovo ordine','Approva','Rifiuta','Approvare ordine?','Rifiutare ordine?','Annulla','Sì, approva','Sì, rifiuta','Trasferisci tavolo','Nuovo responsabile','Conferma trasferimento','Notifiche','Consegnato','Home','Tavoli','Ordini','Consegne','Il mio turno','Esci','Tavolo','Totale','Dettagli','Chiudi','Nessun ordine in attesa','Nessun tavolo assegnato','Tutti','In attesa','Preparazione','Pronti','Ordine manuale','Prodotto','Quantità','Registra ordine','Conferma ordine manuale','Lingua']
};
@Component({standalone:true,imports:[Billing,KitchenComponent,FormsModule],selector:'rb-waiter',templateUrl:'./waiter.component.html',styleUrl:'./waiter.component.scss'})
export class WaiterComponent{
 readonly http=inject(HttpClient);readonly auth=inject(AuthService);readonly i=inject(I18nService);readonly router=inject(Router);
 readonly t=computed(()=>copy[this.i.locale()]);readonly dashboard=signal<Dashboard|null>(null);readonly selected=signal<Order|null>(null);readonly decision=signal<'approve'|'reject'|null>(null);readonly notice=signal(false);readonly tab=signal<'home'|'tables'|'orders'|'ready'>('home');readonly filter=signal('all');readonly error=signal('');readonly transferTable=signal<Table|null>(null);readonly transferUser=signal('');
 readonly pending=computed(()=>this.dashboard()?.orders.filter(o=>o.status==='PENDING_CONFIRMATION')??[]);
 readonly route=inject(ActivatedRoute);
 readonly station=this.route.snapshot.routeConfig?.path!=='waiter';
 readonly connected=signal(false);
 readonly k=computed(()=>labels[this.i.locale()]);
 readonly readyOrders=computed(()=>this.dashboard()?.orders.filter(o=>o.lines.some(l=>l.prepStatus==='READY'))??[]);
 go(tab:'home'|'orders'|'tables'|'ready'){
   if(this.station)this.router.navigate(['/waiter'],{queryParams:{tab}});
   else {this.tab.set(tab);this.filter.set('all');this.notice.set(false)}
 }
 serve(o:Order,index:number){
   this.http.post('/api/waiter/'+this.branchId+'/orders/'+o.id+'/serve-lines',{lineIndexes:[index]},{withCredentials:true})
    .subscribe({next:()=>{this.selected.set(null);this.reload()},error:()=>this.error.set(this.t()[26]+' ⚠')});
 }
 readonly homePanel=signal<'tables'|'orders'>('tables');
 drawer=false;
 roleName(){return ({es:'Garzón',en:'Waiter',fr:'Serveur',ht:'Sèvè',pt:'Garçom',it:'Cameriere'})[this.i.locale()];}
 readonly visibleOrders=computed(()=>{const all=this.dashboard()?.orders??[];if(this.tab()==='ready')return this.readyOrders();return all.filter(o=>this.filter()==='all'||o.status===this.filter());});
 readonly myTables=computed(()=>this.dashboard()?.tables.filter(t=>t.assignedUserId===this.dashboard()?.user.id||t.status==='free'||t.status==='occupied_unassigned')??[]);
 readonly activeNotice=computed(()=>!this.station&&this.notice()?this.pending()[0]??null:null);
 readonly manualOpen=signal(false);readonly manualTable=signal('');readonly manualProduct=signal('');readonly manualQty=signal(1);readonly manualProducts=signal<Array<{id:string;name:string;price:number}>>([]);
 private timer!:ReturnType<typeof setInterval>;branchId='';
 readonly area=this.route.snapshot.routeConfig?.path==='bar'?'bar':this.station?'kitchen':'waiter';
 readonly locations=computed(()=>this.auth.operatingBranches(this.area));
 can(area:'waiter'|'kitchen'|'bar'){return this.auth.operatingBranches(area).some(b=>b.id===this.branchId);}
 chooseBranch(id:string){
   if(this.locations().some(b=>b.id===id))this.auth.switchBranch(id).subscribe({next:()=>location.reload(),error:()=>this.logout()});
 }
 constructor(){
   const tab=this.route.snapshot.queryParamMap.get('tab');
   if(tab==='tables'||tab==='orders'||tab==='ready')this.tab.set(tab);
   this.branchId=this.auth.operationBranch(this.area)?.id??'';
   if(!this.can('waiter'))return;
   this.reload();
   this.timer=setInterval(()=>this.reload(),5000);
   inject(DestroyRef).onDestroy(()=>clearInterval(this.timer));
 }
 reload(){if(!this.branchId)return;this.http.get<Dashboard>(`/api/waiter/${this.branchId}/dashboard`,{withCredentials:true}).subscribe({next:d=>{const prev=this.dashboard()?.orders.filter(o=>o.status==='PENDING_CONFIRMATION').length??0;this.dashboard.set(d);if(!this.station&&!this.selected()&&!this.manualOpen()&&!this.transferTable()&&this.tab()==='home'&&d.orders.filter(o=>o.status==='PENDING_CONFIRMATION').length>prev)this.notice.set(true);},error:e=>{if(e.status===401||e.status===403){this.dashboard.set(null);clearInterval(this.timer);this.router.navigateByUrl('/');}else this.error.set('No se pudo actualizar el panel.')}});}
 select(o:Order){this.selected.set(o);this.notice.set(false);}
 act(){const o=this.selected(),decision=this.decision();if(!o||!decision)return;this.http.post(`/api/waiter/${this.branchId}/orders/${o.id}/decision`,{decision},{withCredentials:true}).subscribe({next:()=>{this.selected.set(null);this.decision.set(null);this.reload();},error:()=>{this.decision.set(null);this.error.set('El pedido cambió o no tienes permiso.');this.reload();}});}
 deliver(o:Order){this.http.post(`/api/waiter/${this.branchId}/orders/${o.id}/deliver`,{},{withCredentials:true}).subscribe({next:()=>this.reload(),error:()=>this.error.set('No autorizado.')});}
 transfer(){const t=this.transferTable();if(!t)return;this.http.post(`/api/waiter/${this.branchId}/tables/${t.id}/transfer`,{toUserId:this.transferUser()},{withCredentials:true}).subscribe({next:()=>{this.transferTable.set(null);this.reload();},error:()=>this.error.set('No autorizado.')});}
 openManual(){this.manualOpen.set(true);this.manualTable.set('');this.manualProduct.set('');}
 loadProducts(){const t=this.dashboard()?.tables.find(t=>t.id===this.manualTable());if(!t)return;this.http.get<{products:Array<{id:string;name:string;price:number}>}>(`/api/public/tables/${encodeURIComponent(t.qrToken)}/menu`).subscribe({next:d=>this.manualProducts.set(d.products),error:()=>this.error.set('No se pudo cargar el menú.')});}
 submitManual(){this.http.post(`/api/waiter/${this.branchId}/orders`,{tableId:this.manualTable(),lines:[{productId:this.manualProduct(),quantity:this.manualQty(),optionIds:[]}]},{withCredentials:true}).subscribe({next:()=>{this.manualOpen.set(false);this.reload();},error:()=>this.error.set('No se pudo registrar el pedido.')});}
 logout(){this.auth.logout().subscribe(()=>this.router.navigateByUrl('/'));}
 tableName(id:string){return this.dashboard()?.tables.find(t=>t.id===id)?.name??id;}
 money(n:number){return new Intl.NumberFormat(this.i.locale(),{style:'currency',currency:'CLP',maximumFractionDigits:0}).format(n);}
 status(o:Order){if(o.status==='CONFIRMED')return ({es:'Confirmado',en:'Confirmed',fr:'Confirmé',ht:'Konfime',pt:'Confirmado',it:'Confermato'})[this.i.locale()];return o.status==='PENDING_CONFIRMATION'?this.t()[10]:o.status==='PREPARING'?this.t()[5]:o.status==='READY'?this.t()[6]:o.status==='DELIVERED'?this.t()[22]:o.status;}
}
