// Proceso aparte de la web: envía correos y revisa los tiempos límite. Se ejecuta con `npm run worker`.
import { setTimeout as sleep } from "node:timers/promises";
import { createTransport } from "nodemailer";
import { getDb } from "@/db/client";
import { queueSlaAlerts, sendPendingEmails } from "./jobs";

const EVERY_MS = 5_000;
const ALERTS_EVERY = 12; // cada minuto

const smtpUrl = process.env.SMTP_URL ?? "smtp://127.0.0.1:1025";
if (process.env.NODE_ENV === "production" && !process.env.SMTP_URL) {
  throw new Error("Falta SMTP_URL.");
}
const transport = createTransport(smtpUrl);
const from = process.env.MAIL_FROM ?? "Tickets <no-responder@localhost>";

const stop = new AbortController();
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => stop.abort());

console.log("Proceso de correos y tiempos límite en marcha.");
for (let turn = 0; !stop.signal.aborted; turn++) {
  try {
    if (turn % ALERTS_EVERY === 0) {
      const alerts = await queueSlaAlerts();
      if (alerts) console.log(`Avisos de tiempo: ${alerts}`);
    }
    const { sent, failed } = await sendPendingEmails((mail) =>
      transport.sendMail({ from, ...mail }),
    );
    if (sent || failed) console.log(`Correos enviados: ${sent}. Con error: ${failed}.`);
  } catch (error) {
    // Por ejemplo, la base se reinició: se intenta otra vez en el siguiente turno.
    console.error("Falló un turno:", error);
  }
  await sleep(EVERY_MS, undefined, { signal: stop.signal }).catch(() => {});
}
transport.close();
await getDb().$client.end();
