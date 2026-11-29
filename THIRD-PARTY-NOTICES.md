# Bestandteile und Daten anderer

Die Absperrplanung selbst steht unter der EUPL-1.2 (Datei `LICENSE`). Diese Bestandteile und Daten stammen von anderen und behalten ihre eigenen Lizenzen.

| Bestandteil | Wofür | Lizenz | Quelle |
|---|---|---|---|
| osmium-tool | Filtern der Kartendaten und Einspielen der Änderungsdateien (wird den fertigen Builds als eigenes Programm beigelegt und von der App nur aufgerufen) | GNU GPL Version 3 | https://github.com/osmcode/osmium-tool (Copyright Jochen Topf) |
| Barlow, Barlow Condensed | Schriften der Oberfläche und des Ausdrucks (`fonts/`) | SIL Open Font License 1.1 (`fonts/OFL.txt`) | https://github.com/jpt/barlow |
| Electron | Hülle der Desktop-App | MIT (`node_modules/electron/dist/LICENSE`) | https://github.com/electron/electron |
| Taktische Zeichen | Zeichen für Markierungen in Karte und Ausdruck (`assets/zeichen/`, 996 Zeichen als PNG mit 256 Pixeln, farbig und als Druckfassung, aus `release.zip` von v2.0.1, unverändert, nur umbenannt) | gemeinfrei, CC0 1.0 (die fertigen Zeichen; der Code des Projekts steht unter CC BY 4.0, die Beschriftung der Zeichen ist in Roboto Slab Bold gesetzt, Apache 2.0) | https://github.com/jonas-koeritz/Taktische-Zeichen (Jonas Köritz und Mitwirkende) |
| Chromium und weitere Bestandteile von Electron | Darstellung der Oberfläche | verschiedene, aufgeführt in `LICENSES.chromium.html` im Electron-Paket | https://www.chromium.org |

## Kartendaten

Die Kartendaten stammen aus OpenStreetMap und stehen unter der Open Database License (ODbL) 1.0: © OpenStreetMap-Mitwirkende, https://www.openstreetmap.org/copyright. Die App lädt sie als Auszug von der Geofabrik GmbH (Karlsruhe) und bereitet sie auf dem eigenen Rechner auf. Das Repository und die Builds enthalten keine Kartendaten, außer einer gespeicherten Abfrage um den THW OV Aachen für die Tests (`test/daten/`, Stand 15.11.2026).

## Pflichten beim Weitergeben der Builds

- osmium-tool: Lizenztext der GPL Version 3 und ein Verweis auf den Quellcode derselben Version liegen dem Build bei.
- Electron und Chromium: Die Lizenzdateien aus dem Electron-Paket liegen dem Build bei.
- Diese Datei und `LICENSE` liegen dem Build bei.

Rechtlich geprüft ist diese Zusammenstellung nicht.
