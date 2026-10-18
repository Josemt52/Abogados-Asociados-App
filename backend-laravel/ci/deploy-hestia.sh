#!/usr/bin/env bash
# Runs on Hestia as the owner of the existing application.
set -euo pipefail

deploy_main() (
    set -euo pipefail
    [[ $# -eq 7 ]] || { echo 'Se esperaban siete argumentos de despliegue.' >&2; exit 1; }
    archive=$1
    app_path=$2
    revision=$3
    health_url=$4
    php_bin=$5
    composer_bin=$6
    state_path=$7

    fail() { echo "$*" >&2; exit 1; }
    [[ "$app_path" == /*/web/*/public_html/Abogados-Asociados-App/backend-laravel ]] || fail 'Ruta Hestia inesperada.'
    [[ "$(readlink -f "$app_path")" == "$app_path" ]] || fail 'La ruta debe ser absoluta y no contener enlaces simbolicos.'
    [[ -d "$app_path" && -w "$app_path" && -f "$app_path/artisan" && -f "$app_path/composer.json" ]] || fail 'La instalacion Laravel no existe o no es escribible.'
    [[ -f "$app_path/.env" && -d "$app_path/storage" ]] || fail 'Falta el .env o storage persistente del servidor.'
    [[ ! -e "$app_path/public/hot" ]] || fail 'Eliminar public/hot de desarrollo antes del despliegue.'
    [[ ! -f "$app_path/storage/framework/down" ]] || fail 'La aplicacion ya estaba en mantenimiento; no se modifico.'
    [[ -f "$archive" && "$revision" =~ ^[0-9a-f]{40,64}$ ]] || fail 'Archivo o revision invalida.'
    [[ "$health_url" == https://* || "$health_url" == http://127.0.0.1/* ]] || fail 'URL de salud invalida.'
    [[ "$state_path" == /*/abogados-asociados-deploy && "$state_path" != *'/public_html'* && ! -L "$state_path" ]] || fail 'Usar una carpeta abogados-asociados-deploy fuera del directorio web.'
    for binary in rsync tar curl flock "$php_bin" "$composer_bin"; do
        command -v "$binary" >/dev/null || fail "No esta instalado: $binary"
    done
    "$php_bin" -r 'exit(PHP_VERSION_ID >= 80200 ? 0 : 1);' || fail 'Se requiere PHP 8.2 o superior.'
    composer_path="$(command -v "$composer_bin")"

    # Use the same exclusions for the permission check, backup and publication.
    persistent_paths=(
        .env '.env.*' storage node_modules .git .cache '.phpunit*'
        public/storage .user.ini public/.user.ini .htaccess
    )
    filters=()
    for persistent_path in "${persistent_paths[@]}"; do
        filters+=("--exclude=/$persistent_path")
    done
    shopt -s dotglob nullglob
    check_code_permissions() {
        local directory=$1 entry relative_path pattern excluded
        [[ -O "$directory" && -r "$directory" && -w "$directory" && -x "$directory" ]] ||
            fail "Permisos insuficientes en $directory. El usuario $(id -un) debe ser propietario del codigo y tener lectura, escritura y acceso a sus directorios. No se activo mantenimiento."
        for entry in "$directory"/*; do
            relative_path=${entry#"$app_path"/}
            excluded=false
            for pattern in "${persistent_paths[@]}"; do
                # The unquoted pattern intentionally matches .env.* and .phpunit*.
                if [[ "$relative_path" == $pattern ]]; then excluded=true; break; fi
            done
            [[ "$excluded" == false ]] || continue
            # rsync copies symlinks themselves; do not inspect their targets.
            if [[ -L "$entry" ]]; then
                continue
            elif [[ -d "$entry" ]]; then
                check_code_permissions "$entry"
            elif [[ ! -O "$entry" || ! -r "$entry" ]]; then
                fail "Permisos insuficientes en $entry. El usuario $(id -un) debe ser propietario del codigo y poder leerlo. No se activo mantenimiento."
            fi
        done
    }

    umask 022
    mkdir -p "$state_path"
    state_path="$(readlink -f "$state_path")"
    [[ "$state_path" == /*/abogados-asociados-deploy && "$state_path" != *'/public_html'* ]] || fail 'La ruta de respaldo resuelta no es valida.'
    chmod 700 "$state_path"
    exec 9>"$state_path/deploy.lock"
    flock -n 9 || fail 'Ya hay otro despliegue en curso.'

    # Reject inaccessible or foreign-owned code before Composer or maintenance.
    check_code_permissions "$app_path"
    stage_path="$(mktemp -d "$state_path/staging.XXXXXXXXXX")"
    backup_path="$(mktemp -d "$state_path/backup.XXXXXXXXXX")"
    changed=false
    maintenance=false
    # Hestia's existing group assignments must not be replaced by the staging group.
    sync_options=(-a --no-owner --no-group)

    finish() {
        result=$?
        trap - EXIT
        set +e
        restore_ok=true
        if (( result != 0 )) && [[ "$changed" == true ]]; then
            echo "El despliegue fallo; restaurando el codigo desde $backup_path." >&2
            if [[ "$maintenance" == false ]]; then
                maintenance=true
                (cd "$app_path" && "$php_bin" artisan down --retry=60) || restore_ok=false
            fi
            if rsync "${sync_options[@]}" --checksum --delete "${filters[@]}" "$backup_path/" "$app_path/"; then
                (cd "$app_path" && "$php_bin" artisan config:clear && "$php_bin" artisan view:clear && "$php_bin" artisan queue:restart) || restore_ok=false
            else
                restore_ok=false
            fi
            echo 'No se han revertido cambios de base de datos.' >&2
        fi
        if [[ "$maintenance" == true && "$restore_ok" == true ]]; then
            (cd "$app_path" && "$php_bin" artisan up) || { result=1; restore_ok=false; }
        fi
        if [[ "$restore_ok" == false ]]; then
            echo "La recuperacion necesita revision manual. Respaldo: $backup_path" >&2
            result=1
        fi
        if [[ "$stage_path" == "$state_path"/staging.* ]]; then
            rm -rf -- "$stage_path"
        fi
        exit "$result"
    }
    trap finish EXIT
    trap 'exit 1' INT TERM

    tar --extract --gzip --file="$archive" --directory="$stage_path" --no-same-owner
    [[ -f "$stage_path/artisan" && -f "$stage_path/composer.lock" && -f "$stage_path/public/build/manifest.json" ]] || fail 'El paquete esta incompleto.'
    [[ ! -e "$stage_path/.env" && ! -L "$stage_path/.env" ]] || fail 'El paquete no debe contener un .env.'
    ln -s "$app_path/.env" "$stage_path/.env"
    mkdir -p "$stage_path/storage/framework/cache/data" "$stage_path/storage/framework/sessions" \
        "$stage_path/storage/framework/views" "$stage_path/storage/logs" "$stage_path/bootstrap/cache"
    (
        cd "$stage_path"
        "$php_bin" "$composer_path" install --no-dev --prefer-dist --no-progress --no-interaction --optimize-autoloader
    )
    printf '%s\n' "$revision" > "$stage_path/.deploy-revision"

    # Back up code, vendor and cached configuration. Persistent data stays in place.
    rsync "${sync_options[@]}" "${filters[@]}" "$app_path/" "$backup_path/"
    cd "$app_path"
    maintenance=true
    "$php_bin" artisan down --retry=60
    changed=true
    rsync "${sync_options[@]}" --checksum --delete --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r "${filters[@]}" "$stage_path/" "$app_path/"
    "$php_bin" artisan config:clear
    "$php_bin" artisan migrate --force
    "$php_bin" artisan config:cache
    "$php_bin" artisan route:cache
    "$php_bin" artisan view:cache
    "$php_bin" artisan queue:restart
    "$php_bin" artisan up
    maintenance=false
    curl --fail --silent --show-error --location --retry 5 --retry-all-errors \
        --retry-delay 2 --max-time 15 "$health_url" >/dev/null
    echo "Desplegado $revision. Respaldo de codigo: $backup_path"
)

# bash -s reads from stdin, where BASH_SOURCE may have no elements.
if [[ "${BASH_SOURCE[0]:-$0}" == "$0" ]]; then
    deploy_main "$@"
fi
