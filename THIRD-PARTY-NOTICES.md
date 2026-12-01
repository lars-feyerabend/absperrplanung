# Bestandteile und Daten anderer

Die Absperrplanung selbst steht unter der EUPL-1.2 (Datei `LICENSE`). Diese Bestandteile und Daten stammen von anderen und behalten ihre eigenen Lizenzen.

| Bestandteil | Wofür | Lizenz | Quelle |
|---|---|---|---|
| osmium-tool | Filtern der Kartendaten und Einspielen der Änderungsdateien (wird den fertigen Builds als eigenes Programm beigelegt und von der App nur aufgerufen) | GNU GPL Version 3 | https://github.com/osmcode/osmium-tool (Copyright Jochen Topf) |
| Inter | Schrift der Oberfläche und des Ausdrucks (`fonts/inter-*.woff2`, variable Fassung, Untermengen Latin und Latin Extended aus dem Paket `@fontsource-variable/inter`) | SIL Open Font License 1.1 (`fonts/OFL-Inter.txt`) | https://github.com/rsms/inter |
| IBM Plex Mono | Schrift für Zahlen, Koordinaten und Postennummern (`fonts/ibm-plex-mono-*.woff2`, Schnitte 400, 500 und 600 aus dem Paket `@fontsource/ibm-plex-mono`) | SIL Open Font License 1.1 (`fonts/OFL-IBM-Plex-Mono.txt`) | https://github.com/IBM/plex |
| Bibliotheken in osmium | osmium ist statisch gebaut und enthält libosmium (Boost Software License 1.0), protozero (BSD-2-Clause), Boost.ProgramOptions (Boost Software License 1.0), lz4 (BSD-2-Clause), zlib (zlib-Lizenz), bzip2 (bzip2-Lizenz), expat (MIT) und nlohmann/json (MIT) | jeweils eigene, Texte im Build unter `resources/licenses/` | https://github.com/osmcode/libosmium, https://github.com/mapbox/protozero, https://www.boost.org, https://github.com/lz4/lz4, https://zlib.net, https://sourceware.org/bzip2, https://github.com/libexpat/libexpat, https://github.com/nlohmann/json |
| Electron | Hülle der Desktop-App | MIT (`node_modules/electron/dist/LICENSE`) | https://github.com/electron/electron |
| Taktische Zeichen | Zeichen für Markierungen in Karte und Ausdruck (`assets/zeichen/`, 996 Zeichen als farbige PNG mit 256 Pixeln aus `release.zip` von v2.0.1, unverändert, nur umbenannt) | gemeinfrei, CC0 1.0 (die fertigen Zeichen; der Code des Projekts steht unter CC BY 4.0, die Beschriftung der Zeichen ist in Roboto Slab Bold gesetzt, Apache 2.0) | https://github.com/jonas-koeritz/Taktische-Zeichen (Jonas Köritz und Mitwirkende) |
| Zahnkranz des THW-Logos | Zahnrad im App-Icon (`assets/icon/icon.svg` und die PNG daraus); nur die Außenkontur, ohne Buchstaben, Innenkante geglättet | Rechte bei der Bundesanstalt Technisches Hilfswerk; keine Erlaubnis eingeholt, das Risiko trägt der Maintainer bewusst (Entscheidung vom 29.11.2026) | https://www.thw.de/ (Logo der Website) |
| Chromium und weitere Bestandteile von Electron | Darstellung der Oberfläche | verschiedene, aufgeführt in `LICENSES.chromium.html` im Electron-Paket | https://www.chromium.org |

## Kartendaten

Die Kartendaten stammen aus OpenStreetMap und stehen unter der Open Database License (ODbL) 1.0: © OpenStreetMap-Mitwirkende, https://www.openstreetmap.org/copyright. Die App lädt sie als Auszug von der Geofabrik GmbH (Karlsruhe) und bereitet sie auf dem eigenen Rechner auf. Das Repository enthält zwei Testdatensätze um den THW OV Aachen: die gespeicherte Abfrage unter `test/daten/` (15.11.2026) und den Ausschnitt `test/fixtures/aachen.osm.pbf`, erzeugt mit `osmium extract` und dem Umriss `aachen.poly` aus dem Geofabrik-Auszug für den Regierungsbezirk Köln (Datenstand 28.11.2026). Für beide gilt die ODbL 1.0. Die App-Pakete enthalten keine Testdaten.

## Pflichten beim Weitergeben der Builds

- osmium-tool: Der Lizenztext der GPL Version 3 liegt dem Build unter `resources/licenses/osmium-tool.txt` bei. Der Quellcode ist der Tag v1.19.1 von https://github.com/osmcode/osmium-tool; wie er gebaut wird, steht in `tools/build-osmium.sh` in diesem Repository.
- Die Bibliotheken in osmium: Ihre Lizenztexte liegen dem Build unter `resources/licenses/` bei.
- Electron und Chromium: Die Lizenzdateien aus dem Electron-Paket liegen dem Build bei.
- Diese Datei und `LICENSE` liegen dem Build bei.

Rechtlich geprüft ist diese Zusammenstellung nicht.
