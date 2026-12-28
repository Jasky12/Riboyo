import { Component, output, DestroyRef, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Router,ActivatedRoute } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';

type Prep='PENDING'|'PREPARING'|'READY'|'SERVED';
type Line={name:string;quantity:number;imageUrl:string|null;station:'kitchen'|'bar';prepStatus?:Prep;extras?:Array<{name:string}>};
type Order={dinerName?:string;tableName:string;waiterName:string;id:string;tableId:string;status:string;createdAt:string;lines:Line[];note?:string;waiterId?:string|null};
type Board={branch:{id:string;name:string};station:'kitchen'|'bar';orders:Order[]};
export const labels={es:{title:'Cocina',bar:'Bar',all:'Todas',hot:'Cocina caliente',cold:'Cocina fría',dessert:'Postres',pending:'Por preparar',preparing:'En preparación',ready:'Listos',start:'Iniciar',mark:'Marcar listo',wait:'Esperando retiro',confirm:'¿Marcar como listo?',cancel:'Cancelar',yes:'Confirmar',table:'Mesa',waiter:'Garzón',min:'min',note:'Observación',connected:'Conectado'},en:{title:'Kitchen',bar:'Bar',all:'All',hot:'Hot kitchen',cold:'Cold kitchen',dessert:'Desserts',pending:'To prepare',preparing:'Preparing',ready:'Ready',start:'Start',mark:'Mark ready',wait:'Waiting pickup',confirm:'Mark as ready?',cancel:'Cancel',yes:'Confirm',table:'Table',waiter:'Waiter',min:'min',note:'Note',connected:'Connected'},fr:{title:'Cuisine',bar:'Bar',all:'Toutes',hot:'Cuisine chaude',cold:'Cuisine froide',dessert:'Desserts',pending:'À préparer',preparing:'En préparation',ready:'Prêtes',start:'Démarrer',mark:'Marquer prête',wait:'En attente',confirm:'Marquer comme prête ?',cancel:'Annuler',yes:'Confirmer',table:'Table',waiter:'Serveur',min:'min',note:'Note',connected:'Connecté'},ht:{title:'Kwizin',bar:'Bar',all:'Tout',hot:'Kwizin cho',cold:'Kwizin frèt',dessert:'Desè',pending:'Pou prepare',preparing:'Ap prepare',ready:'Pare',start:'Kòmanse',mark:'Make pare',wait:'Ap tann',confirm:'Make kòm pare?',cancel:'Anile',yes:'Konfime',table:'Tab',waiter:'Sèvè',min:'min',note:'Nòt',connected:'Konekte'},pt:{title:'Cozinha',bar:'Bar',all:'Todas',hot:'Cozinha quente',cold:'Cozinha fria',dessert:'Sobremesas',pending:'Por preparar',preparing:'Em preparo',ready:'Prontos',start:'Iniciar',mark:'Marcar pronto',wait:'Aguardando retirada',confirm:'Marcar como pronto?',cancel:'Cancelar',yes:'Confirmar',table:'Mesa',waiter:'Garçom',min:'min',note:'Observação',connected:'Conectado'},it:{title:'Cucina',bar:'Bar',all:'Tutte',hot:'Cucina calda',cold:'Cucina fredda',dessert:'Dolci',pending:'Da preparare',preparing:'In preparazione',ready:'Pronti',start:'Avvia',mark:'Segna pronto',wait:'In attesa',confirm:'Segnare pronto?',cancel:'Annulla',yes:'Conferma',table:'Tavolo',waiter:'Cameriere',min:'min',note:'Nota',connected:'Connesso'}} as const;
@Component({standalone:true,imports:[CommonModule],selector:'rb-kitchen',templateUrl:'./kitchen.component.html',styleUrl:'./kitchen.component.scss'})
export class KitchenComponent{
 readonly online=output<boolean>();
 readonly message={es:'Se avisará al garzón',en:'The waiter will be notified',fr:'Le serveur sera averti',ht:'N ap avèti sèvè a',pt:'O garçom será avisado',it:'Il cameriere sarà avvisato'};
 readonly icons={all:'',hot:'M5 16a5 5 0 0 1 2-10 6 6 0 0 1 10 0 5 5 0 0 1 2 10v5H5ZM5 18h14',cold:'M3 21 21 3M4 18Q0 2 20 4Q22 23 4 18',dessert:'M3 20V9L15 3 21 9V20ZM3 9H21M3 14H21',bar:'M2 3h20L12 13ZM12 13v8m-6 0h12',pending:'M8 5H4v17h16V5h-4M8 3h8v4H8ZM8 12h8M8 16h6',preparing:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M12 6v6l4 2',ready:'M2 12a10 10 0 1 0 20 0 10 10 0 1 0-20 0M7 12l3 3 7-7'};
 private http=inject(HttpClient); private auth=inject(AuthService); private router=inject(Router); readonly i=inject(I18nService);
 readonly station=signal<'kitchen'|'bar'>(inject(ActivatedRoute).snapshot.routeConfig?.path==='bar'?'bar':'kitchen'); readonly board=signal<Board|null>(null); readonly tab=signal<'pending'|'preparing'|'ready'>('pending'); readonly confirm=signal<Order|null>(null); readonly error=signal('');
 readonly l=computed(()=>labels[this.i.locale()]); readonly keys=['pending','preparing','ready'] as const;
 readonly filters=computed(()=>(['all','hot','cold','dessert','bar'] as const).filter(f=>
   this.auth.operatingBranches(f==='bar'?'bar':'kitchen').some(b=>b.id===this.branch)));
 readonly filter=signal<string>(this.station()==='bar'?'bar':'all');
 choose(key:string){
   if((key==='bar')!==(this.station()==='bar')){this.router.navigateByUrl(key==='bar'?'/bar':'/kitchen');return}
   this.filter.set(key)
 }
 readonly orders=computed(()=>this.board()?.orders.filter(o=>{
   const key=this.filter();
   return key==='all'||key==='bar'||o.lines.some(x=>(/postre|tarta|helado|cake|flan/i.test(x.name)?'dessert':/ensalada|bruschetta|ceviche/i.test(x.name)?'cold':'hot')===key)
 })??[])
 photo(x:Line){
   const m=x.imageUrl?.match(/qa-carta.png#([0-5])/);
   if(!m)return {};
   const n=Number(m[1]);
   return {'background-image':'url(/qa-carta.png)','background-size':'1585px 992px','background-position':(-[530,871,1220][n%3])+'px '+(n<3?-254:-594)+'px'}
 }
 ; readonly columns=computed(()=>({pending:this.orders().filter(o=>!o.lines.some(x=>x.prepStatus==='PREPARING'||x.prepStatus==='READY'||x.prepStatus==='SERVED')),preparing:this.orders().filter(o=>o.lines.some(x=>x.prepStatus==='PREPARING')),ready:this.orders().filter(o=>o.lines.every(x=>x.prepStatus==='READY'||x.prepStatus==='SERVED'))})); readonly visible=computed(()=>this.columns()[this.tab()]);
 private timer:ReturnType<typeof setInterval>; branch='';
 constructor(){this.branch=this.auth.operationBranch(this.station())?.id??'';this.reload();this.timer=setInterval(()=>this.reload(),5000);inject(DestroyRef).onDestroy(()=>clearInterval(this.timer));}
 reload(){if(!this.branch)return;this.http.get<Board>(`/api/station/${this.station()}/${this.branch}/dashboard`,{withCredentials:true}).subscribe({next:b=>{this.online.emit(true);this.error.set("");this.board.set(b)},error:e=>{if(e.status===401||e.status===403){this.board.set(null);clearInterval(this.timer);this.router.navigateByUrl("/");}this.online.emit(false);this.error.set(this.l().title+' ⚠')}});}
 transition(o:Order,action:'start'|'ready'){if(action==='ready'){this.confirm.set(o);return;}this.send(o,action);}
 send(o:Order,action:'start'|'ready'){this.http.post(`/api/station/${this.station()}/${this.branch}/orders/${o.id}/transition`,{action},{withCredentials:true}).subscribe({next:()=>{this.confirm.set(null);this.reload()},error:()=>{this.confirm.set(null);this.error.set(this.l().title+' ⚠')}})}
 table(id:string){return id.replace('table_','Mesa ')}; age(date:string){return Math.max(0,Math.floor((Date.now()-Date.parse(date))/60000))}; lineText(x:Line){return `${x.quantity} × ${x.name}`}; switchStation(){this.station.set(this.station()==='kitchen'?'bar':'kitchen');this.reload()}
}
