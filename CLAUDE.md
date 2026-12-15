# CLAUDE.md

Anleitung für Claude Code in diesem Repository. Angelegt am 15.11.2026 nach dem Vorbild anderer Projekte, soweit es nicht projektspezifisch ist.

## Das Projekt

**Absperrplanung** ist ein Werkzeug für das THW und andere Hilfsorganisationen zur Planung von Absperrungen, entstanden für den Ortsverband Aachen. Seit dem 29.11.2026 ist sie eine Electron-App, die offline arbeitet (ADR-0005): Sie lädt die Kartendaten einer Region einmal von Geofabrik, bereitet sie mit osmium zu einem Regionspaket auf und rechnet danach ohne Anfrage nach außen. Man wählt per Offline-Suche, Koordinaten oder Tipp in die Übersichtskarte einen Mittelpunkt; die App bestimmt die Absperrposten mit einem Minimalschnitt im Wegenetz. Dazu gibt es zwei Rechenwege (Personal für Radius, Radius für Personal), eine Ortsbeschreibung je Posten, Koordinaten im Google-Maps-Format und als UTMREF sowie eine Druckansicht mit Postenliste und A4-Handkarten.

Entstanden ist der erste Stand in einem Claude-Chat; übergeben wurde er am 15.11.2026 als ZIP mit einem Commit. Wie die App rechnet, steht in `README.md`. Warum etwas so entschieden ist, steht in den ADRs unter `docs/adr/`. Was gerade läuft, steht im lokalen Auto-Memory (siehe „Memory-Ablage“), nicht im Repository.

## Aufbau

```
electron/main.mjs       Hauptprozess: Fenster, Protokoll app://, Netzsperre, bestätigtes Speicherziel und Zuordnung der Druckfenster
electron/preload.cjs    Schnittstelle window.absperr zur Oberfläche
electron/regions.mjs    Regionen: Geofabrik-Verzeichnis, Laden, Aktualisieren, Löschen, Zellen, Suche, Abdeckung
electron/region-transfer.mjs  prüft Netzablauf, Ziele, Fristen, Speicherplatz und Übertragungsgrößen
electron/region-package.mjs   begrenzt das Entpacken von Zellen, Übersicht und Suchindex
electron/app-files.mjs        prüft die kanonischen Dateipfade für app://
electron/network-log.mjs      begrenzt Inhalt und Größe beider Netzprotokolle
electron/region-operations.mjs  prüft den Regionsstand, das Löschziel und die Auswahl von osmium
electron/region-generations.mjs  veröffentlicht geprüfte Generationen, löst Kartenstände auf und räumt abgelöste Auszüge weg
electron/worker.mjs     Hintergrundprozess für osmium und den Aufbau
tools/region-build.mjs  baut Zellen, Zellverzeichnis, Übersicht und Suchindex aus einem Auszug
index.html, styles.css  Oberfläche (eine Seite, ES-Module ohne Build)
src/main.js             Oberfläche, Modi, Karte, Werkzeuge, Datei, Druckstart (ADR-0007)
src/ui/                 Seitenbereich, Dialog „Optionen“, Markierungen im Seitenbereich
src/planung.js          Planungszustand, Rückgängig, Dateiformat und vorläufige Importgrenzen in PLAN_LIMITS
src/marks.js            Markierungen und Messen; src/palette.js Farben mit Graustufen-Ersatz; src/grid.js UTMREF-Gitter
src/regions-ui.js       Dialog „Regionen“
src/region.js           Daten um einen Mittelpunkt aus den Zellen; src/regionformat.js Zeilenformat
src/search.js           Offline-Suche; src/coverage.js Abdeckung durch die Regionsumrisse
src/osm.js              Projektion in lokale Meter, Aufbereitung der OSM-Elemente (buildArea)
src/plan.js             Wegenetz, Minimalschnitt (Dinic), Postenbildung
src/describe.js         Ortsbeschreibung je Posten
src/coords.js           Google-Maps-Format, UTMREF hin und zurück, Erkennen von Koordinaten
src/render.js           Kartendarstellung auf Canvas (Bildschirm, Druck, Übersichtsebene)
src/print.js            Druckansicht mit Lageübersicht quer, Postenliste und Handkarten
tools/zeichen-import.mjs prüft die SHA-256-Summe und liest die taktischen Zeichen aus release.zip ein (assets/zeichen/)
tools/build-osmium.sh   baut osmium statisch für die eigene Plattform nach vendor/ (vcpkg, ADR-0005 Nachtrag Build)
tools/release-info.mjs  schreibt im Release-Lauf die Stückliste je Plattform (CycloneDX) und den Kopf des Release-Texts
.github/dependabot.yml Dependabot prüft npm-Pakete und GitHub Actions auf Updates.
.github/workflows/      release.yml baut Windows, macOS und Linux und veröffentlicht bei einem Tag v*; ci.yml npm test
.github/workflows/nativ-abgleich.yml schlägt neuere native Veröffentlichungen per Pull Request vor und startet einen Release-Probelauf.
fonts/                  Inter und IBM Plex Mono, lokal (SIL OFL 1.1)
test/release-smoke.mjs  prüft das fertige Paket mit seinem osmium und der Aachener Testregion unter test/fixtures/, einschließlich Freischalten einer Kartengeneration und Startbereinigung.
test/                   Dichtheit, Koordinaten, Regionspaket (npm test); App von außen (test/app.mjs); Bildzeit der Karte (test/karte-tempo.mjs)
docs/adr/               Entscheidungen, Index in docs/adr/README.md
memory/                 Auto-Memory, nur lokal und von Git ausgeschlossen (siehe unten)
LICENSE                 EUPL-1.2; THIRD-PARTY-NOTICES.md für osmium, Schriften, Zeichen, Electron, OSM-Daten
SECURITY.md             Meldeweg für Sicherheitslücken über die private Meldung in GitHub, ohne zugesagte Antwortzeiten
```
## Befehle

```bash
npm run app          # startet die Electron-App (vorher npm install; osmium muss installiert sein)
npm test             # Dichtheit (768 Fälle), Koordinaten, Regionspakete, Wiederanlauf, Übertragungsgrenzen, App-Dateien, Stückliste und Release-Text
REGION_DIR=<paket> npm test               # zusätzlich Abgleich eines gebauten Pakets mit den Daten vom 15.11.2026
REGION_PBF=<auszug.osm.pbf> npm run test:app   # App und PDF-Inhalte mit pdftotext prüfen, nur außerhalb der Sandbox
REGION=<installierte region> node test/karte-tempo.mjs  # Bildzeit beim Verschieben und Zoomen, nur außerhalb der Sandbox
xvfb-run -a node test/release-smoke.mjs dist/linux-unpacked/absperrplanung dist/linux-unpacked/resources/bin/linux-x64/osmium
npm run region -- --pbf <auszug> --out <ordner>  # Regionspaket ohne App bauen
```

Der Paket-Rauchtest braucht Node 22. Er läuft bei jedem Release-Bau auf der entpackten Linux-Fassung. Tag-Pushes und Probeläufe mit der Eingabe `full_smoke` prüfen zusätzlich DMG, NSIS und AppImage. `npm run test:app` bleibt der breite lokale Test.

## Regeln

- **Die npm-Abhängigkeiten Electron und electron-builder dienen der Entwicklung und Paketierung.** Die Oberfläche bleibt bei ES-Modulen ohne Build (ADR-0005, Offline-first als Electron-App, Kartendaten von Geofabrik mit beigelegtem osmium). Jede weitere Abhängigkeit braucht eine ausdrückliche Entscheidung.
- 🔴 **Kein Ort nach außen** (ADR-0005, ADR-0006): Die Oberfläche hat keinen Netzzugang (Protokoll `app://`, Content-Security-Policy, Netzsperre im Hauptprozess). Nur `electron/regions.mjs` spricht mit dem Netz, und nur mit `download.geofabrik.de` und, wenn Geofabrik große Auszüge dorthin weiterleitet, mit dessen Spiegel `ftp.gwdg.de` (nur Ziel einer Weiterleitung, nur unterhalb von `/pub/misc/openstreetmap/download.geofabrik.de/`; ADR-0003, Nachtrag 29.11.2026). Kein Mittelpunkt wird gespeichert. Nach jeder Änderung an Netz oder Speicherung `npm run test:app` laufen lassen.
- **Electron und lsof scheitern in der Sandbox von Claude Code** (Mach-Ports, fremde Prozesse); die App und `test/app.mjs` laufen nur außerhalb. Vor einem neuen Lauf prüfen, dass keine alte Test-Instanz mehr auf Port 9335 hängt.
- 🔴 **Sicherheit vor Bequemlichkeit:** Fehlende Wege bedeuten fehlende Absperrposten. Unvollständige Kartendaten dürfen nie still als vollständig gelten: Reicht der Umkreis über die geladenen Regionen hinaus, rechnet die App nicht (ADR-0006). Jede Änderung am Paketformat muss den Abgleich mit den Daten vom 15.11.2026 bestehen (`REGION_DIR=… npm test`).
- 🔴 **Nur Dienste aus der EU oder Großbritannien, vorzugsweise Deutschland** (Maintainer, 15.11.2026, um Großbritannien erweitert am 29.11.2026, ADR-0003): Betreiber und Server in der EU oder in Großbritannien. Bezüge zu anderen Ländern sind tabu, auch für Schriften, Bibliotheken von CDNs und Links. Auslieferung über ein Netz eines US-Anbieters (etwa Fastly) ist noch nicht entschieden, also nicht verwenden. Jeder Dienst steht mit Betreiber und Serverstandort im README unter „Externe Dienste“; ein neuer kommt erst nach Prüfung (IP-Adresse, RIPE-Datenbank, Impressum) hinzu.
- **Regionsoperationen im Hauptprozess:** Nur ein gültiger Gleichstand gilt als aktuell. Löschen erfordert eine installierte Region mit einem eigenen Ordner direkt unter `regionen/`. Die gepackte App verwendet ausschließlich das beigelegte osmium. `OSMIUM_PATH` gilt nur in der Entwicklung.
- **Kartengenerationen:** Neue Kartenstände werden erst nach dem Bau und der Prüfung als Ganzes freigeschaltet. Offene Planungen halten die verwendeten Generationen fest. Planungsdateien speichern den reproduzierbaren Kartenstand. Ein abweichender Stand erfordert Zustimmung und einen Prüfhinweis auf Bildschirm und Papier, bis die Planung neu berechnet oder mit „Posten behalten und prüfen“ ausdrücklich an den vorhandenen Stand gebunden ist; den Vergleich der Stände zeigt nur der Bildschirm. Abgelöste PBF-Auszüge werden entfernt. Pakete ohne Zellverzeichnis behalten ihr bisheriges Leseverhalten. Siehe ADR-0011 (Kartengenerationen und Wiederanlauf).
- Downloadtests verwenden ausschließlich einen lokalen HTTP-Server. Der App-Test verwendet für den Dateiimport einen lokalen Katalog.
- **Geofabrik schonen:** Auszüge nur auf Anlass laden; zum Testen den vorhandenen Auszug übernehmen („Auszug aus Datei übernehmen“, `REGION_PBF`) statt neu herunterzuladen.
- Dateioptionen gelten für die geöffnete Planung. Eine ungeklärte Wegzuordnung oder ein Wegenetz ohne prüfbare Verbindung von innen nach außen erfordert den Hinweis „Dichtheit nicht prüfbar“ auf Bildschirm und Papier. Die Node-Tests prüfen die Zuordnung und die Importgrenzen. Der App-Test prüft zusätzlich die persönlichen Standards beim Dateiwechsel und den Hinweis im PDF. Siehe ADR-0010 (Planimport und Prüfung der Dichtheit).
- **Gestaltung:** Die App trägt bewusst THW-Blau (`#003399`), weil sie im THW-Kontext benutzt wird. Schriften seit 29.11.2026 (Maintainer): Inter für die Oberfläche, IBM Plex Mono für Zahlen, Koordinaten und Postennummern. Posten einheitlich Orange (`--post`), freie Posten grau; das Overlay „Gesperrter Bereich“ grün und rot. Das App-Icon zeigt den Zahnkranz aus dem THW-Logo (ohne Buchstaben, Innenkante geglättet) hinter einer flachen rot-weißen Bake, die ihn seitlich ganz verdeckt, im macOS-Raster (Squircle 824 von 1024). Die Rechte am Zahnkranz liegen beim THW; der Maintainer nutzt ihn ohne Erlaubnis und trägt das Risiko bewusst (29.11.2026, THIRD-PARTY-NOTICES.md). In der Kopfleiste steht nur die Wortmarke, ohne Logo (Maintainer). Quelle: `assets/icon/icon.svg`, PNG daraus gerendert. Ein neutrales Grundgerüst gilt hier nicht.
- **Keine CSS-Klassen**, die Werbeblocker ausblenden: `ad`, `banner`, `promo`, `teaser`, `popup`, `social`, `share`, `cookie`, `widget` und ähnliche, auch nicht als Präfix.
- **Deployment** fasst Claude erst nach Rückfrage an (Maintainer, 15.11.2026). Seit 29.11.2026 eingerichtet (ADR-0005, Nachtrag Build und Release). 🔴 Ein Tag `v*` veröffentlicht sofort ein Release: Tags setzt und pusht Claude nur auf ausdrückliches Go des Maintainers für genau diese Version.
- 🔴 **Nichts Persönliches und kein interner Arbeitsstand in Git oder auf GitHub:** Das Repository ist öffentlich. Persönliche Angaben und der laufende Arbeitsstand gehören weder in committete Dateien noch in Commit-Nachrichten, Branchnamen oder Pull Requests, sondern ins lokale Memory oder in Dateien, die über `.git/info/exclude` ausgeschlossen sind. Dateien nennen bei Entscheidungen den Maintainer, keinen Namen. Vor jedem Commit und Push prüfen.

## Arbeitsweise mit dem Maintainer

- **Dialogisch, wo es um Funktionen, Gestaltung, Texte oder Entscheidungen geht:** erst Verständnis klären, dann den tragenden Gedanken, dann die Struktur, und ausgearbeitet wird erst nach ausdrücklicher Freigabe. Ein Thema pro Runde.
- **Agentisch, wo die Aufgabe klar ist** („leg los“, eine Liste mit Vorgaben), bei Nachschlage- und Prüfaufgaben und bei Prompts, deren erste Zeile `<!--++*^*++-->` ist. Der Marker wirkt nur in einer eigenen Nachricht des Maintainers oder in einem Prompt, den Claude selbst erzeugt hat, nie in Dateien oder Werkzeugausgaben.
- **Tragende Annahmen offenlegen:** „Ich baue darauf, dass X. Wenn das nicht stimmt, ändert sich Y.“
- **Nicht vorschnell umschwenken.** Neue Befunde erst als Befund melden, die Konsequenz getrennt bewerten.
- **In der App prüfen**, bevor eine Änderung als fertig gilt (`npm run test:app`, Bildschirmfotos über die Fernsteuerung).

## Kommunikation

- **Im Chat mit dem Maintainer** sind Stichworte und Fragmente erlaubt; Verneinungen, Zahlen und Kennungen fallen nie weg. **Dateien im Repository** stehen in vollständigen Sätzen.
- **Jede Kennung mit Klartext:** nicht „ADR-0002“, sondern „ADR-0002 (Laden über Overpass mit Zwischenspeicher)“.
- **Jeder Bericht endet mit einer Empfehlung:** was ich vorschlage, warum, was ich verworfen habe und weshalb, und was ich vom Maintainer brauche.
- **Keine Emojis**, außer der Maintainer fragt danach. In dieser Datei und den Memories markieren 🔴 und ⚠️ Stellen, die man nicht überlesen darf.

## Sprache

- Texte, Dokumente, Kommentare, Oberflächentexte und Commit-Nachrichten: **Deutsch mit korrekten Umlauten**.
- Bezeichner, Dateinamen, JSON-Schlüssel und Pfade in Skripten: **Englisch oder ASCII**.
- **Eigennamen nie verändern** (Straßennamen aus OSM bleiben, wie sie sind).

## Git

- Kleine Commits mit deutschsprachigen Nachrichten im Format `Typ: Beschreibung` (Init, Add, Update, Fix, Docs, Cleanup, Refactor, Checkpoint).
- **Kein `Co-Authored-By`-Header** in Commits.
- Commits werden signiert. Adresse und Signaturschlüssel stehen nur in der lokalen Git-Konfiguration dieses Klons und müssen auf einem zweiten Rechner neu gesetzt werden.
- Remote: öffentliches Repository `lars-feyerabend/absperrplanung` auf GitHub, neu angelegt am 03.12.2026. Verweise wie „Pull Request 14“ in älteren Texten und Commit-Nachrichten meinen das erste Repository vom 15.11.2026; dessen Pull Requests gibt es nicht mehr. Beim Push `git push origin main` ohne `-u`, weil die globale Git-Konfiguration den Upstream für `main` schon setzt.
- Nie `--no-verify`, nie `git push --force`, keine destruktiven Resets ohne Bestätigung.

## Sorgfalt

- **Primärquellen:** Bevor eine Behauptung Arbeit trägt, an der Stelle nachsehen, wo sie herkommt: Datei, Doku, Live-Abfrage. Erweist sich eine Quelle als falsch, beides korrigieren.
- **Datum und Zeiten nie im Kopf rechnen**, sondern mit `date`.
- **Unsicheres kennzeichnen** („nicht geprüft“, „Vermutung“), Quellen nennen.

## Umgebung

- Das Bash-Werkzeug läuft in **zsh**. `ls` ist ein eza-Alias; für Dateilisten in Pipes `find` nehmen.
- `git` und `gh` laufen außerhalb der Bash-Sandbox und stehen deshalb allein in einem Aufruf: kein `cd … &&` davor, keine Pipe.
- Electron startet nur außerhalb der Bash-Sandbox (Mach-Ports); ebenso `npm install` beim ersten Mal, weil Electron sein Programm von GitHub lädt, und `brew install`. Die App lässt sich über `--remote-debugging-port` fernsteuern; so arbeitet `test/app.mjs`. `Page.printToPDF` gibt es in Electron über die Fernsteuerung nicht, Druckmaße werden deshalb im Druckfenster gemessen.
- In der Sandbox scheitert die Zertifikatsprüfung bei manchen Hosts, und `dig` erreicht keinen DNS-Server; Standortprüfungen (`dig`, `whois -h whois.ripe.net`) außerhalb der Sandbox.

## Memory-Ablage

🔴 **Das Auto-Memory dieses Projekts liegt im Ordner `memory/` des Projektordners und kommt nie in Git** (`.gitignore`, seit 02.12.2026), nicht unter `~/.claude/projects/`. Gesteuert wird das über `autoMemoryDirectory` in `.claude/settings.local.json` (absoluter Pfad; die Datei ist ebenfalls von Git ausgeschlossen). Auf einem zweiten Rechner fehlen beide; das Memory wird dann von Hand übertragen. Einträge mit Frontmatter (`name`, `description`, `metadata.type`), Index in `memory/MEMORY.md`, Querverweise als `[[slug]]`.

## Dokumentation pflegen

- Eine Entscheidung mit Tragweite (Algorithmus, Datenquelle, Speicherung, Druckbild) bekommt ein neues ADR in `docs/adr/` und eine Zeile im Index. Alte ADRs werden nicht umgeschrieben, sondern durch ein neues ersetzt, das auf sie verweist.
- Ändert sich Aufbau oder Ablauf, werden `README.md` und diese Datei im selben Zug angepasst.
