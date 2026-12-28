import { identify, ledger, checkClose, account } from './accounts.ts';
import { randomBytes } from "node:crypto";
import { MenuManagementService } from "./menu-management.service.ts";
import { AuthService } from "./auth.service.ts";
import { AppError } from "../domain/errors.ts";
import type {
  DiningSector,
  DiningTable,
  DiningVisit,
} from "../domain/models.ts";
import type { OperationalRepository } from "../repositories/operational.repository.ts";
import { assertRecord, requiredText } from "../domain/validation.ts";

type Session = string | undefined;
const invalid = () => new AppError("INVALID_FIELD", 400, "Invalid table data");
const missing = () => new AppError("RESOURCE_NOT_FOUND", 404, "Unavailable");
const conflict = () => new AppError("CONFLICT", 409, "Conflict");
const key = (s: string) =>
  s.normalize("NFKC").replace(/\s+/g, " ").trim().toLowerCase();
export class TableManagementService {
  private auth: AuthService;
  private store: OperationalRepository;
  private guests = new Map<
    string,
    { qr: string; visit: string; until: number; dinerId?:string }
  >();
  private sessionResolver?: (qr: string, session: string) => Promise<{ diner_id: string; visit_id: string; expires_at: string } | null>;
  constructor(auth: AuthService, store: OperationalRepository) {
    this.auth = auth;
    this.store = store;
  }
  setSessionResolver(resolver: (qr: string, session: string) => Promise<{ diner_id: string; visit_id: string; expires_at: string } | null>) {
    this.sessionResolver = resolver;
  }
  private scope(
    token: Session,
    id: unknown,
    action: "read" | "update" | "create" | "delete",
  ) {
    const c = this.auth.requireContext(token);
    const b = this.auth
      .branchesForContext(c)
      .find(
        (b) =>
          b.id ===
          (id ??
            c.session.activeBranchId ??
            (this.auth.branchesForContext(c).length === 1 ? this.auth.branchesForContext(c)[0]?.id : null)),
      );
    if (
      !b ||
      !c.user.companyId ||
      b.companyId !== c.user.companyId ||
      (!c.roleCodes.includes("owner") &&
        !c.roles.some((r) => r.branchId === b.id && r.role === "branch_admin"))
    )
      throw new AppError("AUTH_FORBIDDEN", 403, "Denied");
    this.auth.requireBranchAction(c, b.id, "read");
    this.auth.requireBranchAction(c, b.id, action);
    return b;
  }
  private staff(company: string, branch: string) {
    return this.store
      .listUsers()
      .filter(
        (u) =>
          u.status === "active" &&
          u.companyId === company &&
          this.store
            .getRoleAssignmentsForUser(u.id)
            .some(
              (r) =>
                r.role === "owner" ||
                (r.branchId === branch &&
                  ["branch_admin", "waiter"].includes(r.role)),
            ),
      )
      .map(({ id, displayName }) => ({ id, displayName }));
  }
  private sync(t: DiningTable) {
    const v = this.store
      .listVisits(t.companyId, t.branchId)
      .find(
        (v) => v.id === t.activeVisitId && v.tableId === t.id && !v.endedAt,
      );
    if (v && Date.parse(v.expiresAt) <= Date.now()) {
      const bill=account(this.store,t);
      if(bill.active||bill.due||bill.request){
        this.store.updateVisit(v.id,{expiresAt:new Date(Date.now()+1800000).toISOString()});
        return t;
      }
      this.store.updateVisit(v.id, { endedAt: v.expiresAt });
    }
    const active = v && Date.parse(v.expiresAt) > Date.now() ? v : null;
    const assignedUserId =
      active &&
      t.assignedUserId &&
      this.staff(t.companyId, t.branchId).some((x) => x.id === t.assignedUserId)
        ? t.assignedUserId
        : null;
    const status = !active
      ? "free"
      : assignedUserId
        ? "occupied_assigned"
        : "occupied_unassigned";
    if (
      t.status !== status ||
      t.assignedUserId !== assignedUserId ||
      t.activeVisitId !== (active?.id ?? null)
    )
      return this.store.updateTable(t.id, {
        status,
        assignedUserId,
        activeVisitId: active?.id ?? null,
      });
    return t;
  }
  private table(
    token: Session,
    id: string,
    action: "update" | "delete" = "update",
  ) {
    const t = this.store.getTable(id);
    if (!t) throw missing();
    const b = this.scope(token, t.branchId, action);
    if (t.companyId !== b.companyId) throw missing();
    return this.sync(t);
  }
  dashboard(token: Session, id?: string) {
    const branch = this.scope(token, id, "read"),
      c = branch.companyId,
      b = branch.id;
    const tables = this.store.listTables(c, b).map((t) => this.sync(t));
    const visits = this.store
      .listVisits(c, b)
      .filter((v) => !v.endedAt)
      .map(({ id, tableId, startedAt, expiresAt }) => ({
        id,
        tableId,
        startedAt,
        expiresAt,
      }));
    return {
      branch,
      company: this.store.getCompany(c)?.name,
      staff: this.staff(c, b),
      sectors: this.store.listSectors(c, b),
      tables,
      visits,
      summary: {
        total: tables.length,
        free: tables.filter((t) => t.status === "free").length,
        assigned: tables.filter((t) => t.assignedUserId).length,
        unassigned: tables.filter((t) => t.status === "occupied_unassigned")
          .length,
      },
    };
  }
  createSector(token: Session, input: unknown, id?: string) {
    assertRecord(input);
    const sector = id ? this.store.getSector(id) : undefined;
    if (id && !sector) throw missing();
    const b = this.scope(
      token,
      sector?.branchId ?? input["branchId"],
      id ? "update" : "create",
    );
    const name = requiredText(input["name"], "name", 80);
    if (
      this.store
        .listSectors(b.companyId, b.id)
        .some((x) => x.id !== id && key(x.name) === key(name))
    )
      throw conflict();
    return id
      ? this.store.renameSector(id, name)
      : this.store.createSector({
          name,
          companyId: b.companyId,
          branchId: b.id,
        });
  }
  remove(token: Session, id: string, sector = false) {
    if (sector) {
      const s = this.store.getSector(id);
      if (!s) throw missing();
      this.scope(token, s.branchId, "delete");
      if (
        this.store
          .listTables(s.companyId, s.branchId)
          .some((t) => t.sectorId === id)
      )
        throw conflict();
      this.store.deleteSector(id);
    } else {
      if (this.table(token, id, "delete").activeVisitId) throw conflict();
      this.store.deleteTable(id);
    }
  }
  private fields(
    company: string,
    branch: string,
    input: Record<string, unknown>,
    id?: string,
  ) {
    const name = requiredText(input["name"], "name", 80),
      sectorId = requiredText(input["sectorId"], "sectorId", 100),
      capacity = input["capacity"];
    if (
      typeof capacity !== "number" ||
      !Number.isInteger(capacity) ||
      capacity < 1 ||
      capacity > 99
    )
      throw invalid();
    if (!this.store.listSectors(company, branch).some((s) => s.id === sectorId))
      throw missing();
    if (
      this.store
        .listTables(company, branch)
        .some((t) => t.id !== id && key(t.name) === key(name))
    )
      throw conflict();
    return { name, sectorId, capacity };
  }
  createTable(token: Session, input: unknown) {
    assertRecord(input);
    const b = this.scope(token, input["branchId"], "create");
    return this.store.createTable({
      ...this.fields(b.companyId, b.id, input),
      companyId: b.companyId,
      branchId: b.id,
      status: "free",
      activeVisitId: null,
      assignedUserId: null,
      qrToken: this.newQr(),
      qrRevokedAt: null,
    });
  }
  updateTable(token: Session, id: string, input: unknown) {
    assertRecord(input);
    const t = this.table(token, id);
    if (
      Object.keys(input).some(
        (k) => !["name", "capacity", "sectorId", "assignedUserId"].includes(k),
      )
    )
      throw invalid();
    let assignedUserId = t.assignedUserId;
    if ("assignedUserId" in input) {
      const a = input["assignedUserId"];
      if (
        !t.activeVisitId ||
        (a !== null &&
          (typeof a !== "string" ||
            !this.staff(t.companyId, t.branchId).some((u) => u.id === a)))
      )
        throw invalid();
      assignedUserId = a;
    }
    return this.store.updateTable(id, {
      ...this.fields(t.companyId, t.branchId, { ...t, ...input }, id),
      assignedUserId,
      status: assignedUserId
        ? "occupied_assigned"
        : t.activeVisitId
          ? "occupied_unassigned"
          : "free",
    });
  }
  private newQr() {
    return randomBytes(24).toString("base64url");
  }
  revokeQr(token: Session, id: string) {
    this.table(token, id);
    return this.store.updateTable(id, {
      qrToken: this.newQr(),
      qrRevokedAt: new Date().toISOString(),
    });
  }
  startVisit(token: Session, id: string) {
    const t = this.table(token, id);
    if (
      t.activeVisitId ||
      this.store.getBranch(t.branchId)?.status !== "active"
    )
      throw conflict();
    const now = Date.now();
    const visit = this.store.createVisit({
      companyId: t.companyId,
      branchId: t.branchId,
      tableId: id,
      token: this.newQr(),
      startedAt: new Date(now).toISOString(),
      expiresAt: new Date(now + 7200000).toISOString(),
      endedAt: null,
    });
    this.store.updateTable(id, {
      activeVisitId: visit.id,
      status: "occupied_unassigned",
    });
    return visit;
  }
  endVisit(token: Session, id: string) {
    const t = this.table(token, id);
    if (!t.activeVisitId) throw conflict();
    checkClose(this.store,t);
    this.store.updateVisit(t.activeVisitId, {
      endedAt: new Date().toISOString(),
    });
    this.sync(t);
  }
  async publicMenu(qr: string, now = new Date()) {
    const info = await this.guestPersistent(qr);
    const table = this.store.findTableByQr(qr)!;
    const {companyId,branchId} = table;
    const menus = this.store.listMenusForBranch(companyId,branchId);
    const catalog = MenuManagementService.visible({
      branch:this.store.getBranch(branchId)!, menus,
      categories:this.store.listCategoriesForBranch(companyId,branchId),
      products:this.store.listProductsForBranch(companyId,branchId)
    }, now);
    const products = menus.length && !catalog.menus.length ? [] : catalog.products.map(
      ({id,categoryId,name,description,imageUrl,price,currency,translations,allergens,modifiers}) =>
        ({id,categoryId,name,description,imageUrl,price,currency,translations,allergens,modifiers})
    );
    return {company:info.company,branch:info.branch,table:info.table,
      subtitle:catalog.menus[0]?.description,products,
      categories:catalog.categories.filter(c=>products.some(p=>p.categoryId===c.id))
        .sort((a,b)=>a.sortOrder-b.sortOrder).map(({id,name})=>({id,name}))};
  }
  guest(qr: string, session?: string, join = false,name?:unknown) {
    const raw = this.store.findTableByQr(qr);
    if (!raw) throw missing();
    const company = this.store.getCompany(raw.companyId), branch = this.store.getBranch(raw.branchId);
    if (company?.status !== 'active' || branch?.status !== 'active' || branch.companyId !== company.id) throw missing();
    const t = this.sync(raw), now = Date.now();
    for (const [k, v] of this.guests) if (v.until <= now) this.guests.delete(k);
    const g = session ? this.guests.get(session) : undefined;
    const info = { company: company.name, branch: branch.name, table: t.name };
    if (g && g.qr === qr && g.visit === t.activeVisitId) {
      if (join && name !== undefined && !g.dinerId) g.dinerId = identify(this.store, g.visit, name);
      return { ...info, until: g.until, session, dinerId: g.dinerId, name: g.dinerId ? ledger(this.store, g.visit).names.get(g.dinerId) : undefined };
    }
    if (!join) return { ...info, until: null, session: undefined };
    if (!t.activeVisitId) throw conflict();
    const until = Math.min(now + 1800000, Date.parse(this.store.listVisits(t.companyId, t.branchId).find(v => v.id === t.activeVisitId)!.expiresAt));
    session = this.newQr();
    const dinerId = name === undefined ? undefined : identify(this.store, t.activeVisitId, name);
    if (dinerId) ledger(this.store, t.activeVisitId).tokens.set(dinerId, session);
    this.guests.set(session, { qr, visit: t.activeVisitId, until, dinerId });
    return { ...info, until, session, dinerId, name: dinerId ? ledger(this.store, t.activeVisitId).names.get(dinerId) : undefined };
  }
  async guestPersistent(qr: string, session?: string, join = false,name?:unknown) {
    const raw = this.store.findTableByQr(qr);
    if (!raw) throw missing();
    const company = this.store.getCompany(raw.companyId),
      branch = this.store.getBranch(raw.branchId);
    if (
      company?.status !== "active" ||
      branch?.status !== "active" ||
      branch.companyId !== company.id
    )
      throw missing();
    const t = this.sync(raw),
      now = Date.now();
    if (!this.sessionResolver)
      for (const [k, v] of this.guests) if (v.until <= now) this.guests.delete(k);
    const persisted = session && this.sessionResolver ? await this.sessionResolver(qr, session) : null;
    const g = !this.sessionResolver && session ? this.guests.get(session) : undefined;
    const info = { company: company.name, branch: branch.name, table: t.name };
    if (persisted) {
      const until = Math.min(now + 1800000, Date.parse(persisted.expires_at));
      const book = ledger(this.store, persisted.visit_id);
      const nickname = book.names.get(persisted.diner_id);
      return { ...info, until, session, dinerId: persisted.diner_id, name: nickname };
    }
    if (!this.sessionResolver && g && g.qr === qr && g.visit === t.activeVisitId){
      if(join&&name!==undefined&&!g.dinerId)g.dinerId=identify(this.store,g.visit,name);
      return {...info,until:g.until,session,dinerId:g.dinerId,name:g.dinerId?ledger(this.store,g.visit).names.get(g.dinerId):undefined};
    }
    if (!join) return { ...info, until: null, session: undefined };
    if (!t.activeVisitId) throw conflict();
    const v = this.store
      .listVisits(t.companyId, t.branchId)
      .find((v) => v.id === t.activeVisitId)!;
    const until = Math.min(now + 1800000, Date.parse(v.expiresAt));
    session = this.newQr();
    const dinerId=name===undefined?undefined:identify(this.store,v.id,name);
    if (dinerId) ledger(this.store, v.id).tokens.set(dinerId, session);
    if (!this.sessionResolver) this.guests.set(session, { qr, visit: v.id, until,dinerId });
    return { ...info, until, session,dinerId,name:dinerId?ledger(this.store,v.id).names.get(dinerId):undefined };
  }
  async serviceCallContext(qr: string, session: string | undefined) {
    const info = await this.guestPersistent(qr, session);
    const table = this.store.findTableByQr(qr);
    if (!table?.activeVisitId || !session || !info.until) throw missing();
    return { companyId: table.companyId, branchId: table.branchId, tableId: table.id, visitId: table.activeVisitId };
  }
}
