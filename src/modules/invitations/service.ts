import { createHash, randomBytes } from "node:crypto";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb, type Tx } from "@/db/client";
import { invitations, organizations } from "@/db/schema";
import { withUser } from "@/db/tenant";
import { parseEnv } from "@/lib/env";
import { UserError } from "@/lib/errors";
import { ROLE_LABELS, type Role } from "@/lib/permissions";
import { queueEmail } from "@/modules/notifications/email";

const DAYS_VALID = 7;

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

/** Crea la invitación, la envía por correo y devuelve su enlace. Reemplaza la pendiente para el mismo correo. */
export async function createInvitation(
  tx: Tx,
  input: { organizationId: string; email: string; role: Role; invitedBy: string },
): Promise<string> {
  await tx
    .update(invitations)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(invitations.organizationId, input.organizationId),
        eq(invitations.email, input.email),
        isNull(invitations.acceptedAt),
        isNull(invitations.revokedAt),
      ),
    );
  const token = randomBytes(32).toString("base64url");
  await tx.insert(invitations).values({
    ...input,
    tokenHash: hashToken(token),
    expiresAt: sql`now() + make_interval(days => ${DAYS_VALID})`,
  });
  const link = new URL(`/invitacion/${token}`, parseEnv(process.env).BETTER_AUTH_URL).href;
  const [org] = await tx
    .select({ name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, input.organizationId));
  await queueEmail(tx, [input.email], {
    subject: `Te invitaron a ${org.name}`,
    lines: [
      `Te invitaron a usar Tickets con ${org.name}, como ${ROLE_LABELS[input.role].toLowerCase()}.`,
      `La invitación vence en ${DAYS_VALID} días. Si no la esperabas, ignora este correo.`,
    ],
    action: { label: "Aceptar invitación", url: link },
  });
  return link;
}

export type InvitationPreview = {
  organizationName: string;
  email: string;
  role: Role;
  accountExists: boolean;
};

/** Datos de una invitación vigente, o null si venció, se usó o se canceló. */
export async function previewInvitation(token: string): Promise<InvitationPreview | null> {
  const { rows } = await getDb().execute<InvitationPreview>(sql`
    select organization_name as "organizationName", email, role, account_exists as "accountExists"
    from get_invitation(${hashToken(token)})
  `);
  return rows[0] ?? null;
}

/** Agrega a la persona a la empresa y devuelve la dirección de esta. */
export async function acceptInvitation(token: string, userId: string): Promise<string> {
  const slug = await withUser(userId, async (tx) => {
    const { rows } = await tx.execute<{ slug: string | null }>(
      sql`select accept_invitation(${hashToken(token)}) as slug`,
    );
    return rows[0].slug;
  });
  if (!slug) throw new UserError("La invitación ya no es válida o es para otro correo.");
  return slug;
}
