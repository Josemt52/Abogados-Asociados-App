#!/usr/bin/env bash
# Bootstrap the official PHP Debian image used by GitLab's Docker runner.
set -euo pipefail

apt-get update
apt-get install -y --no-install-recommends \
    ca-certificates curl git unzip \
    libfreetype6-dev libjpeg62-turbo-dev libpng-dev \
    libonig-dev libsqlite3-dev libzip-dev

docker-php-ext-configure gd --with-freetype --with-jpeg
docker-php-ext-install -j"$(nproc)" bcmath gd mbstring pdo_mysql pdo_sqlite zip

# Verify Composer's installer against its published SHA-384 checksum.
installer="$(mktemp)"
trap 'rm -f "$installer"' EXIT
expected_checksum="$(curl --fail --silent --show-error --location https://composer.github.io/installer.sig)"
curl --fail --silent --show-error --location https://getcomposer.org/installer --output "$installer"
actual_checksum="$(php -r 'echo hash_file("sha384", $argv[1]);' "$installer")"

if [ "$expected_checksum" != "$actual_checksum" ]; then
    echo 'El checksum del instalador de Composer no coincide.' >&2
    exit 1
fi

php "$installer" --2 --install-dir=/usr/local/bin --filename=composer --quiet
composer --version
