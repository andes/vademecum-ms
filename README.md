# Vademecum MS

Microservicio de vademécum de medicamentos. Indexa el catálogo de Alfabeta en Redis y expone una API de búsqueda protegida por API Key.

## Stack

- **Node.js 24** + TypeScript
- **Express** (API HTTP)
- **Redis** (almacenamiento e índices de búsqueda, vía `ioredis`)
- **Alfabeta** (origen de los datos, vía API `ifarmacia`)

## Requisitos

| Requisito | Versión |
|-----------|---------|
| Node.js | 24.x (ver `.nvmrc`, `24.15.0`) |
| npm | incluido con Node |
| Redis | 7.x (obligatorio) |

El proyecto incluye `.nvmrc`, por lo que podés seleccionar la versión con:

```bash
nvm install 24.15.0
nvm use
```

## Instalar y levantar Redis

Redis es **obligatorio**: el servicio no arranca si no puede conectarse.

### Windows

Redis no tiene build oficial nativo para Windows. Opciones:

**Opción recomendada: Docker Desktop**

```powershell
docker run -d --name redis-local -p 6379:6379 redis:7-alpine
```

**Alternativas nativas**

- [Memurai](https://www.memurai.com/) (compatible con Redis para Windows).
- Redis dentro de WSL: instalar con `sudo apt install redis-server` y luego `sudo service redis-server start`.

### Linux

**Instalación nativa (Debian/Ubuntu)**

```bash
sudo apt update
sudo apt install redis-server
sudo systemctl enable --now redis-server
```

**Con Docker**

```bash
docker run -d --name redis-local -p 6379:6379 redis:7-alpine
```

### Verificar la conexión

```bash
redis-cli ping
# PONG
```

Con Docker el comando es `docker exec -it redis-local redis-cli ping`.

## Instalación del proyecto

```bash
git clone <url-del-repositorio>
cd vademecum-ms
npm install
```

Crear el archivo `.env` a partir de la plantilla y completar los valores:

```bash
# Linux / macOS
cp .env.example .env

# Windows (CMD)
copy .env.example .env

# Windows (PowerShell)
Copy-Item .env.example .env
```

> El archivo `.env` está en `.gitignore`. Nunca lo commitees ni compartas sus credenciales.

## Variables de entorno

| Variable | Requerida | Descripción |
|----------|-----------|-------------|
| `PORT` | No | Puerto del servidor. Por defecto `4001`. |
| `REDIS_HOST` | Sí | Host de Redis. Por defecto `127.0.0.1`. |
| `REDIS_PORT` | Sí | Puerto de Redis. Por defecto `6379`. |
| `REDIS_PASSWORD` | No | Contraseña de Redis. Vacío si no tiene. |
| `REDIS_DB` | No | Índice de base Redis. Por defecto `0`. |
| `ALFABETA_ENDPOINT` | Seed/Sync | URL base de la API de Alfabeta. |
| `ALFABETA_USUARIO` | Seed/Sync | Usuario provisto por Alfabeta. |
| `ALFABETA_CLAVE` | Seed/Sync | Clave provista por Alfabeta. |
| `ALFABETA_SECRET` | No | Variable legacy, el cliente actual no la usa. |
| `VADEMECUM_API_KEY` | Sí | API Key que deben enviar los clientes en `X-Api-Key`. |

Generar una API Key segura:

```bash
openssl rand -hex 32
```

## Cargar datos

Antes de consultar la API hay que cargar medicamentos en Redis. Hay dos caminos:

```bash
# Datos de prueba locales (no requiere credenciales de Alfabeta)
npm run seed:test

# Importación completa desde Alfabeta (requiere credenciales ALFABETA_*)
npm run seed

# Actualización incremental desde la última sincronización
npm run sync
```

> `seed:test` borra y vuelve a cargar el catálogo de prueba. Es la opción más rápida para desarrollo.

## Ejecución

```bash
# Desarrollo con recarga automática (puerto 4001)
npm run dev

# Producción
npm run build
npm start
```

Al iniciar correctamente se ven mensajes como:

```
[Redis] Connected
[Redis] Connection OK — 127.0.0.1:6379
Vademecum MS running on port 4001
```

## API

Todas las rutas requieren el header `X-Api-Key` con el valor de `VADEMECUM_API_KEY`.

### Buscar medicamentos

```
GET /api/medications?q=<texto>&limit=<n>
```

| Parámetro | Descripción |
|-----------|-------------|
| `q` | Texto a buscar: nombre, droga genérica, potencia, código de barras, código ATC o troquel. Si se omite, devuelve `[]`. |
| `limit` | Máximo de resultados (1-100). Por defecto `20`. |

Ejemplo:

```bash
curl -H "X-Api-Key: <tu-api-key>" \
  "http://localhost:4001/api/medications?q=ibuprofeno%20600&limit=5"
```

Respuesta exitosa:

```json
{
  "status": "success",
  "data": [
    {
      "id": 1,
      "nombre": "IBUPROFENO 600",
      "presentacion": "COMP X 30",
      "droga": 1,
      "droga_descrip": "IBUPROFENO",
      "precio": 1200.5,
      "estado": "V"
    }
  ]
}
```

Errores:

| Código | Situación |
|--------|-----------|
| `401 UNAUTHORIZED` | Falta el header `X-Api-Key` o es inválido. |
| `422 VALIDATION_ERROR` | Parámetros inválidos (por ejemplo, `limit` fuera de rango). |
| `404 NOT_FOUND` | Ruta inexistente. |

Formato de error:

```json
{
  "status": "error",
  "error": {
    "code": "UNAUTHORIZED",
    "message": "API Key inválida o no proporcionada"
  }
}
```

## Scripts disponibles

| Script | Descripción |
|--------|-------------|
| `npm run dev` | Servidor en desarrollo con nodemon (`ts-node`). |
| `npm run build` | Compila TypeScript a `dist/`. |
| `npm start` | Ejecuta la build compilada. |
| `npm run seed` | Importación completa desde Alfabeta. |
| `npm run seed:test` | Carga datos de prueba en Redis (sin Alfabeta). |
| `npm run sync` | Sincronización incremental con Alfabeta. |
| `npm run lint` | Ejecuta ESLint. |
| `npm run lint:fix` | Ejecuta ESLint y corrige automáticamente. |

## Estructura del proyecto

```
src/
  config/            Configuración y carga de variables de entorno
  integrations/
    alfabeta/        Cliente HTTP, tipos y sincronización con Alfabeta
  modules/
    vademecum/       Rutas, controlador, servicio, repositorio y tipos
  routes/            Registro de rutas de la API
  shared/            Redis, middlewares, manejo de errores y respuestas
scripts/             Seed, seed de prueba y sync
docs/                Documentación adicional
openspec/            Especificaciones y cambios del proyecto
```

## Documentación

- Resumen funcional y especificación de la API: [`docs/index.md`](docs/index.md)
- Especificaciones OpenSpec: [`openspec/specs/`](openspec/specs/)
- Plantilla de entorno: [`.env.example`](.env.example)

## Licencia

MIT
