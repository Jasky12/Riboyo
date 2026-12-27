import { Router } from "express";
import { TableManagementService } from "../application/table-management.service.ts";
import { readCookie, SESSION_COOKIE } from "./cookies.ts";

export function createPublicTableRouter(service: TableManagementService) {
  const r = Router(),
    limits = new Map<string, { until: number; count: number }>();
  r.all(["/public/tables/:qr/visit","/public/tables/:qr/menu"], (q, s) => {
    const now = Date.now(),
      ip = q.ip ?? "local";
    for (const [k, v] of limits) if (v.until <= now) limits.delete(k);
    const limit = limits.get(ip) ?? { until: now + 60000, count: 0 };
    limits.set(ip, limit);
    if (++limit.count > 90) return s.sendStatus(429);
    if (typeof q.params.qr !== "string") return s.sendStatus(404);
    if (/\/menu\/?$/i.test(q.path)) {
      if (q.method !== "GET") return s.sendStatus(405);
      return s.set("Cache-Control","no-store").json(service.publicMenu(q.params.qr));
    }
    if (!["POST", "GET"].includes(q.method)) return s.sendStatus(405);
    const path = `/api/public/tables/${encodeURIComponent(q.params.qr)}`;
    const { session, ...data } = service.guest(
      q.params.qr,
      readCookie(q, "rb_guest"),
      q.method === "POST", q.body?.name,
    );
    if (session)
      s.cookie("rb_guest", session, {
        path,
        httpOnly: true,
        sameSite: "strict",
        secure: q.secure,
        maxAge: 1800000,
      });
    return s.set("Cache-Control", "no-store").json(data);
  });
  return r;
}
export function createTableRouter(service: TableManagementService): Router {
  const r = Router();
  r.patch("/owner/tables/sectors/:id", (q, s) =>
    s.json(
      service.createSector(readCookie(q, SESSION_COOKIE), q.body, q.params.id),
    ),
  );
  for (const sector of [true, false])
    r.delete(
      sector ? "/owner/tables/sectors/:id" : "/owner/tables/:id",
      (q, s) => {
        service.remove(readCookie(q, SESSION_COOKIE), q.params.id, sector);
        s.sendStatus(204);
      },
    );
  r.get("/owner/tables", (q, s) =>
    s.json(
      service.dashboard(
        readCookie(q, SESSION_COOKIE),
        typeof q.query["branchId"] === "string"
          ? q.query["branchId"]
          : undefined,
      ),
    ),
  );
  r.post("/owner/tables/sectors", (q, s) =>
    s
      .status(201)
      .json({
        sector: service.createSector(readCookie(q, SESSION_COOKIE), q.body),
      }),
  );
  r.post("/owner/tables", (q, s) =>
    s
      .status(201)
      .json({
        table: service.createTable(readCookie(q, SESSION_COOKIE), q.body),
      }),
  );
  r.patch("/owner/tables/:id", (q, s) =>
    s.json({
      table: service.updateTable(
        readCookie(q, SESSION_COOKIE),
        q.params["id"],
        q.body,
      ),
    }),
  );
  r.post("/owner/tables/:id/qr/revoke", (q, s) =>
    s.json({
      table: service.revokeQr(readCookie(q, SESSION_COOKIE), q.params["id"]),
    }),
  );
  r.post("/owner/tables/:id/visits", (q, s) =>
    s
      .status(201)
      .json({
        visit: service.startVisit(
          readCookie(q, SESSION_COOKIE),
          q.params["id"],
        ),
      }),
  );
  r.delete("/owner/tables/:id/visits", (q, s) => {
    service.endVisit(readCookie(q, SESSION_COOKIE), q.params["id"]);
    s.status(204).send();
  });
  return r;
}
