#!/usr/bin/env bash
# Baut osmium-tool als einzelne, statisch gelinkte Datei für die laufende Plattform (ADR-0005, Nachtrag Build).
# Die App legt sie im Paket unter resources/bin/<platform>-<arch>/ ab; dort sucht osmiumPath() in electron/regions.mjs.
#
# Aufruf:   tools/build-osmium.sh
# Ergebnis: vendor/osmium/<platform>-<arch>/osmium[.exe] und die Lizenztexte unter vendor/licenses/
#
# Braucht git, cmake, einen C++-Compiler (Xcode-Werkzeuge, build-essential oder Visual Studio) und vcpkg. vcpkg wird
# über VCPKG_ROOT oder VCPKG_INSTALLATION_ROOT gefunden (auf den Runnern von GitHub vorinstalliert). Lokal:
#   git clone https://github.com/microsoft/vcpkg ~/vcpkg && ~/vcpkg/bootstrap-vcpkg.sh -disableMetrics
#   VCPKG_ROOT=~/vcpkg tools/build-osmium.sh
# Die Abhängigkeiten sind dieselben wie im CI von osmium-tool, aber mit statischen Triplets, damit keine DLLs oder
# dylibs mitgeliefert werden müssen.
set -euo pipefail

# Feste Versionen; eine Änderung hier baut osmium im CI neu (der Cache-Schlüssel hängt am Inhalt dieser Datei)
OSMIUM_TOOL=v1.19.1
LIBOSMIUM=v2.23.1
PROTOZERO=v1.8.2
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
echo "osmium-tool $OSMIUM_TOOL für $PLATFORM (vcpkg-Triplet $TRIPLET)"

# Quellen
mkdir -p "$WORK"
fetch() { # Repository, Tag, Ordner
  if [ ! -d "$WORK/$3/.git" ] || [ "$(git -C "$WORK/$3" describe --tags --exact-match 2>/dev/null)" != "$2" ]; then
    rm -rf "${WORK:?}/$3"
    git clone --quiet --depth 1 --branch "$2" "https://github.com/$1.git" "$WORK/$3"
  fi
}
fetch osmcode/osmium-tool "$OSMIUM_TOOL" osmium-tool
fetch osmcode/libosmium "$LIBOSMIUM" libosmium
fetch mapbox/protozero "$PROTOZERO" protozero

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
echo "Fertig: $DEST/$EXE"
