# GitLab: migración del historial y CI/CD

## Estado preparado

El destino es `https://gitlab.com/Josemt52/abogados-asociados-app.git` y el origen
conservado es `https://github.com/Josemt52/Abogados-Asociados-App.git`.
La raíz actual de `main` contiene únicamente `backend-laravel/`, donde están
Laravel y el frontend Vue. Los archivos de la versión anterior se retiraron con
un commit normal; sus commits, autores, fechas y las otras ramas se conservan.

El CI está definido en `backend-laravel/.gitlab-ci.yml`. Configurar esa ruta en
**Settings > CI/CD > General pipelines > CI/CD configuration file** de GitLab;
no hay un `.gitlab-ci.yml` en la raíz. El CI no cambia los remotos ni publica
código por sí solo.
Las cuatro ramas originales ya se publicaron en GitLab y sus SHA se compararon
con GitHub antes de incorporar el nuevo commit de CI/CD. Se creó y verificó un
respaldo local en `backend-laravel/.cache/migration/`. El primer despliegue requiere
registrar la clave SSH y configurar las variables descritas abajo.

## Qué se conserva

Una importación de Git conserva los objetos originales: commits, SHA, autores,
fechas de autor y de commit, relaciones entre commits, ramas y etiquetas.
La antigüedad del código sigue siendo comprobable en ese historial. No se debe
crear un repositorio nuevo copiando solo los archivos ni reescribir los commits.

La fecha de creación del proyecto que muestre GitLab es un dato de la plataforma;
no se debe asumir que coincidirá con la fecha original del proyecto en GitHub.
Issues, pull requests, comentarios y otras funciones de GitHub requieren su
importador específico y tienen limitaciones propias. Los secretos, permisos,
webhooks y pipelines se configuran por separado.

## 1. Revisar el origen

Ejecutar desde la raíz `Abogados-Asociados-App/`, un nivel por encima de Laravel:

```powershell
git status --short
git fetch origin --prune --tags
git branch -a
git log --all --format="%H %aI %cI %s"
git rev-list --all --count

$backupPath = Join-Path $env:TEMP ("abogados-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".bundle")
git bundle create $backupPath --all
git bundle verify $backupPath
```

El bundle contiene el historial local y sus referencias; los archivos modificados
sin commit no forman parte de él. Revisar y guardar los cambios deseados, incluido
este CI, antes de considerar terminada la migración. Una importación desde GitHub
solo incluye lo que ya se haya enviado a GitHub.

En la revisión inicial había 44 commits alcanzables y las ramas remotas `main`,
`UI-v1`, `abogados-Asociados` y `migration/laravel-backend`. Estos valores son una
referencia local, no sustituyen la comparación con el origen actualizado.
El primer commit es `24def6c6bdbc9c850b30760755f603a13bbde4bb`, con fecha de autor
y de commit del 29 de septiembre de 2024; esa evidencia de antigüedad forma parte
del historial que se conservará.

## 2. Importar en GitLab

Si se quieren trasladar también issues y pull requests, usar **New project >
Import project > GitHub** y seleccionar el repositorio. Revisar los resultados y
las limitaciones del importador. Mantener la visibilidad que corresponda al origen.

Para trasladar únicamente Git se puede usar **Repository by URL**. Otra opción es
crear un proyecto GitLab vacío, sin README, licencia ni commit inicial, y usar una
copia espejo independiente:

```powershell
$gitlabUrl = "https://gitlab.com/Josemt52/abogados-asociados-app.git"
$mirrorPath = Join-Path $env:TEMP ("abogados-mirror-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".git")

git clone --mirror https://github.com/Josemt52/Abogados-Asociados-App.git $mirrorPath
git -C $mirrorPath remote add gitlab $gitlabUrl
git -C $mirrorPath push gitlab --all
git -C $mirrorPath push gitlab --tags
```

El clon espejo contiene todas las ramas del origen. Los dos pushes trasladan sus
ramas y etiquetas sin intentar publicar referencias internas propias de GitHub.
Esta variante no traslada issues ni pull requests. Si se usa Git LFS, sus objetos
deben transferirse y verificarse además del historial Git.

## 3. Verificar antes de cambiar el remoto principal

Comparar las referencias publicadas, usando las mismas URLs del paso anterior:

```powershell
$githubRefs = git ls-remote --heads --tags https://github.com/Josemt52/Abogados-Asociados-App.git
if ($LASTEXITCODE -ne 0) { throw "No se pudo leer GitHub" }

$gitlabRefs = git ls-remote --heads --tags $gitlabUrl
if ($LASTEXITCODE -ne 0) { throw "No se pudo leer GitLab" }

Compare-Object ($githubRefs | Sort-Object) ($gitlabRefs | Sort-Object)
```

Si no hay salida, coinciden las ramas, etiquetas y los SHA que anuncian ambos
servidores. Hacer también un clon de GitLab, ejecutar `git fsck --full` y comprobar
el primer y último commit de `main`. Si hubo nuevos pushes durante la migración,
sincronizar y repetir la comparación antes del cambio definitivo.

Agregar GitLab a la copia de trabajo sin perder la referencia a GitHub:

```powershell
git remote add gitlab $gitlabUrl
git fetch gitlab --tags
git remote -v
```

Cuando estén verificados el historial y el pipeline, se puede establecer GitLab
como remoto principal:

```powershell
git remote rename origin github
git remote rename gitlab origin
git branch --set-upstream-to=origin/main main
```

Los commits locales nuevos, como el que incorpore este pipeline, deben enviarse al
destino elegido. Conservar GitHub hasta comprobar que la migración está completa.

## 4. Activar y comprobar el CI

1. Confirmar que `backend-laravel/.gitlab-ci.yml` está versionado en la rama.
2. En **Settings > CI/CD > General pipelines**, establecer **CI/CD configuration
   file** en `backend-laravel/.gitlab-ci.yml` y guardar. La ruta se interpreta
   desde la raíz del repositorio; las rutas de los jobs también parten de ella.
3. Habilitar un runner Linux con ejecutor Docker. Las imágenes `node:22-bookworm`
   y `php:8.3-cli-bookworm` se ejecutan sin Docker privilegiado ni Docker-in-Docker.
4. Validar la configuración completa con **Build > Pipeline editor > Validate**.
5. Ejecutar un pipeline de `main` y comprobar los jobs correspondientes:

| Job | Comprobaciones | Resultados |
| --- | --- | --- |
| `frontend` | `npm ci`, TypeScript, Vitest, Vite | JUnit de Vue y `public/build/` |
| `backend` | Extensiones PHP, Composer, PHPUnit | JUnit de Laravel |
| `deployment-tests` | Ejecución sin privilegios por archivo y entrada estándar, sincronización real, fallos de Composer/migraciones/HTTP, permisos, grupos, datos persistentes y mantenimiento previo | Once casos de despliegue |
| `deploy-production` | Publicación por SSH, migraciones, cachés, reinicio de workers y HTTP | Solo `main` protegida con CD habilitado |

El job de Laravel descarga la compilación del frontend porque las pruebas de las
rutas SPA necesitan el manifest de Vite. Usa SQLite en memoria y valores exclusivos
de pruebas, sin requerir una base de datos de producción. Falla si se omiten pruebas.
Las dependencias se instalan desde los lockfiles; solo se cachean las descargas.

Los reportes se publican incluso si las pruebas fallan y expiran a los siete días.
No se publican `.env`, `vendor/`, logs ni archivos de usuarios como artefactos.
Los procesos externos de conversión de documentos están simulados en las pruebas
actuales: este CI no comprueba una instalación real de LibreOffice, Poppler u OCR.

## 5. CD para la instalación de Hestia

El job `deploy-production` utiliza estos destinos, confirmados para esta instalación:

| Dato | Valor |
| --- | --- |
| Host / puerto | `64.181.219.10:22` |
| Usuario | `josemiguelo` |
| Aplicación | `/home/josemiguelo/web/expedientes.abogadosyasociados.net.pe/public_html/Abogados-Asociados-App/backend-laravel` |
| Comprobación HTTP | `https://expedientes.abogadosyasociados.net.pe/up` |
| Respaldos de código | `/home/josemiguelo/.local/share/abogados-asociados-deploy/backup.*` |

El runner empaqueta exclusivamente el contenido de `backend-laravel/` del SHA
validado y su artefacto de Vite; no envía otros archivos de la raíz del repositorio.
El servidor no necesita Node ni acceso a GitLab. Primero instala las dependencias
de producción
en una carpeta temporal y respalda la instalación actual, incluido `vendor/`.
Después activa mantenimiento, sincroniza el código, ejecuta `migrate --force`,
regenera las cachés y solicita `queue:restart`. Finalmente levanta la aplicación
y comprueba su respuesta HTTP. El commit desplegado queda en `.deploy-revision`.

Antes de instalar dependencias o activar mantenimiento, el script recorre el código
y comprueba que pertenece al usuario de despliegue, que puede leer los archivos y
que puede leer, escribir y acceder a cada directorio. Si encuentra, por ejemplo,
`public/build/assets` con propietario `root`, aborta e indica la ruta sin modificar
el código. La sincronización y la restauración usan `--no-owner --no-group` para
no imponer los propietarios o grupos de la carpeta temporal sobre Hestia.
Las pruebas se preparan como root en Alpine y ejecutan todos los despliegues con
UID/GID 1000 mediante `setpriv`, incluido el caso de un directorio de root.

La sincronización conserva `.env` y sus variantes, `storage/`, `public/storage`,
`node_modules/`, `.cache/`, `.git/`, los `.user.ini` raíz/público y el `.htaccess`
de la raíz Laravel. Los demás archivos de esa carpeta se tratan como código
reemplazable. Los archivos de usuarios deben mantenerse dentro de `storage/`.
Las claves `APP_KEY` y `JWT_SECRET` se conservan con el `.env` del servidor.

Si falla la publicación o la comprobación HTTP, se restaura el código anterior y
sus dependencias. Si la propia recuperación falla, el script deja la aplicación
en mantenimiento y muestra la ruta del respaldo. **No se revierten migraciones ni
se respalda la base de datos desde este script**: mantener respaldos de MySQL y
usar migraciones compatibles con la versión anterior. Los respaldos de código
se conservan para revisión; deben incluirse en la política de espacio y retención
del servidor y pueden contener configuración PHP cacheada, por lo que su carpeta
solo es accesible por el usuario de despliegue.

El job se ejecuta automáticamente tras las pruebas para la rama predeterminada
protegida cuando `PRODUCTION_DEPLOY_ENABLED=true`. `resource_group: production`
y un bloqueo en el servidor evitan despliegues simultáneos; el job no se cancela
al llegar un push nuevo. Una ventana de mantenimiento previa se respeta.

Configurar el acceso siguiendo [HESTIA-SETUP.md](HESTIA-SETUP.md). Todavía se debe
confirmar el binario PHP y el supervisor/cron de los workers al entrar al servidor.
El reinicio de la cola requiere que un supervisor o cron vuelva a lanzar el worker.
Si PHP-FPM tiene OPcache con `validate_timestamps=0`, también se necesita un mecanismo
para recargar FPM; no habilitar el CD sin resolverlo.

La publicación actualiza archivos y no modifica el checkout Git de producción.
Consultar `.deploy-revision` para identificar la versión desplegada y evitar
mezclar este flujo con `git pull` o cambios manuales dentro de la aplicación.

## Referencias

- [Importador de GitHub](https://docs.gitlab.com/user/project/import/github/)
- [Migración mediante URL de Git](https://docs.gitlab.com/user/import/third_party_systems/repo_by_url/)
- [Modelo de objetos de Git](https://git-scm.com/docs/gitdatamodel.html)
- [Configuración de GitLab CI/CD](https://docs.gitlab.com/ci/yaml/)
- [Ruta personalizada del archivo CI/CD](https://docs.gitlab.com/ci/pipelines/settings/#specify-a-custom-cicd-configuration-file)
- [Reportes de pruebas JUnit](https://docs.gitlab.com/ci/testing/unit_test_reports/)
- [SSH en GitLab CI/CD](https://docs.gitlab.com/ci/jobs/ssh_keys/)
- [Despliegue de Laravel](https://laravel.com/docs/11.x/deployment)
- [Opciones de propietario y grupo de rsync](https://download.samba.org/pub/rsync/rsync.1)
