# Tickets

Sistema de tickets multiempresa para IT, Mantenimiento, Recursos Humanos, Compras y áreas configurables.

## Primera vez

Requiere Node 26 y PostgreSQL 17.

```
npm install
npm run db:setup
npm run admin:create
winget install axllent.mailpit
npm run dev:all
```

`db:setup` pide la contraseña del usuario `postgres`, crea las bases `tickets_dev` y `tickets_test`, aplica las migraciones y guarda las conexiones en `.env.local`. Repetirlo no borra datos.

`admin:create` crea la cuenta de super admin. Si el correo ya existe, cambia su contraseña y cierra sus sesiones.

La app queda en http://localhost:3000.

## Comandos

| Comando | Uso |
|---|---|
| `npm run dev:all` | Web, proceso de correos y Mailpit juntos |
| `npm run dev` | Solo la web |
| `npm run worker` | Envía correos y revisa los tiempos límite |
| `npm run mail` | Mailpit: recibe los correos de prueba en http://localhost:8025 |
| `npm test` | Pruebas (necesitan la base de pruebas) |
| `npm run test:e2e` | Recorrido en navegador; antes, `npx playwright install chromium` y `npm run build` |
| `npm run db:generate` | Genera una migración a partir de `src/db/schema` |
| `npm run db:seed` | Crea dos empresas de ejemplo con tickets de 90 días; repetirlo solo cambia la contraseña de sus cuentas |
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

## Tiempos de atención (SLA)

- El administrador los define en `/o/<empresa>/configuracion`: tiempos por prioridad, generales o propios de un área, horario, zona horaria, días festivos y aviso previo. Se pueden desactivar.
- Un ticket guarda una copia de la configuración al crearse; los cambios solo aplican a tickets nuevos. Cambiar la prioridad o el área toma los límites vigentes y conserva el tiempo ya usado.
- El reloj avanza en Nuevo y En progreso. Se pausa en espera del solicitante o de aprobación (`src/modules/sla/clock.ts`).

## Correos

- La app guarda cada correo en `email_outbox`, en la misma transacción que el cambio, y `src/worker` lo envía. Sin ese proceso no sale ningún correo ni aviso de vencimiento.
- Tras un error reintenta hasta 6 veces. Al terminar borra el contenido y conserva destinatario y asunto.
- Los correos de áreas confidenciales no llevan el título ni lo que se escribió.
- En producción se requieren `SMTP_URL` y `MAIL_FROM`.

## Reportes

- `/o/<empresa>/reportes`: los ve un administrador (áreas no confidenciales) y cada responsable (sus áreas). Atender un área no basta.
- Creados y resueltos dependen del periodo, cortado en la zona horaria de la empresa. Abiertos y fuera de tiempo son los del momento.
- El cumplimiento se calcula sobre los tickets resueltos en el periodo que tenían límite. El tiempo de resolución es la mediana: en horas laborales, o naturales si la empresa no mide tiempos.
- Cada ticket cuenta para quien lo tiene asignado, y un ticket reabierto deja de contar como resuelto.
