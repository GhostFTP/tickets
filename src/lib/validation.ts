import { z } from "zod";
import { PRIORITIES, STATUSES } from "@/modules/tickets/rules";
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
  description: z
    .string()
    .trim()
    .max(200, "La descripción debe tener máximo 200 caracteres.")
    .default(""),
  isConfidential: checkbox,
  isActive: checkbox,
});

export const categorySchema = z.object({
  name: nameSchema,
  requiresApproval: checkbox,
  isActive: checkbox,
});

const longText = (required: string) =>
  z
    .string({ error: required })
    .trim()
    .min(1, required)
    .max(10_000, "El texto debe tener máximo 10,000 caracteres.");

export const prioritySchema = z.enum(PRIORITIES, { error: "Elige una prioridad." });
export const statusSchema = z.enum(STATUSES, { error: "Solicitud no válida." });
export const ticketNumberSchema = z.coerce.number().int().positive().max(2_147_483_647);

export const ticketSchema = z.object({
  categoryId: z.uuid({ error: "Elige una categoría." }),
  title: z
    .string({ error: "Escribe un título." })
    .trim()
    .min(3, "El título debe tener al menos 3 caracteres.")
    .max(150, "El título debe tener máximo 150 caracteres."),
  description: longText("Describe lo que necesitas."),
  priority: prioritySchema,
});

export const commentSchema = z.object({
  body: longText("Escribe un comentario."),
  isInternal: checkbox,
});

const time = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Escribe una hora válida.")
  .transform((value) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3)));

const timeZones = new Set(Intl.supportedValuesOf("timeZone"));

export const slaSettingsSchema = z
  .object({
    enabled: checkbox,
    timeZone: z.string().refine((value) => timeZones.has(value), "Elige una zona horaria."),
    alwaysOpen: checkbox,
    workDays: z
      .array(z.coerce.number().int().min(1).max(7))
      .min(1, "Elige al menos un día laboral."),
    opensAt: time,
    closesAt: time,
    warnMinutes: z.coerce
      .number({ error: "Escribe los minutos de aviso." })
      .int("Escribe los minutos sin decimales.")
      .min(0, "Los minutos de aviso no pueden ser negativos.")
      .max(10_000, "El aviso es demasiado largo."),
  })
  .refine((s) => s.opensAt < s.closesAt, "La hora de salida debe ser después de la de entrada.");

/** Horas escritas por una persona, como "1.5". Vacío: no se mide. */
export const hoursSchema = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : Number(value.replace(",", "."))))
  .refine(
    (hours) => hours === null || (hours >= 0.1 && hours <= 5000),
    "Las horas deben estar entre 0.1 y 5,000, o quedar vacías.",
  )
  .transform((hours) => (hours === null ? null : Math.round(hours * 60)));

export const holidaySchema = z.object({
  date: z.iso.date({ error: "Elige una fecha." }),
  name: z.string().trim().max(100, "El nombre debe tener máximo 100 caracteres.").default(""),
});

export const roleSchema = z.enum(ROLES, { error: "Elige un rol." });
export const idSchema = z.uuid({ error: "Solicitud no válida." });
export const passwordSchema = z
  .string({ error: "Escribe una contraseña." })
  .min(10, "La contraseña debe tener al menos 10 caracteres.")
  .max(128, "La contraseña debe tener máximo 128 caracteres.");
