# Tickets

Sistema de tickets multiempresa para IT, Mantenimiento, Recursos Humanos, Compras y áreas configurables.

## Primera vez

Requiere Node 26 y PostgreSQL 17.

```
npm install
npm run db:setup
npm run dev
```

`db:setup` pide la contraseña del usuario `postgres`, crea las bases `tickets_dev` y `tickets_test` y guarda las conexiones en `.env.local`. Repetirlo no borra datos.

La app queda en http://localhost:3000.

## Comandos

| Comando | Uso |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm test` | Pruebas (necesitan la base de pruebas) |
| `npm run lint` | Revisión de estilo y errores comunes |
| `npm run typecheck` | Revisión de tipos |
| `npm run build` | Compilación de producción |

## Roles de base de datos

- `tickets_owner`: dueño de las tablas; solo para migraciones.
- `tickets_app`: el que usa la app; no puede saltarse Row-Level Security.
