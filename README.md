# Tickets

Sistema de tickets multiempresa para IT, Mantenimiento, Recursos Humanos, Compras y áreas configurables.

## Primera vez

Requiere Node 26 y PostgreSQL 17.

```
npm install
npm run db:setup
npm run admin:create
npm run dev
```

`db:setup` pide la contraseña del usuario `postgres`, crea las bases `tickets_dev` y `tickets_test`, aplica las migraciones y guarda las conexiones en `.env.local`. Repetirlo no borra datos.

`admin:create` crea la cuenta de super admin. Si el correo ya existe, cambia su contraseña y cierra sus sesiones.

La app queda en http://localhost:3000.

## Comandos

| Comando | Uso |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm test` | Pruebas (necesitan la base de pruebas) |
| `npm run test:e2e` | Recorrido en navegador; antes, `npx playwright install chromium` y `npm run build` |
| `npm run db:generate` | Genera una migración a partir de `src/db/schema` |
| `npm run db:migrate` | Aplica las migraciones pendientes |
| `npm run lint` | Revisión de estilo y errores comunes |
| `npm run typecheck` | Revisión de tipos |
| `npm run build` | Compilación de producción |

## Roles de base de datos

- `tickets_owner`: dueño de las tablas; solo para migraciones.
- `tickets_app`: el que usa la app; no puede saltarse Row-Level Security.

## Acceso y aislamiento

- No hay registro público. El super admin registra a cada cliente en `/plataforma` e invita a su administrador; este invita a su equipo en `/o/<empresa>/personas`.
- El super admin no ve a los miembros ni los datos de las empresas.
- Una empresa nueva inicia con IT Support, Mantenimiento, Recursos Humanos y Compras (`drizzle/0003_areas_rls.sql`).
- En un área confidencial con responsable, solo sus responsables cambian a los integrantes.
- Todo acceso a datos de una empresa pasa por `withTenant` (`src/db/tenant.ts`).
- Una tabla nueva de negocio necesita `organization_id`, RLS activado y una política con `organization_id = (select current_org_id())`. Hay una prueba que falla si una tabla no tiene RLS.

## Tickets

- Los ve quien los pidió y quien atiende su área. Un administrador ve los de todas las áreas no confidenciales.
- Estados: Nuevo → En progreso ⇄ En espera del solicitante → Resuelto → Cerrado. Las reglas están en `src/modules/tickets/rules.ts`.
- El folio, las fechas y el historial los escribe la base (`drizzle/0005_tickets_rls.sql`); la app no puede alterar el historial.

## Aprobaciones y adjuntos

- Un ticket en una categoría que requiere aprobación inicia pendiente. Decide un responsable del área, nunca quien pidió. Un administrador suple solo si no hay otro responsable y el área no es confidencial.
- Los adjuntos se guardan en `storage/` (o `STORAGE_DIR`), fuera de Git, y se descargan por `/o/<empresa>/archivos/<id>` con la misma visibilidad que el ticket. Incluye esa carpeta en los respaldos.
- Los tipos y límites están en `src/modules/attachments/limits.ts`.
