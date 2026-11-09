# Abogados Asociados

Aplicación unificada para la gestión de expedientes jurídicos. Laravel expone la API y sirve una SPA construida con Vue 3, TypeScript, Vite y Tailwind CSS desde el mismo proyecto.

## Requisitos

- PHP 8.2 o superior
- Composer 2
- Node.js 20.19+ o 22.12+
- npm 8 o superior
- MySQL
- Extensión PHP `pdo_sqlite` para las pruebas de integración
- Poppler (`pdftotext` y `pdftoppm`) para cargas masivas en PDF
- Tesseract con español para PDFs o documentos Word escaneados

## Instalación local

```powershell
composer install
npm install
Copy-Item .env.example .env
php artisan key:generate
php artisan jwt:secret
```

Configura la conexión `DB_*` en `.env` y prepara la base de datos:

```powershell
php artisan migrate --seed
```

La SPA consume `/api` desde el mismo origen de Laravel. Deja `VITE_API_URL` vacío salvo que necesites apuntar deliberadamente a otro backend.

## Desarrollo

Ejecuta Laravel y Vite en terminales separadas:

```powershell
php artisan serve
```

```powershell
npm run dev
```

Para procesar cargas masivas en segundo plano, ejecuta también:

```powershell
php artisan queue:work --tries=2 --timeout=420
```

Abre `http://localhost:8000`. Vite solo sirve los recursos durante el desarrollo; las páginas y las peticiones API salen desde Laravel.

La carga para usuarios está en `/carga-masiva`. La revisión interna está separada en `/paneladmin` y exige una cuenta con rol `ADMIN`; no se enlaza desde la interfaz normal.

El panel permite revisar, reprocesar y eliminar documentos pendientes con confirmación. Eliminar una carga duplicada conserva el expediente y sus documentos registrados. La pestaña **Gestión de usuarios** abre `/paneladmin/usuarios`, donde se pueden crear, editar y eliminar cuentas; se protege la cuenta del administrador actual y se conserva al menos un administrador.

La autenticación usa JWT. Las rutas protegidas comprueban la sesión y el rol con Laravel; al vencer el token se solicita iniciar sesión nuevamente. Consulta los hallazgos y las comprobaciones de navegación, sesiones y editor en [la auditoría funcional](docs/AUDITORIA-FUNCIONAL.md).

## Validación

```powershell
npm run typecheck
npm run test:unit
npm run build
php artisan test
```

## GitLab y CI/CD

El pipeline de GitLab valida TypeScript, ejecuta las pruebas de Vue, compila los
recursos y ejecuta las pruebas de Laravel con SQLite en memoria. Publica los
resultados JUnit y conserva la compilación durante siete días.

La raíz de `main` contiene únicamente la carpeta `backend-laravel/`, con toda la
aplicación Laravel y Vue. El historial anterior se conserva en los commits.

En GitLab, abre **Settings > CI/CD > General pipelines** y establece
**CI/CD configuration file** en `backend-laravel/.gitlab-ci.yml`. No hay un archivo
CI en la raíz del repositorio. El pipeline necesita un runner Linux con ejecutor
Docker y acceso a los registros de imágenes y dependencias.

Consulta [la guía de migración y despliegue](docs/GITLAB.md) para conservar el
historial de GitHub, validar la importación y completar los datos del despliegue.
El CD está preparado para Hestia: despliega `main` después de las pruebas,
conserva `.env` y `storage/`, respalda el código y comprueba `/up`. Se habilita
al configurar las variables SSH y `PRODUCTION_DEPLOY_ENABLED=true` en GitLab.
El paquete contiene exclusivamente el contenido de `backend-laravel/` y sus
recursos compilados; se instala dentro de la carpeta Laravel existente en Hestia.
La primera conexión se explica en [HESTIA-SETUP.md](docs/HESTIA-SETUP.md).

## Producción

```powershell
npm ci
npm run build
php artisan optimize
```

Configura el servidor web con `public/` como raíz. El fallback de `routes/web.php` permite abrir directamente rutas de Vue como `/expedientes/15`; las rutas `/api/*` siguen siendo manejadas exclusivamente por Laravel.

En Ubuntu instala las dependencias de documentos con:

```bash
sudo apt update
sudo apt install -y poppler-utils libreoffice-writer tesseract-ocr tesseract-ocr-spa
```

Mantén un proceso `php artisan queue:work --tries=2 --timeout=420` activo en producción y configura `DB_QUEUE_RETRY_AFTER=600`. Los PDF se analizan con Poppler y se almacenan como DOCX facsímiles para conservar todas sus páginas. LibreOffice procesa los DOC legados difíciles y Tesseract lee las primeras páginas escaneadas; cuando no es posible obtener la cabecera, el original queda protegido en el panel administrativo de pendientes.

## Estructura principal

- `resources/js/`: aplicación Vue, rutas, componentes, páginas y cliente API.
- `resources/css/app.css`: estilos globales y Tailwind.
- `resources/views/app.blade.php`: documento HTML que monta la SPA.
- `routes/api.php`: API protegida con JWT.
- `routes/web.php`: entrada y fallback de Vue Router.
