import { randomUUID } from "node:crypto";
import type { OperationalRepository } from "../repositories/operational.repository.ts";
import type { DiningTable } from "../domain/models.ts";
import { AppError } from "../domain/errors.ts";

type RequestBill = {
  id: string;
  by: string;
  mode: string;
  method: string;
  shares: number[];
};
type Payment = {
  idempotencyKey: string;
  amount: number;
  allocations: Record<string, number>;
  at: string;
  waiter: string;
};
export type Ledger = {
  names: Map<string, string>;
  tokens: Map<string, string>;
  payments: Payment[];
  request: RequestBill | null;
  sequence: number;
};
function conflict(): never {
  throw new AppError("CONFLICT", 409, "Invalid or stale bill");
}
export function ledger(store: OperationalRepository, visit: string): Ledger {
  let book = store.accounts.get(visit);
  if (!book) {
    book = { names: new Map(), tokens: new Map(), payments: [], request: null, sequence: 0 };
    store.accounts.set(visit, book);
  }
  return book;
}
export function identify(store: OperationalRepository, visit: string, name: unknown) {
  if (
    typeof name !== "string" ||
    !name.trim() ||
    name.length > 40 ||
    /[\x00-\x1f]/.test(name)
  )
    conflict();
  const id = randomUUID();
  ledger(store, visit).names.set(id, name.trim());
  return id;
}
export function account(store: OperationalRepository, t: DiningTable) {
  const visit = t.activeVisitId;
  if (!visit) conflict();
  const book = ledger(store, visit);
  const orders = store
    .listOrders(t.companyId, t.branchId)
    .filter((o) => o.tableId === t.id && o.visitId === visit);
  const names = new Map(book.names);
  if (orders.some((o) => !o.dinerId)) names.set("table", "");
  const people = Array.from(names, ([id, name]) => {
    const items = orders.filter((o) => (o.dinerId ?? "table") === id);
    const total = items.reduce(
      (n, o) =>
        n +
        (["CONFIRMED", "PREPARING", "READY", "DELIVERED"].includes(o.status)
          ? o.total
          : 0),
      0,
    );
    const paid = book.payments.reduce(
      (n, p) => n + (p.allocations[id] ?? 0),
      0,
    );
    return {
      id,
      name,
      total,
      paid,
      due: total - paid,
      orders: items.map((o) => ({
        id: o.id,
        total: o.total,
        status: o.status,
        lines: o.lines.map((l) => ({
          name: l.name,
          quantity: l.quantity,
          subtotal: l.subtotal,
        })),
      })),
    };
  });
  const total = people.reduce((n, p) => n + p.total, 0),
    paid = people.reduce((n, p) => n + p.paid, 0);
  const active = orders.some(
    (o) => !["REJECTED", "DELIVERED"].includes(o.status),
  );
  const version = [
    visit,
    JSON.stringify(book.request),
    JSON.stringify(book.payments.map(({ amount, allocations, at }) => ({ amount, allocations, at }))),
    people.length,
    orders.length,
    total,
    active,
  ].join(":");
  return {
    version,
    table: t.name,
    tableId: t.id,
    currency: store.getBranch(t.branchId)?.currency ?? "CLP",
    people,
    total,
    paid,
    due: total - paid,
    active,
    request: book.request,
  };
}
export function checkClose(store: OperationalRepository, t: DiningTable) {
  const a = account(store, t);
  if (a.due || a.active || a.request) conflict();
}
export function transact(
  store: OperationalRepository,
  t: DiningTable,
  input: unknown,
  actor: string,
  staff: boolean,
) {
  const a = account(store, t),
    book = ledger(store, t.activeVisitId!);
  if (!input || typeof input !== "object") conflict();
  const { action, version, mode, method, count, amount, target } =
    input as Record<string, unknown>;
  if (version !== a.version) conflict();
  const person = a.people.find((p) => p.id === actor);
  if (!staff && !person) conflict();
  if (!staff && (action === "quote" || action === "request")) {
    if (
      book.request ||
      !a.due ||
      (mode !== "mine" && mode !== "equal" && mode !== "all")
    )
      conflict();
    const n = mode === "equal" ? Number(count) : 1;
    const sum = mode === "mine" ? person!.due : a.due;
    if (
      !Number.isSafeInteger(sum) ||
      !sum ||
      !Number.isInteger(n) ||
      n < 1 ||
      n > 100 ||
      n > sum ||
      (mode === "equal" && n < 2)
    )
      conflict();
    const shares = Array.from(
      { length: n },
      (_, i) => Math.floor(sum / n) + Number(i < sum % n),
    );
    if (action === "quote") return { ...a, shares };
    if (method !== "cash" && method !== "card" && method !== "transfer")
      conflict();
    book.request = { id: randomUUID(), by: actor, mode, method, shares };
  } else if (staff && action === "adjust" && book.request?.mode === "equal") {
    if (
      typeof count !== "number" ||
      !Number.isInteger(count) ||
      count < 2 ||
      count > 100 ||
      count > a.due
    )
      conflict();
    book.request.shares = Array.from(
      { length: count },
      (_, i) => Math.floor(a.due / count) + Number(i < a.due % count),
    );
  } else if (staff && action === "cancel" && book.request) {
    book.request = null;
  } else if (staff && action === "pay") {
    if (
      typeof amount !== "number" ||
      !Number.isSafeInteger(amount) ||
      amount <= 0 ||
      amount > a.due
    )
      conflict();
    const req = book.request;
    if (req?.mode === "mine" && target && target !== req.by) conflict();
    const who = target || (req?.mode === "mine" ? req.by : null);
    const rows = who ? a.people.filter((p) => p.id === who) : a.people;
    const allocations: Record<string, number> = {};
    let left = amount;
    for (const row of rows) {
      const value = Math.min(left, row.due);
      if (value) allocations[row.id] = value;
      left -= value;
    }
    if (left) conflict();
    book.payments.push({
      idempotencyKey: [t.activeVisitId, version, actor, amount, target ?? ""].join(":"),
      amount,
      allocations,
      at: new Date().toISOString(),
      waiter: actor,
    });
    book.request = null;
  } else if (
    staff &&
    action === "close" &&
    input &&
    (input as { confirm?: unknown }).confirm === true
  ) {
    checkClose(store, t);
    store.updateVisit(t.activeVisitId!, { endedAt: new Date().toISOString() });
    store.updateTable(t.id, {
      activeVisitId: null,
      assignedUserId: null,
      status: "free",
    });
    return { closed: true };
  } else conflict();
  book.sequence++;
  return account(store, t);
}
