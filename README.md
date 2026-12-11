# Consultorio — Backend (API REST)

API del **Sistema de Gestión de Consultorio Médico**, Trabajo Final Integrador de la UTN Facultad Regional Concepción.

Administra usuarios y roles, médicos y sus horarios de atención, pacientes, turnos, consultas (historia clínica), reportes y auditoría.

> El frontend (React) está en el repositorio [Frontend-tesis](https://github.com/MarianoDiazz/Frontend-tesis).

---

## Tecnologías

- **Node.js** + **Express 5** (ES Modules)
- **MySQL** con `mysql2` (consultas parametrizadas y transacciones)
- **JWT** (`jsonwebtoken`) y **bcryptjs** para la autenticación
- **Zod** para validar los datos de entrada
- **Helmet**, **CORS** y **express-rate-limit** para la seguridad
- **Nodemailer** para la recuperación de contraseña por mail
- **PDFKit** y **ExcelJS** para exportar reportes

## Arquitectura

Está organizada en capas, para que cada responsabilidad quede en un solo lugar:

```
Ruta → Middlewares (token, rol, validación) → Controlador → Servicio → DAO → MySQL
```

```
src/
├── app.js            Configuración de Express (seguridad, CORS, JSON, logs, errores)
├── server.js         Arranque del servidor
├── config/           Variables de entorno y conexión a la base (pool y transacciones)
├── routes/           Todas las rutas y los permisos por rol
├── middlewares/      verificarToken, permitirRoles, validar (Zod), manejo de errores
├── controllers/      Reciben el pedido y arman la respuesta
├── services/         Reglas de negocio: agenda, reportes, mails, asistente
├── dao/              Acceso a datos (un DAO por entidad, con BaseDAO común)
├── validators/       Esquemas Zod de cada entrada
└── utils/            AppError, fechas y funciones auxiliares
database/schema.sql   Modelo de datos (normalizado a 3FN)
scripts/              Carga de datos de demo y prueba rápida de la API
```

## Modelo de datos

Tablas: `roles`, `usuarios`, `password_resets`, `especialidades`, `obras_sociales`, `medicos`, `pacientes`, `horarios_atencion`, `turnos`, `consultas` y `auditoria`.

Los datos personales de los médicos viven en `usuarios`, para no duplicarlos. Cada consulta está ligada a un turno atendido, y la auditoría registra quién hizo cada cambio.

---

## Requisitos

- Node.js 20 o superior
- MySQL 8 (o MariaDB, por ejemplo con XAMPP)

## Instalación y uso

```bash
git clone https://github.com/MarianoDiazz/Backend-TFI.git
cd Backend-TFI
npm install
cp .env.example .env      # completar con los datos propios
npm run db:reset          # crea la base y carga datos de demo
npm run dev
```

La API queda en **http://localhost:4000/api**.

| Script | Descripción |
|---|---|
| `npm run dev` | Servidor con recarga automática (nodemon) |
| `npm start` | Servidor en modo normal |
| `npm run db:reset` | Recrea la base desde `schema.sql` y carga datos de prueba. Las fechas de los turnos se calculan a partir del día actual |
| `npm run test:api` | Prueba rápida de los endpoints principales |

### Variables de entorno

Ver `.env.example`. Las principales:

| Variable | Descripción |
|---|---|
| `PORT` | Puerto de la API (por defecto `4000`) |
| `FRONTEND_URL` | Origen permitido por CORS |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Conexión a MySQL |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Firma y duración del token |
| `SMTP_*`, `MAIL_FROM` | Envío de mails. Si `SMTP_USER` queda vacío, el enlace de recuperación se muestra en la consola |

### Usuario de prueba

| Rol | Email | Contraseña |
|---|---|---|
| Administración | `admin@consultorio.com` | `Admin123!` |

Las cuentas de médicos y de recepción están en `scripts/resetDb.js`.

---

## Endpoints

Todas las rutas empiezan con `/api`. Las marcadas como públicas no requieren token. El resto requiere el header `Authorization: Bearer <token>` y se filtran por rol.

| Recurso | Rutas |
|---|---|
| Público | `GET /publico/consultorio`: médicos, horarios, especialidades y obras sociales para la página de inicio |
| Autenticación | `POST /auth/login`, `POST /auth/forgot-password`, `POST /auth/reset-password` (públicas) · `GET /auth/me` · `PUT /auth/cambiar-password` |
| Dashboard | `GET /dashboard` |
| Usuarios | `GET/POST /usuarios` · `GET/PUT/DELETE /usuarios/:id` · `GET /usuarios/roles` · `GET /usuarios/auditoria` |
| Catálogos | `GET/POST /especialidades`, `GET/POST /obras-sociales` · `PUT/DELETE` por `:id` |
| Médicos | `GET/POST /medicos` · `GET/PUT/DELETE /medicos/:id` |
| Horarios | `GET/POST /horarios` · `PUT/DELETE /horarios/:id` |
| Pacientes | `GET/POST /pacientes` · `GET/PUT/DELETE /pacientes/:id` · `GET /pacientes/:id/historia` · `PATCH /pacientes/:id/reactivar` |
| Turnos | `GET/POST /turnos` · `GET /turnos/:id` · `GET /turnos/disponibles` · `GET /turnos/primer-libre` · `PATCH /turnos/:id/estado` · `PATCH /turnos/:id/reprogramar` |
| Consultas | `POST /consultas` · `GET/PUT /consultas/:id` |
| Reportes | `GET /reportes/turnos`, `/pacientes`, `/productividad`, `/obras-sociales`, `/auditoria`, `/historia/:id` |
| Asistente | `POST /asistente` |

Todas las respuestas tienen la forma `{ ok: boolean, data?, message?, errores? }`. Los errores de validación devuelven `400` con el detalle de cada campo.

## Seguridad

- Contraseñas guardadas con hash bcrypt.
- Tokens JWT con vencimiento.
- Permisos por rol en cada ruta.
- Límite de intentos en el login y en la recuperación de contraseña.
- Encabezados de seguridad con Helmet.
- Validación de toda entrada con Zod.
- Consultas parametrizadas contra inyección SQL.
- La ruta pública solo expone datos institucionales: nunca emails, teléfonos ni matrículas.

---

## Autor

**Mariano Diaz**, Trabajo Final Integrador, UTN Facultad Regional Concepción.
