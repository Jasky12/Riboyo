import { AccentTitle } from '../accent-title';
import { IonIcon } from '@ionic/angular';
import { addIcons } from 'ionicons';
import { homeOutline, businessOutline, locationOutline, personOutline, restaurantOutline, qrCodeOutline, bagHandleOutline, barChartOutline, settingsOutline } from 'ionicons/icons';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiClientService, OwnerBranch, OwnerBranchStatus, OwnerDashboard, OwnerStaffRole, PortalAction } from '../http/api-client.service';
import { AuthService } from '../auth/auth.service';
import { I18nService } from '../i18n/i18n.service';
import { ownerCopy } from './owner-copy';

type Modal = 'company'|'branch'|'invite'|'staff'|'branch-status'|'staff-status'|null;
const locales={es:'Español',en:'English',fr:'Français',ht:'Kreyòl',pt:'Português',it:'Italiano'} as const;
@Component({selector:'rb-owner-dashboard',standalone:true,imports: [AccentTitle, IonIcon,CommonModule,FormsModule,RouterLink],templateUrl:'./owner-dashboard.component.html',styleUrl:'./owner-dashboard.component.scss',changeDetection:ChangeDetectionStrategy.OnPush})
export class OwnerDashboardComponent {
  readonly auth=inject(AuthService); readonly i18n=inject(I18nService); private readonly api=inject(ApiClientService); private readonly router=inject(Router);
  readonly dashboard=signal<OwnerDashboard|null>(null); readonly busy=signal(false); readonly loading=signal(true); readonly error=signal(''); readonly notice=signal(''); readonly modal=signal<Modal>(null); readonly search=signal(''); readonly menuOpen=signal(false); readonly profileOpen=signal(false); readonly mobileNav=signal(false);
  readonly companyForm={name:'',category:'',rut:'',phone:'',contactEmail:'',address:'',city:''};
  readonly branchForm={id:'',name:'',city:'',address:'',capacity:null as number|null,currency:'CLP',timeZone:'America/Santiago',status:'active' as OwnerBranchStatus,paymentMethods:[] as string[],stations:[] as Array<{id?:string;name:string;kind:'kitchen'|'bar';active:boolean}>};
  readonly inviteForm={email:''}; readonly assignmentForm={userId:'',assignments:[] as Array<{branchId:string;role:OwnerStaffRole;actions:PortalAction[]}>}; readonly staffStatusTarget=signal<{id:string;name:string;status:'active'|'disabled'}|null>(null); readonly branchStatusTarget=signal<OwnerBranch|null>(null); readonly invitationLink=signal(''); readonly copied=signal(false);
  readonly roles:OwnerStaffRole[]=['branch_admin','waiter','kitchen','bar']; readonly localeNames=locales; readonly t=computed(()=>ownerCopy[this.i18n.locale()]); readonly branches=computed(()=>this.dashboard()?.branches??[]); readonly visibleBranches=computed(()=>{const q=this.search().trim().toLocaleLowerCase();return this.branches().filter(b=>!q||`${b.name} ${b.city} ${b.address}`.toLocaleLowerCase().includes(q));}); readonly selectedBranch=computed(()=>this.dashboard()?.selectedBranchId??'');
  readonly actionCodes:PortalAction[]=['read','create','update','delete'];
  readonly isOwner=computed(()=>this.auth.profile()?.roles.some(role=>role.role==='owner') ?? false);
  readonly canInviteStaff=computed(()=>this.isOwner() || Object.values(this.auth.profile()?.branchPermissions ?? {}).some(actions=>actions.includes('create')));
  readonly canEditStaff=computed(()=>this.isOwner() || Object.values(this.auth.profile()?.branchPermissions ?? {}).some(actions=>actions.includes('update')));
  readonly assignableRoles=computed(()=>this.isOwner()?this.roles:this.roles.filter(role=>role!=='branch_admin'));
  readonly portalRole=computed(()=>this.isOwner()?this.t().owner:this.t().branchAdmin);
  readonly actionLabels=computed<Record<PortalAction,string>>(()=>({
    read:{es:'Consultar',en:'View',fr:'Consulter',ht:'Gade',pt:'Consultar',it:'Consultare'}[this.i18n.locale()],
    create:{es:'Crear',en:'Create',fr:'Créer',ht:'Kreye',pt:'Criar',it:'Creare'}[this.i18n.locale()],
    update:{es:'Editar',en:'Edit',fr:'Modifier',ht:'Modifye',pt:'Editar',it:'Modificare'}[this.i18n.locale()],
    delete:{es:'Eliminar',en:'Delete',fr:'Supprimer',ht:'Efase',pt:'Excluir',it:'Eliminare'}[this.i18n.locale()],
  }));
  private readonly route = inject(ActivatedRoute);
  ionViewDidEnter(): void {
    this.mobileNav.set(false);
    this.scrollToSection();
  }
  private scrollToSection(): void {
    const id = this.route.snapshot.fragment;
    if (id && ['company','branches','team'].includes(id)) {
      requestAnimationFrame(() => document.getElementById(id)?.scrollIntoView());
    }
  }
  constructor(){
    addIcons({ homeOutline, businessOutline, locationOutline, personOutline, restaurantOutline, qrCodeOutline, bagHandleOutline, barChartOutline, settingsOutline });
    this.load();
  }
  load(branchId?:string):void{this.loading.set(true);this.api.ownerDashboard(branchId).subscribe({next:d=>{if (!this.dashboard()) this.scrollToSection();this.dashboard.set(d);this.loading.set(false);this.error.set('');},error:()=>{this.loading.set(false);this.error.set(this.t().error);}});}
  setBranch(id:string):void{const profile=this.auth.profile();if(id&&profile?.activeBranchId!==id){this.auth.switchBranch(id).subscribe({next:()=>this.load(id),error:()=>this.error.set(this.t().error)});}else this.load(id||undefined);}
  openCompany():void{const c=this.dashboard()?.company;if(c)Object.assign(this.companyForm,{name:c.name,category:c.category??'',rut:c.rut??'',phone:c.phone??'',contactEmail:c.contactEmail??'',address:c.address??'',city:c.city??''});this.modal.set('company');}
  saveCompany():void{this.run(this.api.updateOwnerCompany(this.companyForm),()=>{this.notice.set(this.t().companySaved);this.modal.set(null);this.load(this.selectedBranch());});}
  openBranch(branch?:OwnerBranch):void{Object.assign(this.branchForm,branch?{id:branch.id,name:branch.name,city:branch.city,address:branch.address,capacity:branch.capacity,currency:branch.currency,timeZone:branch.timeZone,status:branch.status,paymentMethods:[...branch.paymentMethods],stations:branch.stations.map(x=>({...x}))}:{id:'',name:'',city:'',address:'',capacity:null,currency:'CLP',timeZone:'America/Santiago',status:'active',paymentMethods:[],stations:[]});this.modal.set('branch');}
  saveBranch():void{const f=this.branchForm;this.busy.set(true);const request=f.id?this.api.updateOwnerBranch(f.id,{name:f.name,city:f.city,address:f.address,capacity:f.capacity,currency:f.currency,timeZone:f.timeZone,status:f.status,paymentMethods:f.paymentMethods,stations:f.stations}):this.api.createOwnerBranch({name:f.name,city:f.city,address:f.address,capacity:f.capacity,currency:f.currency,timeZone:f.timeZone});request.subscribe({next:r=>{if(!f.id&&(f.paymentMethods.length||f.stations.length)){const id=r.branch.id;this.api.updateOwnerBranch(id,{paymentMethods:f.paymentMethods,stations:f.stations}).subscribe({next:()=>this.finishBranch(),error:()=>this.finishBranch()});}else this.finishBranch();},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
  private finishBranch():void{this.busy.set(false);this.modal.set(null);this.notice.set(this.t().branchSaved);this.load(this.selectedBranch());}
  togglePayment(code:string,event:Event):void{const on=(event.target as HTMLInputElement).checked;this.branchForm.paymentMethods=on?[...new Set([...this.branchForm.paymentMethods,code])]:this.branchForm.paymentMethods.filter(x=>x!==code);}
  toggleStation(kind:'kitchen'|'bar',event:Event):void{const on=(event.target as HTMLInputElement).checked;const name=kind==='kitchen'?this.t().kitchen:this.t().bar;this.branchForm.stations=on?[...this.branchForm.stations,{name,kind,active:true}]:this.branchForm.stations.filter(x=>x.kind!==kind);}
  confirmBranchStatus(branch:OwnerBranch):void{this.branchStatusTarget.set(branch);this.modal.set('branch-status');}
  saveBranchStatus():void{const b=this.branchStatusTarget();if(!b)return;this.busy.set(true);this.api.updateOwnerBranch(b.id,{status:b.status==='active'?'inactive':'active'}).subscribe({next:()=>{this.busy.set(false);this.modal.set(null);this.load(this.selectedBranch());},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
  openInvite():void{
    this.inviteForm.email='';
    this.assignmentForm.assignments=[];
    this.invitationLink.set('');
    this.modal.set('invite');
  }
  sendInvite():void{this.busy.set(true);this.api.createOwnerInvitation({email:this.inviteForm.email,assignments:this.assignmentForm.assignments}).subscribe({next:r=>{this.busy.set(false);this.notice.set(this.t().inviteCreated);if(r.invitation.token)this.invitationLink.set(`${location.origin}/invite/${r.invitation.token}`);this.load(this.selectedBranch());},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
  revokeInvite(id:string):void{this.api.revokeOwnerInvitation(id).subscribe({next:()=>this.load(this.selectedBranch()),error:()=>this.error.set(this.t().error)});}
  copyInvite():void{void navigator.clipboard?.writeText(this.invitationLink()).then(()=>this.copied.set(true));}
  editStaff(person:OwnerDashboard['staff'][number]):void{
    this.assignmentForm.userId=person.user.id;
    const active=new Set(this.branches().filter(b=>b.status==='active').map(b=>b.id));
    this.assignmentForm.assignments=person.assignments.filter(a=>active.has(a.branchId))
      .map(a=>({branchId:a.branchId,role:a.role,actions:[...(a.actions??['read'])]}));
    this.modal.set('staff');
  }
  toggleAssignment(branchId:string,role:OwnerStaffRole,event:Event):void{const key=`${branchId}|${role}`;const has=this.assignmentForm.assignments.some(a=>`${a.branchId}|${a.role}`===key);this.assignmentForm.assignments=has?this.assignmentForm.assignments.filter(a=>`${a.branchId}|${a.role}`!==key):[...this.assignmentForm.assignments,{branchId,role,actions:['read']}];}
  hasAssignment(branchId:string,role:OwnerStaffRole):boolean{return this.assignmentForm.assignments.some(a=>a.branchId===branchId&&a.role===role);}
  hasAction(branchId:string,role:OwnerStaffRole,action:PortalAction):boolean{return this.assignmentForm.assignments.find(a=>a.branchId===branchId&&a.role===role)?.actions.includes(action) ?? false;}
  toggleAction(branchId:string,role:OwnerStaffRole,action:PortalAction):void{this.assignmentForm.assignments=this.assignmentForm.assignments.map(a=>a.branchId===branchId&&a.role===role?{...a,actions:a.actions.includes(action)?a.actions.filter(value=>value!==action):[...a.actions,action]}:a);}
  canBranchAction(action:PortalAction):boolean{const profile=this.auth.profile();if(profile?.roles.some(role=>role.role==='owner'))return true;const branchId=this.selectedBranch()||profile?.activeBranchId||'';return Boolean(profile?.branchPermissions?.[branchId]?.includes(action));}
  canAccessOperations(area:'waiter'|'kitchen'|'bar'):boolean{
    return this.auth.operatingBranches(area).some(b=>!this.selectedBranch()||b.id===this.selectedBranch());
  }
  saveAssignments():void{this.busy.set(true);this.api.updateOwnerStaffAssignments(this.assignmentForm.userId,this.assignmentForm.assignments).subscribe({next:()=>{this.busy.set(false);this.modal.set(null);this.load(this.selectedBranch());},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
  confirmStaffStatus(person:OwnerDashboard['staff'][number]):void{this.staffStatusTarget.set({id:person.user.id,name:person.user.displayName,status:person.user.status});this.modal.set('staff-status');}
  saveStaffStatus():void{const p=this.staffStatusTarget();if(!p)return;this.busy.set(true);this.api.updateOwnerStaffStatus(p.id,p.status==='active'?'disabled':'active').subscribe({next:()=>{this.busy.set(false);this.modal.set(null);this.load(this.selectedBranch());},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
  roleName(role:OwnerStaffRole):string{const t=this.t();return role==='branch_admin'?t.branchAdmin:role==='waiter'?t.waiter:role==='kitchen'?t.kitchen:t.bar;}
  branchNames(person:OwnerDashboard['staff'][number]):string{return person.assignments.map(a=>this.branches().find(b=>b.id===a.branchId)?.name).filter(Boolean).filter((n,i,a)=>a.indexOf(n)===i).join(', ');}
  initials(name:string):string{return name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase();}
  branchStatus(status:OwnerBranchStatus):string{return status==='active'?this.t().active:status==='maintenance'?this.t().maintenance:this.t().inactive;}
  setLocale(value:string):void{this.i18n.setLocale(value as keyof typeof locales);}
  logout():void{this.auth.logout().subscribe(()=>void this.router.navigateByUrl('/',{replaceUrl:true}));}
  dismiss():void{this.modal.set(null);}
  private run<T>(request:import('rxjs').Observable<T>,done:()=>void):void{this.busy.set(true);request.subscribe({next:()=>{this.busy.set(false);done();},error:()=>{this.busy.set(false);this.error.set(this.t().error);}});}
}
