import { z } from "zod";
import { ROLES } from "./permissions";

export const emailSchema = z
  .string({ error: "Escribe un correo." })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "El correo no es válido." }).max(254, "El correo es demasiado largo."));

export const nameSchema = z
  .string({ error: "Escribe un nombre." })
  .trim()
  .min(2, "El nombre debe tener al menos 2 caracteres.")
  .max(100, "El nombre debe tener máximo 100 caracteres.");

export const slugSchema = z
  .string({ error: "Escribe la dirección." })
  .trim()
  .toLowerCase()
  .min(3, "La dirección debe tener al menos 3 caracteres.")
  .max(40, "La dirección debe tener máximo 40 caracteres.")
  .regex(
    /^[a-z0-9]+(-[a-z0-9]+)*$/,
    "La dirección solo admite letras sin acento, números y guiones.",
  );

const checkbox = z.literal("on").optional().transform(Boolean);

export const areaSchema = z.object({
  name: nameSchema,
  description: z.string().trim().max(200, "La descripción debe tener máximo 200 caracteres.").default(""),
  isConfidential: checkbox,
  isActive: checkbox,
});

export const categorySchema = z.object({
  name: nameSchema,
  requiresApproval: checkbox,
  isActive: checkbox,
});

export const roleSchema = z.enum(ROLES, { error: "Elige un rol." });
export const idSchema = z.uuid({ error: "Solicitud no válida." });
export const passwordSchema = z
  .string({ error: "Escribe una contraseña." })
  .min(10, "La contraseña debe tener al menos 10 caracteres.")
  .max(128, "La contraseña debe tener máximo 128 caracteres.");
