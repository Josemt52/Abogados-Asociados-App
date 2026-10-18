#!/usr/bin/env bash
# Runs in the GitLab runner; the server does not need GitLab credentials or Node.
set -euo pipefail

for variable in DEPLOY_HOST DEPLOY_USER DEPLOY_PORT DEPLOY_PATH DEPLOY_STATE_PATH \
    DEPLOY_HEALTH_URL DEPLOY_PHP_BIN DEPLOY_COMPOSER_BIN SSH_PRIVATE_KEY \
    SSH_KNOWN_HOSTS CI_COMMIT_SHA CI_PROJECT_DIR; do
    if [[ -z "${!variable:-}" ]]; then
        echo "Falta la variable $variable." >&2
        exit 1
    fi
done

[[ "$DEPLOY_HOST" =~ ^[a-zA-Z0-9][a-zA-Z0-9.-]*$ ]] || { echo 'Host SSH invalido.' >&2; exit 1; }
[[ "$DEPLOY_USER" =~ ^[a-z_][a-z0-9_-]*$ ]] || { echo 'Usuario SSH invalido.' >&2; exit 1; }
[[ "$DEPLOY_PORT" =~ ^[0-9]{1,5}$ ]] && (( 10#$DEPLOY_PORT > 0 && 10#$DEPLOY_PORT < 65536 )) || exit 1
[[ "$CI_COMMIT_SHA" =~ ^[0-9a-f]{40,64}$ ]] || exit 1
[[ -f "$SSH_PRIVATE_KEY" && -f "$SSH_KNOWN_HOSTS" ]] || {
    echo 'SSH_PRIVATE_KEY y SSH_KNOWN_HOSTS deben ser variables de tipo File.' >&2
    exit 1
}

cd "$CI_PROJECT_DIR"
[[ -f backend-laravel/public/build/manifest.json ]] || {
    echo 'No se encontro el artefacto de Vite del job frontend.' >&2
    exit 1
}

chmod 600 "$SSH_PRIVATE_KEY"
connection_options=(
    -i "$SSH_PRIVATE_KEY"
    -o IdentitiesOnly=yes
    -o BatchMode=yes
    -o StrictHostKeyChecking=yes
    -o "UserKnownHostsFile=$SSH_KNOWN_HOSTS"
    -o ConnectTimeout=15
    -o ServerAliveInterval=30
)
destination="$DEPLOY_USER@$DEPLOY_HOST"
remote_directory=''

cleanup() {
    if [[ "$remote_directory" =~ ^/tmp/abogados-deploy\.[a-zA-Z0-9]+$ ]]; then
        local cleanup_command
        printf -v cleanup_command 'rm -f -- %q/release.tar.gz; rmdir -- %q' "$remote_directory" "$remote_directory"
        ssh "${connection_options[@]}" -p "$DEPLOY_PORT" "$destination" "$cleanup_command" || true
    fi
}
trap cleanup EXIT

mkdir -p backend-laravel/.cache/deploy
archive="$CI_PROJECT_DIR/backend-laravel/.cache/deploy/release.tar"
git archive --format=tar --output="$archive" "$CI_COMMIT_SHA:backend-laravel"
tar --append --file="$archive" --directory=backend-laravel public/build
gzip --force "$archive"

remote_directory="$(ssh "${connection_options[@]}" -p "$DEPLOY_PORT" "$destination" \
    'umask 077; mktemp -d /tmp/abogados-deploy.XXXXXXXXXX')"
[[ "$remote_directory" =~ ^/tmp/abogados-deploy\.[a-zA-Z0-9]+$ ]] || {
    echo 'El servidor no devolvio una carpeta temporal valida.' >&2
    exit 1
}

scp "${connection_options[@]}" -P "$DEPLOY_PORT" "$archive.gz" "$destination:$remote_directory/release.tar.gz"
printf -v remote_command '%q ' bash -s -- "$remote_directory/release.tar.gz" \
    "$DEPLOY_PATH" "$CI_COMMIT_SHA" "$DEPLOY_HEALTH_URL" "$DEPLOY_PHP_BIN" \
    "$DEPLOY_COMPOSER_BIN" "$DEPLOY_STATE_PATH"
ssh "${connection_options[@]}" -p "$DEPLOY_PORT" "$destination" "$remote_command" \
    < backend-laravel/ci/deploy-hestia.sh
