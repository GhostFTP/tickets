import { hashPassword } from "better-auth/crypto";
import type { ClientBase } from "pg";
import { addWorkingSeconds, type Schedule } from "@/modules/sla/calendar";
import { advanceClock, startClock, type Clock } from "@/modules/sla/clock";
import type { Priority, Status } from "@/modules/tickets/rules";

type Person = { key: string; name: string; role: "admin" | "agent" | "requester"; manages?: string[]; attends?: string[] };

const PEOPLE: Person[] = [
  { key: "admin", name: "Andrea Admin", role: "admin" },
  { key: "ti", name: "Tomás Responsable de IT", role: "agent", manages: ["IT Support"] },
  { key: "agente1", name: "Irene Agente", role: "agent", attends: ["IT Support"] },
  { key: "agente2", name: "Óscar Agente", role: "agent", attends: ["IT Support", "Mantenimiento"] },
  { key: "servicios", name: "Marta Responsable de Servicios", role: "agent", manages: ["Mantenimiento", "Compras"] },
  { key: "rh", name: "Raúl Responsable de RH", role: "agent", manages: ["Recursos Humanos"] },
  { key: "solicitante1", name: "Sofía Solicitante", role: "requester" },
  { key: "solicitante2", name: "Saúl Solicitante", role: "requester" },
];

const TITLES: Record<string, string[]> = {
  "IT Support": ["La laptop no enciende", "No puedo entrar al correo", "Instalar Excel", "La VPN se desconecta", "Pantalla parpadea"],
  Mantenimiento: ["Fuga en el baño", "Foco fundido en recepción", "Aire acondicionado sin enfriar", "Silla rota"],
  "Recursos Humanos": ["Constancia laboral", "Duda sobre vacaciones"],
  Compras: ["Monitor para diseño", "Papelería del mes", "Mouse inalámbrico"],
};
const PRIORITY_MIX: Priority[] = ["low", "normal", "normal", "normal", "high", "high", "urgent"];

/** Azar repetible: los mismos datos en cada ejecución. */
function randomFrom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Crea una empresa de ejemplo con todos los roles y tickets de los últimos 90 días.
 * Si ya existe, solo cambia la contraseña de sus cuentas. Requiere el rol dueño de las tablas.
 */
export async function createDemoCompany(
  db: ClientBase,
  company: { name: string; slug: string; password: string; tickets: number; seed: number },
  now = new Date(),
): Promise<{ created: boolean; emails: string[] }> {
  const { slug } = company;
  const random = randomFrom(company.seed);
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  const emailOf = (p: Person) => `${p.key}@${slug}.test`;
  const emails = PEOPLE.map(emailOf);
  const hash = await hashPassword(company.password);

  await db.query("begin");
  try {
    const existing = await db.query("select 1 from organizations where slug = $1", [slug]);
    if (existing.rowCount) {
      await db.query(
        `update accounts a set password = $1, updated_at = now() from users u
         where u.id = a.user_id and a.provider_id = 'credential' and u.email = any($2)`,
        [hash, emails],
      );
      await db.query("commit");
      return { created: false, emails };
    }

    const org: string = (
      await db.query("insert into organizations (name, slug) values ($1, $2) returning id", [company.name, slug])
    ).rows[0].id;
    const ids = new Map<string, string>();
    const team = new Map<string, string[]>();
    const { rows: categories } = await db.query<{ id: string; area_id: string; area: string; requires_approval: boolean }>(
      `select c.id, c.area_id, a.name as area, c.requires_approval from categories c join areas a on a.id = c.area_id
       where c.organization_id = $1 order by a.name, c.name`,
      [org],
    );
    for (const person of PEOPLE) {
      const { rows } = await db.query("insert into users (name, email) values ($1, $2) returning id", [person.name, emailOf(person)]);
      const id: string = rows[0].id;
      ids.set(person.key, id);
      await db.query(
        "insert into accounts (user_id, account_id, provider_id, password) values ($1::uuid, $1::uuid::text, 'credential', $2)",
        [id, hash],
      );
      await db.query("insert into memberships (organization_id, user_id, role) values ($1, $2, $3)", [org, id, person.role]);
      for (const area of [...(person.manages ?? []), ...(person.attends ?? [])]) {
        await db.query(
          "insert into area_members (organization_id, area_id, user_id, is_manager) values ($1, $2, $3, $4)",
          [org, categories.find((c) => c.area === area)!.area_id, id, person.manages?.includes(area) ?? false],
        );
        team.set(area, [...(team.get(area) ?? []), id]);
      }
    }

    const { rows: [settings] } = await db.query("select * from sla_settings where organization_id = $1", [org]);
    const { rows: policies } = await db.query("select * from sla_policies where organization_id = $1 and area_id is null", [org]);
    const schedule: Schedule = {
      timeZone: settings.time_zone,
      days: settings.work_days,
      opens: settings.opens_at,
      closes: settings.closes_at,
      holidays: [],
      warnSeconds: settings.warn_minutes * 60,
    };

    // Más tickets hacia el presente, en orden para que el folio siga a la fecha.
    const starts = Array.from({ length: company.tickets }, () => {
      const daysAgo = 90 * random() ** 1.3;
      return addWorkingSeconds(schedule, new Date(now.getTime() - daysAgo * 86_400_000), Math.floor(random() * 6 * 3600) + 60)!;
    })
      .filter((date) => date < now)
      .sort((a, b) => a.getTime() - b.getTime());

    for (const createdAt of starts) {
      const category = pick(categories);
      const priority = pick(PRIORITY_MIX);
      const policy = policies.find((p) => p.priority === priority);
      const requesterId = ids.get(random() < 0.5 ? "solicitante1" : "solicitante2")!;
      const agentId = pick(team.get(category.area)!);
      const targets = { responseTarget: policy.response_minutes * 60, resolutionTarget: policy.resolution_minutes * 60 };

      // Cada paso ocurre solo si ya le tocaba; así los tickets recientes siguen abiertos.
      let status: Status = category.requires_approval ? "pending_approval" : "new";
      let clock: Clock = startClock(schedule, targets, status, createdAt);
      let at = createdAt;
      let assigneeId: string | null = null;
      let resolvedAt: Date | null = null;
      let closedAt: Date | null = null;
      let approvedAt: Date | null = null;
      const events: [Date, string, "created" | "status" | "assignee" | "approval", string | null, string | null][] = [
        [createdAt, requesterId, "created", null, null],
      ];
      const step = (seconds: number, next: Status, actor: string, responded = false) => {
        const when = addWorkingSeconds(schedule, at, Math.max(60, Math.round(seconds)));
        if (!when || when > now) return false;
        at = when;
        clock = advanceClock(clock, { status: next, now: at, responded });
        if (next !== status) events.push([at, actor, "status", status, next]);
        status = next;
        return true;
      };
      const approver = team.get(category.area)![0];
      const pace = 0.3 + random() * 0.9;
      const path = () => {
        if (status === "pending_approval") {
          if (!step(random() * 10 * 3600, "new", approver)) return;
          approvedAt = at;
          events.push([at, approver, "approval", null, "approved"]);
        }
        if (!step(targets.responseTarget * (0.1 + random() * 1.1), "in_progress", agentId, true)) return;
        assigneeId = agentId;
        events.push([at, agentId, "assignee", null, agentId]);
        if (random() < 0.3) {
          if (!step(targets.resolutionTarget * 0.1, "waiting", agentId)) return;
          if (!step((1 + random() * 12) * 3600, "in_progress", requesterId)) return;
        }
        // Algunos quedan olvidados, para que haya abiertos fuera de tiempo.
        if (random() < 0.06) return;
        if (!step(targets.resolutionTarget * pace * 0.8, "resolved", agentId)) return;
        resolvedAt = at;
        if (random() < 0.8 && step((1 + random() * 16) * 3600, "closed", requesterId)) closedAt = at;
      };
      path();

      // Los triggers fijan el estado inicial, exigen la aprobación y ponen la fecha actual en cada
      // cambio: se sigue el mismo camino que la app y al final se corrigen fechas e historial.
      const { rows: [ticket] } = await db.query(
        `insert into tickets (organization_id, area_id, category_id, title, description, priority, requester_id, created_at)
         values ($1, $2, $3, $4, 'Ticket de ejemplo.', $5, $6, $7) returning id`,
        [org, category.area_id, category.id, pick(TITLES[category.area]), priority, requesterId, createdAt],
      );
      if (approvedAt) {
        await db.query(
          "insert into approvals (organization_id, ticket_id, decision, decided_by, decided_at) values ($1, $2, 'approved', $3, $4)",
          [org, ticket.id, approver, approvedAt],
        );
      }
      await db.query("update tickets set status = $2, assignee_id = $3 where id = $1", [ticket.id, status, assigneeId]);
      await db.query("update tickets set resolved_at = $2, closed_at = $3 where id = $1", [ticket.id, resolvedAt, closedAt]);
      await db.query("delete from ticket_events where ticket_id = $1", [ticket.id]);
      for (const [when, actor, type, from, to] of events) {
        await db.query(
          `insert into ticket_events (organization_id, ticket_id, actor_id, type, from_value, to_value, created_at)
           values ($1, $2, $3, $4, $5, $6, $7)`,
          [org, ticket.id, actor, type, from, to, when],
        );
      }
      // Los avisos se dan por enviados: el proceso de correos no debe avisar de datos de ejemplo.
      await db.query(
        `insert into ticket_sla (ticket_id, organization_id, schedule, response_target, resolution_target, used_seconds,
           running_since, response_due_at, resolution_due_at, warn_at, responded_at, response_used,
           response_alerted_at, warned_at, breach_alerted_at)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $13, $13)`,
        [
          ticket.id, org, JSON.stringify(schedule), clock.responseTarget, clock.resolutionTarget, clock.usedSeconds, clock.runningSince,
          clock.responseDueAt, clock.resolutionDueAt, clock.warnAt, clock.respondedAt, clock.responseUsed, now,
        ],
      );
    }
    await db.query("commit");
    return { created: true, emails };
  } catch (error) {
    await db.query("rollback");
    throw error;
  }
}
