import type { Db, Tx } from "@/db/client";
import { emailOutbox } from "@/db/schema";

export type Email = {
  subject: string;
  /** Párrafos del mensaje. */
  lines: string[];
  /** Texto escrito por una persona; se muestra aparte. */
  quote?: string;
  action?: { label: string; url: string };
};

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);

export function renderEmail({ subject, lines, quote, action }: Email) {
  const excerpt = quote && quote.length > 500 ? `${quote.slice(0, 500).toWellFormed()}…` : quote;
  const text = [
    ...lines,
    excerpt && excerpt.replace(/^/gm, "> "),
    action && `${action.label}: ${action.url}`,
  ];
  const html = [
    ...lines.map((line) => `<p>${escapeHtml(line)}</p>`),
    excerpt &&
      `<blockquote style="margin:16px 0;padding:8px 16px;border-left:3px solid #c9d3d0;white-space:pre-wrap">${escapeHtml(excerpt)}</blockquote>`,
    action &&
      `<p><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#0b6b5b;color:#ffffff;text-decoration:none">${escapeHtml(action.label)}</a></p>`,
  ];
  return {
    subject: subject.replace(/\s+/g, " ").trim().slice(0, 200),
    textBody: text.filter(Boolean).join("\n\n"),
    htmlBody: `<!doctype html><html lang="es"><body style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#17211f">${html.filter(Boolean).join("")}</body></html>`,
  };
}

/** Deja el correo listo para que lo envíe src/worker. Un mensaje por persona. */
export async function queueEmail(tx: Tx | Db, recipients: string[], email: Email) {
  const unique = [...new Set(recipients)];
  if (!unique.length) return;
  const rendered = renderEmail(email);
  await tx.insert(emailOutbox).values(unique.map((recipient) => ({ recipient, ...rendered })));
}
