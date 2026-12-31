// Crea un super admin de la plataforma, o restablece su contraseña si ya existe.
import { createPlatformAdmin } from "./lib/admin.mjs";
import { ask } from "./lib/prompt.mjs";

try {
  const url = process.env.MIGRATION_DATABASE_URL;
  if (!url) throw new Error('Falta la conexión. Ejecuta "npm run db:setup".');

  const email = await ask("Correo: ");
  if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new Error("El correo no es válido.");
  const name = await ask("Nombre: ");
  if (!name.trim()) throw new Error("El nombre es obligatorio.");
  const password = await ask("Contraseña (mínimo 10 caracteres, no se muestra): ", { hidden: true });
  if (password.length < 10 || password.length > 128) {
    throw new Error("La contraseña debe tener entre 10 y 128 caracteres.");
  }
  if (password !== (await ask("Repite la contraseña: ", { hidden: true }))) {
    throw new Error("Las contraseñas no coinciden.");
  }
  await createPlatformAdmin(url, { email, name, password });
  console.log("Listo: ya puedes iniciar sesión como super admin.");
} catch (error) {
  console.error(`No se pudo completar: ${error.message}`);
  process.exitCode = 1;
}
