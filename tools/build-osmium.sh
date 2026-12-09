#!/usr/bin/env bash
# Baut osmium-tool als einzelne, statisch gelinkte Datei für die laufende Plattform (ADR-0005, Nachtrag Build).
# Die App legt sie im Paket unter resources/bin/<platform>-<arch>/ ab; dort sucht osmiumPath() in electron/regions.mjs.
#
# Aufruf:   tools/build-osmium.sh
# Ergebnis: vendor/osmium/<platform>-<arch>/osmium[.exe], die Lizenztexte unter vendor/licenses/ und die Herkunft
#           für die Stückliste unter vendor/herkunft/<platform>-<arch>/
#
# Braucht git, cmake, einen C++-Compiler (Xcode-Werkzeuge, build-essential oder Visual Studio) und vcpkg. vcpkg wird
# über VCPKG_ROOT oder VCPKG_INSTALLATION_ROOT gefunden (auf den Runnern von GitHub vorinstalliert). Lokal:
#   git clone https://github.com/microsoft/vcpkg ~/vcpkg
#   git -C ~/vcpkg checkout --detach "$(tools/build-osmium.sh --vcpkg-commit)"
#   ~/vcpkg/bootstrap-vcpkg.sh -disableMetrics
#   VCPKG_ROOT=~/vcpkg tools/build-osmium.sh
# Die Abhängigkeiten sind dieselben wie im CI von osmium-tool, aber mit statischen Triplets, damit keine DLLs oder
# dylibs mitgeliefert werden müssen.
set -euo pipefail

# Feste Versionen; eine Änderung hier baut osmium im CI neu (der Cache-Schlüssel hängt am Inhalt dieser Datei)
OSMIUM_TOOL_TAG=v1.19.1
OSMIUM_TOOL_SHA=18ac055a71ffebefb3b7407c0d324e2532770a79
LIBOSMIUM_TAG=v2.23.1
LIBOSMIUM_SHA=97dccf105391d410701ae8bd52170dc0ee041373
PROTOZERO_TAG=v1.8.2
PROTOZERO_SHA=af2f6e274e0a873a00e34d8c9ab99fca76898047
VCPKG_TAG=2026.10.16
VCPKG_SHA=9eec002df1cd109f8f104cd966a763daf9751489

if [ "${1:-}" = --vcpkg-commit ]; then
  printf '%s\n' "$VCPKG_SHA"
  exit 0
fi

PORTS=(boost-program-options bzip2 expat lz4 zlib nlohmann-json)

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/.build/osmium"

case "$(uname -s)-$(uname -m)" in
  Darwin-arm64)  PLATFORM=darwin-arm64; TRIPLET=arm64-osx;          EXE=osmium ;;
  Darwin-x86_64) PLATFORM=darwin-x64;   TRIPLET=x64-osx;            EXE=osmium ;;
  Linux-x86_64)  PLATFORM=linux-x64;    TRIPLET=x64-linux;          EXE=osmium ;;
  MINGW*-x86_64|MSYS*-x86_64|CYGWIN*-x86_64) PLATFORM=win32-x64; TRIPLET=x64-windows-static; EXE=osmium.exe ;;
  *) echo "Plattform nicht unterstützt: $(uname -s) $(uname -m)" >&2; exit 2 ;;
esac

VCPKG_ROOT="${VCPKG_ROOT:-${VCPKG_INSTALLATION_ROOT:-}}"
if [ -z "$VCPKG_ROOT" ]; then echo "vcpkg nicht gefunden: VCPKG_ROOT setzen (siehe Kopf dieser Datei)." >&2; exit 2; fi
VCPKG_ROOT="$(cd "$VCPKG_ROOT" && pwd)"
VCPKG="$VCPKG_ROOT/vcpkg"; [ -x "$VCPKG.exe" ] && VCPKG="$VCPKG.exe"

DEST="$ROOT/vendor/osmium/$PLATFORM"
LIC="$ROOT/vendor/licenses"
echo "osmium-tool $OSMIUM_TOOL_TAG für $PLATFORM (vcpkg-Triplet $TRIPLET)"

# Quellen
mkdir -p "$WORK"
fetch() {
  local repository=$1 tag=$2 expected=$3
  local source="$WORK/${repository##*/}"
  if [ ! -d "$source/.git" ] || ! git -C "$source" rev-parse --verify "refs/tags/$tag^{commit}" >/dev/null 2>&1; then
    rm -rf "${source:?}"
    git clone --quiet --depth 1 --branch "$tag" "https://github.com/$repository.git" "$source"
  fi
  local tagged head
  tagged=$(git -C "$source" rev-parse --verify "refs/tags/$tag^{commit}")
  head=$(git -C "$source" rev-parse --verify HEAD)
  if [ "$tagged" != "$expected" ] || [ "$head" != "$expected" ]; then
    echo "$repository: Tag $tag oder ausgecheckter Commit weicht von $expected ab." >&2
    exit 1
  fi
}
fetch osmcode/osmium-tool "$OSMIUM_TOOL_TAG" "$OSMIUM_TOOL_SHA"
fetch osmcode/libosmium "$LIBOSMIUM_TAG" "$LIBOSMIUM_SHA"
fetch mapbox/protozero "$PROTOZERO_TAG" "$PROTOZERO_SHA"

# Abhängigkeiten
"$VCPKG" install --triplet "$TRIPLET" --disable-metrics "${PORTS[@]}"

# Bauen: nur das Programm, ohne Tests und Handbuchseiten
EXTRA=()
case "$PLATFORM" in
  win32-*) EXTRA+=(-DCMAKE_POLICY_DEFAULT_CMP0091=NEW -DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded) ;;
  linux-*) EXTRA+=(-DCMAKE_EXE_LINKER_FLAGS="-static-libstdc++ -static-libgcc") ;;
esac
cmake -S "$WORK/osmium-tool" -B "$WORK/build-$PLATFORM" \
  -DCMAKE_BUILD_TYPE=Release \
  -DCMAKE_TOOLCHAIN_FILE="$VCPKG_ROOT/scripts/buildsystems/vcpkg.cmake" \
  -DVCPKG_TARGET_TRIPLET="$TRIPLET" \
  -DOSMIUM_INCLUDE_DIR="$WORK/libosmium/include" \
  -DPROTOZERO_INCLUDE_DIR="$WORK/protozero/include" \
  -DBUILD_TESTING=OFF \
  ${EXTRA[@]+"${EXTRA[@]}"}
cmake --build "$WORK/build-$PLATFORM" --config Release --target osmium --parallel

BIN="$(find "$WORK/build-$PLATFORM" -type f -name "$EXE" -path '*src*' | head -n 1)"
[ -n "$BIN" ] || { echo "osmium wurde nicht gebaut." >&2; exit 1; }
mkdir -p "$DEST"
cp "$BIN" "$DEST/$EXE"
case "$PLATFORM" in win32-*) ;; *) strip "$DEST/$EXE" 2>/dev/null || true ;; esac
# Auf Apple Silicon muss jede Datei signiert sein; strip entfernt die Ad-hoc-Signatur des Linkers
case "$PLATFORM" in darwin-*) codesign --force --sign - "$DEST/$EXE" ;; esac

# Prüfen: läuft und hängt nur an Systembibliotheken
"$DEST/$EXE" --version | head -n 2
case "$PLATFORM" in
  darwin-*)
    EXTRA_LIBS="$(otool -L "$DEST/$EXE" | tail -n +2 | awk '{print $1}' | grep -v -E '^/usr/lib/|^/System/' || true)" ;;
  linux-*)
    EXTRA_LIBS="$(ldd "$DEST/$EXE" | awk '{print $1}' | grep -v -E '^(linux-vdso|/lib64/ld-linux|libc\.so|libm\.so|libpthread\.so|libdl\.so|librt\.so)' || true)" ;;
  win32-*)
    if command -v objdump >/dev/null; then
      EXTRA_LIBS="$(objdump -p "$DEST/$EXE" | awk '/DLL Name:/ {print $3}' | grep -v -i -E '^(kernel32|user32|advapi32|ws2_32|shell32|ole32|oleaut32|bcrypt|ntdll|api-ms-win-.*)\.dll$' || true)"
    else EXTRA_LIBS=""; echo "objdump fehlt, Abhängigkeiten unter Windows nicht geprüft"; fi ;;
esac
if [ -n "$EXTRA_LIBS" ]; then echo "osmium hängt an Bibliotheken außerhalb des Systems:" >&2; echo "$EXTRA_LIBS" >&2; exit 1; fi

# Lizenztexte für das Paket (THIRD-PARTY-NOTICES.md verweist darauf)
mkdir -p "$LIC"
cp "$WORK/osmium-tool/LICENSE.txt" "$LIC/osmium-tool.txt"
cp "$WORK/libosmium/LICENSE" "$LIC/libosmium.txt"
cp "$WORK/protozero/LICENSE.md" "$LIC/protozero.txt"
for p in "${PORTS[@]}"; do cp "$VCPKG_ROOT/installed/$TRIPLET/share/$p/copyright" "$LIC/$p.txt"; done

# Herkunft für die Stückliste (tools/release-info.mjs): welcher Lauf osmium gebaut hat und welche Ports vcpkg dafür
# installiert hat. Der Ordner liegt in vendor/ und damit im Cache des Release-Laufs, aber außerhalb der Ordner, die
# electron-builder ins Paket kopiert.
HER="$ROOT/vendor/herkunft/$PLATFORM"
mkdir -p "$HER"
if command -v sha256sum >/dev/null; then OSMIUM_SHA256=$(sha256sum "$DEST/$EXE" | awk '{print $1}')
else OSMIUM_SHA256=$(shasum -a 256 "$DEST/$EXE" | awk '{print $1}'); fi
{
  echo "GITHUB_RUN_ID=${GITHUB_RUN_ID:-}"
  echo "GITHUB_SHA=${GITHUB_SHA:-}"
  echo "BUILT_AT=$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  echo "TRIPLET=$TRIPLET"
  echo "OSMIUM_SHA256=$OSMIUM_SHA256"
} > "$HER/lauf.txt"
cp "$VCPKG_ROOT/installed/vcpkg/status" "$HER/vcpkg-status"
echo "Herkunft in $HER:"
cat "$HER/lauf.txt"
grep -E '^(Package|Version|Architecture|Feature|Status):' "$HER/vcpkg-status" || true
echo "Fertig: $DEST/$EXE"
