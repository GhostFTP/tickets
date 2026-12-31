import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import { queueEmail } from "@/modules/notifications/email";
import { ticketName, ticketUrl } from "@/modules/notifications/tickets";

type OutgoingEmail = {
  id: string;
  recipient: string;
  subject: string;
  text_body: string;
  html_body: string;
};
export type SendMail = (mail: {
  to: string;
  subject: string;
  text: string;
  html: string;
}) => Promise<unknown>;

/** Envía los correos pendientes. Un fallo no detiene a los demás. */
export async function sendPendingEmails(
  sendMail: SendMail,
): Promise<{ sent: number; failed: number }> {
  const result = { sent: 0, failed: 0 };
  for (;;) {
    const { rows } = await getDb().execute<OutgoingEmail>(sql`select * from claim_emails(20)`);
    if (!rows.length) return result;
    for (const email of rows) {
      let problem: string | null = null;
      try {
        await sendMail({
          to: email.recipient,
          subject: email.subject,
          text: email.text_body,
          html: email.html_body,
        });
        result.sent++;
      } catch (error) {
        problem = String(error instanceof Error ? error.message : error).slice(0, 500);
        result.failed++;
        console.error(`No se envió el correo ${email.id}: ${problem}`);
      }
      await getDb().execute(sql`select finish_email(${email.id}, ${problem})`);
    }
  }
}

type SlaAlert = {
  kind: "warning" | "breach" | "response";
  organization_name: string;
  slug: string;
  time_zone: string;
  number: number;
  title: string;
  area: string;
  is_confidential: boolean;
  due_at: Date | string;
  recipients: string[];
};

const ALERTS = {
  warning: { label: "Por vencer", line: "Un ticket está por vencer. Límite:" },
  breach: { label: "Vencido", line: "Un ticket rebasó su tiempo límite. Límite:" },
  response: {
    label: "Sin primera respuesta",
    line: "Un ticket no recibió su primera respuesta a tiempo. Límite:",
  },
};

/** Prepara los avisos de tickets por vencer o vencidos. */
export function queueSlaAlerts(): Promise<number> {
  // En una transacción: si no se pudo crear el correo, el aviso no queda marcado como enviado.
  return getDb().transaction(async (tx) => {
    const { rows } = await tx.execute<SlaAlert>(sql`select * from claim_sla_alerts()`);
    for (const row of rows) {
      const { label, line } = ALERTS[row.kind];
      const name = ticketName({ ...row, isConfidential: row.is_confidential });
      const due = new Date(row.due_at).toLocaleString("es-MX", {
        timeZone: row.time_zone,
        dateStyle: "medium",
        timeStyle: "short",
      });
      await queueEmail(tx, row.recipients, {
        subject: `[${row.organization_name}] ${label}: ${name}`,
        lines: [`${line} ${due}.`, `Ticket ${name}`],
        action: { label: "Ver ticket", url: ticketUrl(row.slug, row.number) },
      });
    }
    return rows.length;
  });
}
