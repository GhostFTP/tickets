# Tickets

Sistema de tickets para dar servicio interno en varias empresas desde una sola instalación. Incluye áreas de IT Support, Mantenimiento, Recursos Humanos y Compras, y cada empresa puede agregar las suyas.

![Panel de reportes con datos de ejemplo](docs/img/reportes.png)

## Contenido

- [Funciones](#funciones)
- [Pantallas](#pantallas)
- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Primeros pasos](#primeros-pasos)
- [Datos de ejemplo](#datos-de-ejemplo)
- [Comandos](#comandos)
- [Variables de entorno](#variables-de-entorno)
- [Roles y permisos](#roles-y-permisos)
- [Cómo está hecho](#cómo-está-hecho)
- [Reglas del sistema](#reglas-del-sistema)
- [Pruebas](#pruebas)
- [Colaborar](#colaborar)
- [Problemas comunes](#problemas-comunes)
- [Estado del proyecto](#estado-del-proyecto)

## Funciones

- **Varias empresas** con datos aislados entre sí en la propia base de datos.
- **Tickets** con prioridad, asignación, comentarios, notas internas, adjuntos e historial.
- **Áreas y categorías configurables**, con responsables y áreas confidenciales.
- **Aprobaciones** para las categorías que las requieran, como las compras.
- **Tiempos de atención (SLA)** por prioridad y área, con horario laboral, zona horaria y días festivos de cada empresa.
- **Avisos por correo** de los cambios en un ticket y de los tiempos por vencer o vencidos.
- **Reportes** por periodo, área y persona.
- **Acceso por invitación** y recuperación de contraseña.

## Pantallas

Todas usan datos ficticios.

| Inicio de un responsable | Lista de tickets |
|---|---|
| ![Inicio con tickets por aprobar, sin asignar y asignados](docs/img/inicio.png) | ![Lista de tickets con filtros y vencimientos](docs/img/tickets.png) |

| Nuevo ticket | Ticket en atención |
|---|---|
| ![Formulario para crear un ticket](docs/img/nuevo-ticket.png) | ![Detalle de un ticket con comentarios y una nota interna](docs/img/ticket.png) |

| Compra por aprobar | Área |
|---|---|
| ![Solicitud de compra con cotización adjunta y botón para aprobar](docs/img/aprobacion.png) | ![Integrantes, categorías y tiempos de un área](docs/img/area.png) |

| Personas | Configuración de tiempos |
|---|---|
| ![Invitaciones y roles de los miembros](docs/img/personas.png) | ![Configuración de tiempos de atención](docs/img/configuracion.png) |

También se adapta al teléfono:

<img src="docs/img/movil.png" alt="Pantalla de inicio en un teléfono" width="300">

## Requisitos

| Programa | Versión | Para qué |
|---|---|---|
| [Node.js](https://nodejs.org/) | 26 | Ejecutar la app. Incluye npm |
| [PostgreSQL](https://www.postgresql.org/download/) | 17 | Base de datos. Necesitas la contraseña del usuario `postgres` |
| [Git](https://git-scm.com/downloads) | Cualquiera reciente | Descargar el código |
| [Mailpit](https://mailpit.axllent.org/docs/install/) | 1.35 o posterior | Ver los correos de prueba. Solo para desarrollo |

Son las versiones con las que se desarrolla y se prueba, en Windows 11. En otros sistemas u otras versiones no se ha probado.

Puertos que deben estar libres: `3000` (web), `1025` y `8025` (Mailpit), y `3123` para las pruebas en navegador. PostgreSQL usa `5432`.

## Instalación

1. Descarga el código e instala las dependencias:

   ```
   git clone https://github.com/GhostFTP/tickets.git
   cd tickets
   npm ci
   ```

2. Instala Mailpit y abre una terminal nueva para que lo reconozca. En Windows:

   ```
   winget install axllent.mailpit
   ```

3. Crea las bases de datos. Pide la contraseña del usuario `postgres`, que no se guarda:

   ```
   npm run db:setup
   ```

   Crea `tickets_dev` y `tickets_test`, aplica las migraciones y guarda las conexiones en `.env.local`. Repetirlo no borra datos.

4. Crea tu cuenta de super admin:

   ```
   npm run admin:create
   ```

   Si el correo ya existe, cambia su contraseña y cierra sus sesiones.

5. Inicia todo:

   ```
   npm run dev:all
   ```

La app queda en http://localhost:3000 y los correos de prueba en http://localhost:8025.

Si PostgreSQL no usa los valores habituales, define `PGHOST`, `PGPORT` o `PGUSER` antes de `db:setup`.

## Primeros pasos

1. Entra con tu cuenta de super admin y registra una empresa en `/plataforma`. Recibirás el enlace de invitación para su administrador, que también llega a Mailpit.
2. Abre el enlace en otro navegador o en una ventana privada y crea la cuenta del administrador.
3. Como administrador, invita a las personas en **Personas** y agrega a quienes atenderán tickets a su área en **Áreas**.
4. Ajusta el horario y los tiempos en **Configuración**.
5. Crea un ticket en **Tickets → Nuevo ticket**.

## Datos de ejemplo

```
npm run db:seed
```

Agrega dos empresas ficticias con tickets de los últimos 90 días y muestra la contraseña de sus cuentas. No toca otros datos y solo funciona con una base local. Repetirlo únicamente cambia esa contraseña.

| Cuenta | Rol |
|---|---|
| `admin@demo-norte.test` | Administrador |
| `ti@demo-norte.test` | Responsable de IT Support |
| `servicios@demo-norte.test` | Responsable de Mantenimiento y Compras |
| `rh@demo-norte.test` | Responsable de Recursos Humanos |
| `agente1@demo-norte.test` | Agente de IT Support |
| `agente2@demo-norte.test` | Agente de IT Support y Mantenimiento |
| `solicitante1@demo-norte.test`, `solicitante2@demo-norte.test` | Solicitantes |

La segunda empresa tiene las mismas cuentas con `@demo-sur.test`.

## Comandos

| Comando | Uso |
|---|---|
| `npm run dev:all` | Web, proceso de correos y Mailpit juntos |
| `npm run dev` | Solo la web |
| `npm run worker` | Envía correos y revisa los tiempos límite |
| `npm run mail` | Mailpit |
| `npm run db:setup` | Crea las bases y `.env.local` |
| `npm run db:migrate` | Aplica las migraciones pendientes a desarrollo y pruebas |
| `npm run db:generate` | Genera una migración a partir de `src/db/schema` |
| `npm run db:seed` | Crea las empresas de ejemplo |
| `npm run admin:create` | Crea un super admin o cambia su contraseña |
| `npm run lint` | Revisión de estilo y errores comunes |
| `npm run typecheck` | Revisión de tipos |
| `npm test` | Pruebas |
| `npm run test:e2e` | Recorridos en navegador |
| `npm run build` | Compilación de producción |
| `npm start` | Ejecuta la compilación |

## Variables de entorno

`db:setup` genera las obligatorias en `.env.local`. Ese archivo contiene contraseñas: **no lo subas ni lo compartas**. Hay una plantilla en `.env.example`.

Las tres obligatorias también deben existir al ejecutar `npm run build`, aunque la compilación no se conecta a la base.

| Variable | Obligatoria | Uso |
|---|---|---|
| `DATABASE_URL` | Sí | Conexión de la app, con el rol `tickets_app` |
| `BETTER_AUTH_SECRET` | Sí | Firma las sesiones; mínimo 32 caracteres. Cambiarlo las cierra |
| `BETTER_AUTH_URL` | Sí | Dirección pública; se usa en los enlaces de los correos |
| `MIGRATION_DATABASE_URL` | Para migrar | Conexión con el rol `tickets_owner` |
| `TEST_DATABASE_URL`, `TEST_MIGRATION_DATABASE_URL` | Para probar | Las mismas, hacia la base de pruebas |
| `SMTP_URL` | En producción | Servidor de correo. En desarrollo usa Mailpit |
| `MAIL_FROM` | En producción | Remitente de los correos |
| `STORAGE_DIR` | No | Carpeta de los adjuntos. Por omisión, `storage/` |

## Roles y permisos

| Rol | Qué puede hacer |
|---|---|
| **Super admin** | Registra empresas en `/plataforma`. No ve sus datos |
| **Administrador** | Configura su empresa, invita personas y atiende las áreas no confidenciales |
| **Responsable de área** | Asigna, aprueba y ve los reportes de sus áreas |
| **Agente** | Atiende los tickets de sus áreas |
| **Solicitante** | Crea tickets y sigue los suyos |

Ser responsable se define en cada área; no es un rol aparte. Un área **confidencial**, como Recursos Humanos, solo la ven quien pidió el ticket y quienes integran el área. El administrador tampoco, salvo que la integre.

## Cómo está hecho

Next.js, React, TypeScript, Tailwind, PostgreSQL con Drizzle, Better Auth para el acceso, y Vitest y Playwright para las pruebas.

| Carpeta | Contenido |
|---|---|
| `src/app` | Pantallas. Las de cada empresa están en `src/app/o/[org]` |
| `src/modules` | Lógica de cada tema: tickets, áreas, SLA, avisos, reportes… |
| `src/db` | Esquema y acceso a datos |
| `src/lib` | Sesión, permisos y validación |
| `src/worker` | Proceso que envía correos y revisa los tiempos límite |
| `drizzle` | Migraciones, con las políticas de seguridad de la base |
| `scripts` | Preparación de la base, super admin y datos de ejemplo |
| `tests`, `e2e` | Pruebas y recorridos en navegador |

La base usa dos roles:

- `tickets_owner`: dueño de las tablas; solo para migraciones y scripts.
- `tickets_app`: el que usa la app. No puede saltarse Row-Level Security, así que un filtro olvidado en el código no expone los datos de otra empresa.

## Reglas del sistema

### Acceso y aislamiento

- No hay registro público. El super admin registra a cada cliente en `/plataforma` e invita a su administrador; este invita a su equipo en `/o/<empresa>/personas`.
- El super admin no ve a los miembros ni los datos de las empresas.
- Una empresa nueva inicia con IT Support, Mantenimiento, Recursos Humanos y Compras (`drizzle/0003_areas_rls.sql`).
- En un área confidencial con responsable, solo sus responsables cambian a los integrantes.
- Todo acceso a datos de una empresa pasa por `withTenant` (`src/db/tenant.ts`).
- Una tabla nueva de negocio necesita `organization_id`, RLS activado y una política con `organization_id = (select current_org_id())`. Hay una prueba que falla si una tabla no tiene RLS.

### Tickets

- Los ve quien los pidió y quien atiende su área. Un administrador ve los de todas las áreas no confidenciales.
- Estados: Nuevo → En progreso ⇄ En espera del solicitante → Resuelto → Cerrado. Las reglas están en `src/modules/tickets/rules.ts`.
- El folio, las fechas y el historial los escribe la base (`drizzle/0005_tickets_rls.sql`); la app no puede alterar el historial.

### Aprobaciones y adjuntos

- Un ticket en una categoría que requiere aprobación inicia pendiente. Decide un responsable del área, nunca quien pidió. Un administrador suple solo si no hay otro responsable y el área no es confidencial.
- Los adjuntos se guardan en `storage/` (o `STORAGE_DIR`), fuera de Git, y se descargan por `/o/<empresa>/archivos/<id>` con la misma visibilidad que el ticket. Incluye esa carpeta en los respaldos.
- Los tipos y límites están en `src/modules/attachments/limits.ts`.

### Tiempos de atención (SLA)

- El administrador los define en `/o/<empresa>/configuracion`: tiempos por prioridad, generales o propios de un área, horario, zona horaria, días festivos y aviso previo. Se pueden desactivar.
- Un ticket guarda una copia de la configuración al crearse; los cambios solo aplican a tickets nuevos. Cambiar la prioridad o el área toma los límites vigentes y conserva el tiempo ya usado.
- El reloj avanza en Nuevo y En progreso. Se pausa en espera del solicitante o de aprobación (`src/modules/sla/clock.ts`).

### Correos

- La app guarda cada correo en `email_outbox`, en la misma transacción que el cambio, y `src/worker` lo envía. Sin ese proceso no sale ningún correo ni aviso de vencimiento.
- Tras un error reintenta hasta 6 veces. Al terminar borra el contenido y conserva destinatario y asunto.
- Los correos de áreas confidenciales no llevan el título ni lo que se escribió.
- En producción se requieren `SMTP_URL` y `MAIL_FROM`.

### Reportes

- `/o/<empresa>/reportes`: los ve un administrador (áreas no confidenciales) y cada responsable (sus áreas). Atender un área no basta.
- Creados y resueltos dependen del periodo, cortado en la zona horaria de la empresa. Abiertos y fuera de tiempo son los del momento.
- El cumplimiento se calcula sobre los tickets resueltos en el periodo que tenían límite. El tiempo de resolución es la mediana: en horas laborales, o naturales si la empresa no mide tiempos.
- Cada ticket cuenta para quien lo tiene asignado, y un ticket reabierto deja de contar como resuelto.

## Pruebas

```
npm run lint
npm run typecheck
npm test
```

`npm test` usa la base `tickets_test`, nunca la de desarrollo.

Los recorridos en navegador usan la compilación de producción. La primera vez, instala el navegador:

```
npx playwright install chromium
npm run build
npm run test:e2e
```

## Colaborar

1. Usa tu propia base de datos y tu propio `.env.local`; no se comparten.
2. Crea una rama a partir de `main`: `git switch -c mi-cambio`.
3. Al traer cambios de otra persona, ejecuta `npm ci` y `npm run db:migrate`.
4. Si cambias `src/db/schema`, ejecuta `npm run db:generate` e incluye la migración. No modifiques una que ya esté en `main`.
5. Antes de abrir un pull request, ejecuta las [pruebas](#pruebas).

## Problemas comunes

| Problema | Solución |
|---|---|
| "La contraseña de PostgreSQL no es correcta" | Es la del usuario `postgres`, definida al instalar PostgreSQL |
| "Variables de entorno faltantes o inválidas", también al compilar | Ejecuta `npm run db:setup` |
| `npm ci` avisa de `install-scripts` de esbuild | Es un aviso; la instalación funciona sin aprobarlos |
| No se reconoce `mailpit` | Abre una terminal nueva después de instalarlo |
| No llegan correos ni avisos de vencimiento | Falta el proceso de correos: usa `npm run dev:all`, no `npm run dev` |
| El puerto 3000 está ocupado | Cierra el otro `npm run dev` |
| Error de una tabla o columna que no existe | Ejecuta `npm run db:migrate` |
| Olvidé la contraseña del super admin | Repite `npm run admin:create` con el mismo correo |

## Estado del proyecto

En desarrollo. **Todavía no está listo para producción**; antes de usarlo con datos reales falta:

- Revisión de seguridad completa.
- Respaldos con restauración probada. Deben incluir la base y la carpeta de adjuntos.
- Guía de despliegue y almacenamiento de adjuntos en la nube.
- Decidir si los adjuntos se revisan con antivirus.

Fuera de la primera versión: cobro y suscripciones, crear tickets por correo, inicio de sesión único (SSO), app móvil y base de conocimiento.

## Licencia

Este repositorio no incluye una licencia. Que el código sea visible no autoriza a usarlo, copiarlo ni distribuirlo sin permiso de su autor.
