import { operationalAccess } from '../domain/permissions.ts';
import {account,transact} from './accounts.ts';
import { AuthService } from './auth.service.ts';
import type { OperationalRepository } from '../repositories/operational.repository.ts';
import { AppError } from '../domain/errors.ts';
import type { DiningOrder, DiningTable, PreparationStatus } from '../domain/models.ts';
import { TableManagementService } from './table-management.service.ts';

const bad=(message='Invalid order')=>new AppError('INVALID_FIELD',400,message);
const denied=()=>new AppError('AUTH_FORBIDDEN',403,'Denied');
const conflict=()=>new AppError('CONFLICT',409,'Order or table changed');
export class WaiterService {
  private auth:AuthService;private store:OperationalRepository;
  constructor(auth:AuthService,store:OperationalRepository){this.auth=auth;this.store=store;}
  private context(token:string|undefined, branchId:string){
    const c=this.auth.requireContext(token);
    if(!this.auth.canOperate(c,branchId,'waiter'))throw denied();
    return c;
  }
  staffPrincipal(token:string|undefined, branchId:string, notifications=false){
    const c=this.auth.requireContext(token);
    if(!this.auth.canOperate(c,branchId,'waiter') && !(notifications &&
      (this.auth.canOperate(c,branchId,'kitchen') || this.auth.canOperate(c,branchId,'bar'))))throw denied();
    return {id:c.user.id,companyId:c.user.companyId!};
  }
  dashboard(token:string|undefined,branchId:string){
    const c=this.context(token,branchId),companyId=c.user.companyId!;
    const tables=this.store.listTables(companyId,branchId);
    const orders=this.store.listOrders(companyId,branchId).filter(o=>{const t=tables.find(t=>t.id===o.tableId);return c.roleCodes.includes("owner") || (!t?.assignedUserId||t.assignedUserId===c.user.id)&&(o.status!=='REJECTED'||o.waiterId===c.user.id);});
    const staff=this.store.listUsers().filter(u=>u.companyId===companyId&&u.status==='active'&&operationalAccess(this.store.getRoleAssignmentsForUser(u.id),companyId,branchId,'waiter')).map(({id,displayName})=>({id,displayName}));
    const bills=tables.filter(t=>t.activeVisitId&&(c.roleCodes.includes('owner')||!t.assignedUserId||t.assignedUserId===c.user.id)).map(t=>account(this.store,t));
    return {bills,branch:this.store.getBranch(branchId),user:{id:c.user.id,displayName:c.user.displayName},tables,orders,staff};
  }
  private table(branchId:string,id:string):DiningTable{const t=this.store.getTable(id);if(!t||t.branchId!==branchId)throw denied();return t;}
  private visit(t:DiningTable){const v=this.store.listVisits(t.companyId,t.branchId).find(v=>v.id===t.activeVisitId&&!v.endedAt&&(Date.parse(v.expiresAt)>Date.now()||account(this.store,t).active||account(this.store,t).due>0));if(!v)throw conflict();return v;}
  create(token:string|undefined,branchId:string,input:unknown,source:'guest'|'waiter',qr?:string,guestSession?:string,dinerId?:string,dinerName?:string){
    let waiterId:string|null=null;
    const actor=source==='waiter'?this.context(token,branchId):undefined;
    if(actor)waiterId=actor.user.id;
    if(!input||typeof input!=='object')throw bad();
    const data=input as {tableId?:unknown;lines?:unknown;note?:unknown};
    if(typeof data.tableId!=='string'||!Array.isArray(data.lines)||data.lines.length<1||data.lines.length>30)throw bad();
    const t=this.table(branchId,data.tableId),visit=this.visit(t);
    if(actor && t.assignedUserId && t.assignedUserId!==actor.user.id){
      if(!actor.roleCodes.includes('owner'))throw denied();
      waiterId=t.assignedUserId;
    }
    if(source==='guest'&&(!qr||t.qrToken!==qr||!guestSession))throw denied();
    const lines=this.priceLines(t,data.lines);
    const note=typeof data.note==='string'?data.note.trim().slice(0,300):'';
    return this.store.createOrder({companyId:t.companyId,branchId,tableId:t.id,visitId:visit.id,status:'PENDING_CONFIRMATION',source,waiterId,dinerId,dinerName,note,lines,total:lines.reduce((s,l)=>s+l.subtotal,0)});
  }
  private priceLines(t:DiningTable, items:unknown[]){
    const branchId=t.branchId;
    return items.map(raw=>{
      if(!raw||typeof raw!=='object')throw bad();
      const line=raw as {productId?:unknown;quantity?:unknown;optionIds?:unknown};
      const p=typeof line.productId==='string'?this.store.listProductsForBranch(t.companyId,branchId).find(p=>p.id===line.productId):undefined;
      const menuPublished=this.store.listMenusForBranch(t.companyId,branchId).some(m=>m.published);
      const localDay=new Intl.DateTimeFormat('en-US',{timeZone:this.store.getBranch(branchId)?.timeZone??'UTC',weekday:'short'}).format(new Date());
      const weekday=({Mon:1,Tue:2,Wed:3,Thu:4,Fri:5,Sat:6,Sun:7} as Record<string,number>)[localDay];
      if(!p||!menuPublished||!p.available||!p.published||(p.availableDays?.length&&!p.availableDays.includes(weekday))||!Number.isInteger(line.quantity)||Number(line.quantity)<1||Number(line.quantity)>99||!Array.isArray(line.optionIds))throw bad();
      if(!this.store.listCategoriesForBranch(t.companyId,branchId).some(c=>c.id===p.categoryId&&c.visible))throw bad();
      const ids=line.optionIds as unknown[];if(ids.some(x=>typeof x!=='string')||new Set(ids).size!==ids.length)throw bad();
      const extras=p.modifiers.flatMap(g=>{const chosen=g.options.filter(o=>ids.includes(o.id));if(chosen.length<g.min||chosen.length>g.max)throw bad();return chosen;});
      if(extras.length!==ids.length)throw bad();
      const quantity=Number(line.quantity),unitPrice=p.price+extras.reduce((s,e)=>s+e.price,0);
      return {productId:p.id,name:p.name,imageUrl:p.imageUrl,quantity,unitPrice,extras:extras.map(({id,name,price})=>({id,name,price})),subtotal:quantity*unitPrice,station:p.station};
    });
  }
  async cartContext(qr:string,session:string|undefined,tables:TableManagementService,input?:unknown){
    const {t,id}=await this.diner(qr,session,tables);
    const visit=this.visit(t);
    const scope={companyId:t.companyId,branchId:t.branchId,visitId:visit.id,dinerId:id};
    if(input===undefined)return {scope};
    const draft=input as {lines?:unknown;note?:unknown;version?:unknown;dinerId?:unknown};
    if(!Array.isArray(draft?.lines)||draft.lines.length>30||typeof draft.note!=='string'||draft.note.length>300||
      typeof draft.version!=='string'||draft.dinerId!==id)throw bad();
    const lines=this.priceLines(t,draft.lines).map(l=>({
      productId:l.productId,quantity:l.quantity,optionIds:l.extras.map(e=>e.id).sort()
    }));
    return {scope,change:{lines,note:draft.note,version:draft.version}};
  }
  decide(token:string|undefined,branchId:string,id:string,decision:'approve'|'reject'){
    const c=this.context(token,branchId),o=this.store.getOrder(id);
    if(!o||o.branchId!==branchId||o.companyId!==c.user.companyId)throw denied();
    if(o.status!=='PENDING_CONFIRMATION')throw conflict();
    const t=this.table(branchId,o.tableId);this.visit(t);
    if(decision!=='approve'&&decision!=='reject')throw bad();
    if(!c.roleCodes.includes('owner') && (o.waiterId&&o.waiterId!==c.user.id||t.assignedUserId&&t.assignedUserId!==c.user.id))throw denied();
    if(decision==='approve'&&!t.assignedUserId)this.store.updateTable(t.id,{assignedUserId:c.user.id,status:'occupied_assigned'});
    return this.store.updateOrder(id,{status:decision==='approve'?'CONFIRMED':'REJECTED',waiterId:t.assignedUserId??c.user.id});
  }
  transfer(token:string|undefined,branchId:string,tableId:string,toUserId:string){
    const c=this.context(token,branchId),t=this.table(branchId,tableId);this.visit(t);
    if(!t.assignedUserId || (t.assignedUserId!==c.user.id&&!c.roleCodes.includes('owner')))throw denied();
    const target=this.store.getUserById(toUserId);
    if(!target||target.companyId!==c.user.companyId||target.status!=='active'||!operationalAccess(this.store.getRoleAssignmentsForUser(toUserId),t.companyId,branchId,'waiter'))throw denied();
    for(const order of this.store.listOrders(t.companyId,branchId)){
      if(order.visitId===t.activeVisitId && order.tableId===t.id && !['REJECTED','DELIVERED'].includes(order.status)) this.store.updateOrder(order.id,{waiterId:toUserId});
    }
    return this.store.updateTable(t.id,{assignedUserId:toUserId});
  }
  ready(token:string|undefined,branchId:string,id:string){
    this.context(token,branchId);
    const o=this.store.getOrder(id);
    if(!o||o.status!=='READY')throw denied();
    return this.serveLines(token,branchId,id,o.lines.flatMap((l,i)=>l.prepStatus==='SERVED'?[]:[i]));
  }
  private saveLines(id:string,lines:DiningOrder['lines']){
    const status=lines.every(l=>l.prepStatus==='SERVED')?'DELIVERED':
      lines.every(l=>l.prepStatus==='READY'||l.prepStatus==='SERVED')?'READY':'PREPARING';
    return this.store.updateOrder(id,{lines,status});
  }
  private stationContext(token:string|undefined,branchId:string,station:'kitchen'|'bar'){
    const c=this.auth.requireContext(token);
    if(!this.auth.canOperate(c,branchId,station))throw denied();
    return c;
  }
  stationDashboard(token:string|undefined,branchId:string,station:'kitchen'|'bar'){
    const c=this.stationContext(token,branchId,station),orders=this.store.listOrders(c.user.companyId!,branchId)
      .filter(o=>!['PENDING_CONFIRMATION','REJECTED','DELIVERED','SERVED'].includes(o.status))
      .map(o=>({...o,lines:o.lines.filter(line=>line.station===station&&line.prepStatus!=='SERVED'),tableName:this.store.getTable(o.tableId)?.name,waiterName:o.waiterId?this.store.getUserById(o.waiterId)?.displayName:null})).filter(o=>o.lines.length);
    return {branch:this.store.getBranch(branchId),station,orders};
  }
  stationTransition(token:string|undefined,branchId:string,id:string,station:'kitchen'|'bar',action:'start'|'ready'){
    const c=this.stationContext(token,branchId,station),o=this.store.getOrder(id);
    if(action!=='start'&&action!=='ready')throw bad('Invalid preparation action');
    if(!o||o.branchId!==branchId||['PENDING_CONFIRMATION','REJECTED','DELIVERED','SERVED'].includes(o.status))throw denied();
    if(o.companyId!==c.user.companyId)throw denied();
    const target:PreparationStatus=action==='start'?'PREPARING':'READY';
    const expected=action==='start'?'PENDING':'PREPARING';
    const group=o.lines.filter(l=>l.station===station&&l.prepStatus!=='SERVED');
    if(!group.length||group.some(l=>(l.prepStatus??'PENDING')!==expected))throw conflict();
    this.saveLines(id,o.lines.map(l=>l.station===station&&l.prepStatus!=='SERVED'?{...l,prepStatus:target}:l));
    return {id,station,prepStatus:target};
  }
  serveLines(token:string|undefined,branchId:string,id:string,lineIndexes:number[]){
    const c=this.context(token,branchId),o=this.store.getOrder(id);
    if(!o||o.companyId!==c.user.companyId||o.branchId!==branchId||(o.waiterId!==c.user.id&&!c.roleCodes.includes('owner'))||!['READY','PREPARING'].includes(o.status))throw denied();
    if(!Array.isArray(lineIndexes)||!lineIndexes.length||new Set(lineIndexes).size!==lineIndexes.length)throw bad();
    if(lineIndexes.some(i=>!Number.isInteger(i)||o.lines[i]?.prepStatus!=='READY'))throw conflict();
    return this.saveLines(id,o.lines.map((l,i)=>lineIndexes.includes(i)?{...l,prepStatus:'SERVED'}:l));
  }
  bill(token:string|undefined,b:string,id:string,input:unknown){
    const c=this.context(token,b),t=this.table(b,id);
    this.visit(t);
    if(t.assignedUserId&&t.assignedUserId!==c.user.id&&!c.roleCodes.includes('owner'))throw denied();
    if(t.companyId!==c.user.companyId)throw denied();
    return transact(this.store,t,input,c.user.id,true);
  }
  private async diner(qr:string,session:string|undefined,tables:TableManagementService){
    const g=await tables.guestPersistent(qr,session),t=this.store.findTableByQr(qr);
    if(!session||!g.until||!('dinerId' in g)||!g.dinerId||!t)throw denied();
    return {t,id:g.dinerId,name:g.name};
  }
  async guestBill(qr:string,session:string|undefined,tables:TableManagementService,input?:unknown){
    const {t,id}=await this.diner(qr,session,tables);
    return input===undefined?account(this.store,t):transact(this.store,t,input,id,false);
  }
  async guestOrders(qr:string,session:string|undefined,tables:TableManagementService){
    const {t,id}=await this.diner(qr,session,tables);
    return this.store.listOrders(t.companyId,t.branchId).filter(o=>o.tableId===t.id&&o.visitId===t.activeVisitId&&o.dinerId===id);
  }
  async createGuest(qr:string,session:string|undefined,input:unknown,tables:TableManagementService){
    const {t,id,name}=await this.diner(qr,session,tables);
    return this.create(undefined,t.branchId,{...(input as object),tableId:t.id},'guest',qr,session,id,name);
  }
}
