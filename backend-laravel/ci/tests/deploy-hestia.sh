#!/usr/bin/env bash
# Exercise real file synchronization; PHP/Composer/HTTP are deterministic doubles.
set -euo pipefail
script_directory="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
source "$script_directory/../deploy-hestia.sh"

fixture="$(mktemp -d)"
finish_tests() {
    result=$?
    if (( result != 0 )); then
        find "$fixture" -name output.log -exec cat {} \;
    fi
    rm -rf -- "$fixture"
    exit "$result"
}
trap finish_tests EXIT
mkdir -p "$fixture/bin"
export PATH="$fixture/bin:$PATH"
export DEPLOY_TEST_LOG="$fixture/commands.log"
export DEPLOY_TEST_FAILURE=''

cat > "$fixture/bin/test-php" <<'PHP'
#!/usr/bin/env bash
set -eu
printf '%s\n' "$*" >> "$DEPLOY_TEST_LOG"
if [[ "${1:-}" == '-r' ]]; then exit 0; fi
if [[ "${1:-}" != artisan ]]; then
    [[ "$DEPLOY_TEST_FAILURE" != composer ]] || exit 1
    mkdir -p vendor
    echo new-vendor > vendor/autoload.php
    exit 0
fi
case "$2" in
    down) mkdir -p storage/framework; echo maintenance > storage/framework/down ;;
    up) rm -f storage/framework/down ;;
    migrate) [[ "$DEPLOY_TEST_FAILURE" != migrate ]] || exit 1 ;;
esac
PHP

cat > "$fixture/bin/curl" <<'CURL'
#!/usr/bin/env bash
printf '%s\n' 'health-check' >> "$DEPLOY_TEST_LOG"
[[ "$DEPLOY_TEST_FAILURE" != health ]]
CURL
printf '#!/usr/bin/env bash\nexit 0\n' > "$fixture/bin/test-composer"
chmod +x "$fixture/bin/test-php" "$fixture/bin/test-composer" "$fixture/bin/curl"

revision=1234567890123456789012345678901234567890

prepare() {
    case_path="$fixture/$1"
    app_path="$case_path/web/example.test/public_html/Abogados-Asociados-App/backend-laravel"
    state_path="$case_path/abogados-asociados-deploy"
    payload_path="$case_path/payload"
    mkdir -p "$app_path/storage/app" "$app_path/public" "$app_path/vendor" \
        "$app_path/node_modules" "$payload_path/public/build" "$payload_path/storage/app"
    echo old-code > "$app_path/artisan"
    echo '{}' > "$app_path/composer.json"
    echo secret-preserved > "$app_path/.env"
    echo document-preserved > "$app_path/storage/app/document.docx"
    echo old-vendor > "$app_path/vendor/autoload.php"
    echo old-file > "$app_path/obsolete.php"
    echo custom-ini > "$app_path/public/.user.ini"
    echo custom-root-htaccess > "$app_path/.htaccess"
    echo node-preserved > "$app_path/node_modules/local-file"
    ln -s ../storage/app "$app_path/public/storage"
    echo new-code > "$payload_path/artisan"
    echo '{}' > "$payload_path/composer.json"
    echo '{}' > "$payload_path/composer.lock"
    echo '{}' > "$payload_path/public/build/manifest.json"
    echo should-not-copy > "$payload_path/storage/app/payload-file"
    echo test-only-env > "$payload_path/.env.testing"
    tar -czf "$case_path/release.tar.gz" -C "$payload_path" .
    : > "$DEPLOY_TEST_LOG"
}

run_case() {
    # Do not wrap this command in an if/||: Bash would disable errexit in functions.
    local arguments=(
        "$case_path/release.tar.gz" "$app_path" "$revision"
        https://example.test/up test-php test-composer "$state_path"
    )
    if [[ "${1:-file}" == stdin ]]; then
        bash -s -- "${arguments[@]}" < "$script_directory/../deploy-hestia.sh" \
            > "$case_path/output.log" 2>&1
    else
        bash "$script_directory/../deploy-hestia.sh" "${arguments[@]}" \
            > "$case_path/output.log" 2>&1
    fi
}

assert_preserved() {
    [[ "$(cat "$app_path/.env")" == secret-preserved ]]
    [[ "$(cat "$app_path/storage/app/document.docx")" == document-preserved ]]
    [[ "$(cat "$app_path/public/.user.ini")" == custom-ini ]]
    [[ "$(cat "$app_path/.htaccess")" == custom-root-htaccess ]]
    [[ "$(cat "$app_path/node_modules/local-file")" == node-preserved ]]
    [[ -L "$app_path/public/storage" ]]
    [[ ! -e "$app_path/storage/app/payload-file" && ! -e "$app_path/.env.testing" ]]
    [[ ! -e "$app_path/storage/framework/down" ]]
}

for execution_mode in file stdin; do
    prepare "success-$execution_mode"
    run_case "$execution_mode"
    [[ "$(cat "$app_path/artisan")" == new-code ]]
    [[ "$(cat "$app_path/vendor/autoload.php")" == new-vendor ]]
    [[ "$(cat "$app_path/.deploy-revision")" == "$revision" ]]
    [[ ! -e "$app_path/obsolete.php" ]]
    assert_preserved
    echo "PASS: deploy via $execution_mode updates code and vendor, removes obsolete files, preserves configuration and documents."
done

for failure in composer migrate health; do
    prepare "$failure"
    export DEPLOY_TEST_FAILURE="$failure"
    set +e
    run_case
    result=$?
    set -e
    [[ "$result" -ne 0 ]]
    [[ "$(cat "$app_path/artisan")" == old-code ]]
    [[ "$(cat "$app_path/vendor/autoload.php")" == old-vendor ]]
    [[ -f "$app_path/obsolete.php" && ! -e "$app_path/.deploy-revision" ]]
    assert_preserved
    if [[ "$failure" == health ]]; then
        [[ "$(grep -c '^artisan down' "$DEPLOY_TEST_LOG")" -eq 2 ]]
    fi
    echo "PASS: failure at $failure leaves/restores the previous code and preserves persistent data."
done
export DEPLOY_TEST_FAILURE=''

prepare already-down
mkdir -p "$app_path/storage/framework"
echo maintenance > "$app_path/storage/framework/down"
set +e
run_case
result=$?
set -e
[[ "$result" -ne 0 && -f "$app_path/storage/framework/down" && ! -s "$DEPLOY_TEST_LOG" ]]
[[ "$(cat "$app_path/artisan")" == old-code ]]
echo 'PASS: a pre-existing maintenance window is preserved.'

prepare missing-env
rm "$app_path/.env"
set +e
run_case
result=$?
set -e
[[ "$result" -ne 0 && ! -s "$DEPLOY_TEST_LOG" ]]
[[ "$(cat "$app_path/artisan")" == old-code ]]
echo 'PASS: missing production configuration aborts before any change.'
