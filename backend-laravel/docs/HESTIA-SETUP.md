# Conectar el CD con Hestia

La migración de Git ya está publicada en
`https://gitlab.com/Josemt52/abogados-asociados-app`.
El CD necesita una primera configuración de acceso y variables.

## 1. Registrar la clave pública en el servidor

El servidor `64.181.219.10:22` responde por SSH, pero la conexión sin contraseña
desde este equipo fue rechazada. Se generó una clave exclusiva para este proyecto;
su parte privada queda únicamente en la carpeta local `.cache/ssh/`, ignorada por Git.

Desde tu acceso habitual al servidor, ejecutar como `josemiguelo`:

```bash
# Si entraste como root: sudo -iu josemiguelo
install -d -m 700 /home/josemiguelo/.ssh
touch /home/josemiguelo/.ssh/authorized_keys
chmod 600 /home/josemiguelo/.ssh/authorized_keys
deploy_key='restrict ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIKcdzmWhjj6pZCXCfti8sP3MKvMA93rzcXJiGmmhJiYF gitlab-abogados-hestia'
grep -qxF "$deploy_key" /home/josemiguelo/.ssh/authorized_keys || printf '%s\n' "$deploy_key" >> /home/josemiguelo/.ssh/authorized_keys
```

Este comando conserva las claves existentes. `restrict` deshabilita PTY y
redirecciones SSH para esta clave, manteniendo los comandos que usa el despliegue.
El usuario debe tener permitido acceso Bash por SSH en Hestia.

La huella ED25519 observada del servidor fue:

```text
SHA256:GHg67RAhStumHxdsEnch7kM3T23MWYX75T8E3Hm9xpY
```

Verificarla desde tu sesión de confianza en el servidor antes de usar el archivo
`known_hosts` en GitLab:

```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

No enviar contraseñas, tokens ni claves privadas por el chat.

## 2. Comprobar la instalación antes de habilitar producción

```bash
cd /home/josemiguelo/web/expedientes.abogadosyasociados.net.pe/public_html/Abogados-Asociados-App/backend-laravel
php -v
command -v php composer rsync curl flock
php artisan about --only=environment
curl -fsS https://expedientes.abogadosyasociados.net.pe/up >/dev/null
```

El PHP CLI elegido debe coincidir con el PHP de la web y cumplir las extensiones
del `composer.lock`. Si el CLI correcto es, por ejemplo, `/usr/bin/php8.3`, definir
`DEPLOY_PHP_BIN` con esa ruta. `DEPLOY_COMPOSER_BIN` debe apuntar al ejecutable PHP
o PHAR de Composer. En Ubuntu, `rsync`, `curl` y `util-linux` deben estar instalados.

Confirmar que el dominio sirve desde `backend-laravel/public/`, que `.env` y
`storage/` ya están preparados y que no existe `public/hot` de desarrollo. El
usuario de despliegue debe poder escribir los archivos de la aplicación y sus
cachés. Mantener los documentos únicamente en `storage/`.

El código y todos sus subdirectorios deben pertenecer a `josemiguelo`; una carpeta
principal escribible no basta si `public/build/assets`, `vendor/` u otro directorio
pertenecen a root. Revisar desde la sesión del administrador, sin cambiar permisos:

```bash
app=/home/josemiguelo/web/expedientes.abogadosyasociados.net.pe/public_html/Abogados-Asociados-App/backend-laravel
stat -c '%U:%G %a %n' "$app" "$app/public/build/assets" "$app/composer.json"
```

Corregir la propiedad del código desde la sesión del administrador si corresponde.
El despliegue no ejecuta `sudo` ni cambia propietarios o grupos. Si un despliegue
anterior dejó mantenimiento y falló su restauración, recuperar primero el respaldo
`backup.*` indicado en ese log: conservar las exclusiones de `.env`, `storage/` y
configuración del servidor, usar `rsync -a --no-owner --no-group --checksum --delete`
y levantar Laravel solamente si la restauración finaliza correctamente. No
reintentar el pipeline para recuperar una instalación con código incompleto.

Mantener activo un worker mediante Supervisor, systemd o cron, con
`php artisan queue:work --tries=2 --timeout=420`, y usar
`DB_QUEUE_RETRY_AFTER=600` en `.env`. `queue:restart` solicita la salida de los
workers; el supervisor/cron debe volver a arrancarlos. No hace falta crear un
segundo worker si ya existe uno correctamente configurado.

## 3. Variables de GitLab

En **Settings > CI/CD > Variables**, crear las siguientes variables protegidas
con el alcance indicado:

| Variable | Tipo | Alcance | Valor |
| --- | --- | --- | --- |
| `SSH_PRIVATE_KEY` | File | `production` | Contenido completo del archivo local `backend-laravel/.cache/ssh/gitlab-hestia-ed25519` |
| `SSH_KNOWN_HOSTS` | File | `production` | Contenido de `backend-laravel/.cache/ssh/known_hosts`, tras verificar la huella |
| `PRODUCTION_DEPLOY_ENABLED` | Variable | All (`*`) | `true`, solo después de comprobar SSH y la instalación |
| `DEPLOY_PHP_BIN` | Variable, opcional | `production` | Binario PHP correcto si no es `php` |
| `DEPLOY_COMPOSER_BIN` | Variable, opcional | `production` | Ruta de Composer si no es `composer` |

El indicador de habilitación usa alcance All porque se evalúa en las reglas al
crear el pipeline; las credenciales solo se entregan al entorno `production`.

La clave privada debe terminar en un salto de línea. GitLab requiere visibilidad
Visible para claves SSH multilínea porque su formato no admite el enmascaramiento
habitual; no imprimir su contenido en logs ni activar `CI_DEBUG_TRACE`. La clave
se entrega como archivo temporal y el script nunca la imprime.

Los valores no secretos ya están en el pipeline: IP, puerto, usuario, ruta y URL
de salud. Las variables del proyecto pueden sobrescribirlos cuando sea necesario.
En **Settings > CI/CD > General pipelines**, establecer **CI/CD configuration
file** en `backend-laravel/.gitlab-ci.yml` y guardar. `main` contiene únicamente
la carpeta `backend-laravel/`, por lo que no hay un archivo CI en la raíz.
Proteger `main`, confirmar que es la rama predeterminada y habilitar un runner
Linux con ejecutor Docker. Validar el YAML en el editor de pipelines.

La credencial Git guardada en este equipo permite publicar el repositorio, pero
la API de GitLab respondió 403 al consultar el proyecto con ella; no se han creado
variables ni cambiado ajustes de GitLab con esa credencial.

## 4. Primera comprobación

Desde PowerShell en `backend-laravel/`, después de registrar la clave pública:

```powershell
ssh -i .cache/ssh/gitlab-hestia-ed25519 -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o UserKnownHostsFile=.cache/ssh/known_hosts -p 22 josemiguelo@64.181.219.10 'id -un; php -v'
```

Con las variables preparadas, ejecutar un pipeline para `main`. Deben pasar
`frontend`, `backend` y `deployment-tests` antes de `deploy-production`.
Comprobar `/up`, el login y un flujo real de documentos al finalizar.
