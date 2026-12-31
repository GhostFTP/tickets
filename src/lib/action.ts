import { z } from "zod";
import { UserError } from "./errors";

export type ActionResult = { error?: string; message?: string; link?: string; reset?: boolean };

/** Convierte los errores esperados en un mensaje; los demás siguen su curso y quedan en el log. */
export async function runAction(fn: () => Promise<ActionResult>): Promise<ActionResult> {
  try {
    return await fn();
  } catch (error) {
    if (error instanceof UserError) return { error: error.message };
    if (error instanceof z.ZodError) return { error: error.issues[0].message };
    throw error;
  }
}
