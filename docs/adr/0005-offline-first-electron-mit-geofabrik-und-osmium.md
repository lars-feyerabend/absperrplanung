# ADR-0005: Offline-first als Electron-App, Kartendaten von Geofabrik mit beigelegtem osmium

- **Status:** Angenommen; Paketformat gemessen und festgelegt (Nachtrag 29.11.2026), umgesetzt auf dem Branch `offline-electron`; Build und Release festgelegt (Nachtrag Build und Release, 29.11.2026), Signatur weiter offen
- **Datum:** 29.11.2026
- **Entschieden von:** Maintainer (offline-first, Electron, kein lokales Hosting, Kartendaten direkt von Geofabrik mit beigelegtem osmium); Varianten, Messungen und Abwägung von Claude
- **Quelle:** Sitzung vom 29.11.2026; Messungen im Browser der Vorschau und mit osmium-tool 1.19.1 am Auszug Regierungsbezirk Köln (Geofabrik, Stand 28.11.2026, 21:20 UTC)
- **Ersetzt teilweise:** ADR-0001 (statische Web-App ohne Abhängigkeiten, Kartendaten live)

## Kontext

Der Maintainer möchte die App breiter verfügbar machen, und zwar auf drei Wegen. Erstens im Ortsverband Aachen, etwa für die Ausbildung; das Hosting wird dort geklärt. Zweitens für technisch versierte Mitglieder von Hilfsorganisationen, die aus einem guten README selbst ableiten, was sie brauchen. Drittens, nur wenn es leicht aus den ersten beiden abfällt, für Nutzer ohne technische Vorkenntnisse.

Der Rahmen ist die Sicherheitslage: Abzusperrende Bereiche sind eine wichtige Information für Saboteure feindlich gesinnter Staaten, und die App darf daran nichts verschlechtern. Russland und asiatische Länder sind ausgeschlossen, die USA stehen auf der Kippe, die EU und Deutschland gelten als sicher (ADR-0003 mit Nachtrag vom 29.11.2026).

**Befund zum Laden beim Start**, gemessen am 29.11.2026 zwischen 10:00 und 10:10 Uhr um den OV Aachen in einem Browser ohne Zwischenspeicher:

- Die beiden Overpass-Server von FOSSGIS beantworteten die meisten Abfragen sofort mit HTTP 502 („at capacity … request queue is full“), auch eine winzige Testabfrage.
- Eine angenommene Abfrage lieferte nach 42 s 6,44 MB mit 8 737 Elementen; der Download selbst dauerte 0,3 s. Auf einem freien Server braucht dieselbe Abfrage 14 bis 18 s (ADR-0002), der Rest war Warteschlange.
- `overpass.private.coffee` antwortete wie schon am 15.11.2026 nie.
- Der erste Start der App endete nach 70 s mit einer Fehlermeldung und ohne Karte.
- Nach Ankunft der Daten rechnet die App zusammen weniger als 60 ms (Einlesen, Aufbereitung, Wegenetz, Schnitt).

Außerdem sendet heute jede Planung den Mittelpunkt auf sechs Nachkommastellen, die Uhrzeit und die IP-Adresse an FOSSGIS sowie den Suchtext an komoot. Der gewählte Sperrradius verlässt den Rechner nicht, weil die Abfrage immer pauschal 1,7 km holt.

**Größe der Kartendaten**, gemessen am Regierungsbezirk Köln (zu ihm gehört Aachen). Es sind Größen im OSM-Format PBF mit allen Tags und ohne räumlichen Index, also eine Größenordnung und nicht die spätere Paketgröße. NRW und Deutschland sind linear hochgerechnet, außer beim Rohauszug.

| Variante | Regierungsbezirk Köln | NRW | Deutschland |
|---|---|---|---|
| Rohauszug von Geofabrik | 226 MB | 919 MB | 4,9 GB |
| wie die heutige Abfrage, mit Gebäuden | 188 MB | etwa 765 MB | etwa 4,1 GB |
| ohne Gebäude (Straßen, Landnutzung, Wasser, Bahn, Adresspunkte) | 88 MB | etwa 360 MB | etwa 1,9 GB |
| nur Straßen | 48 MB | etwa 195 MB | etwa 1 GB |

Die Gebäude allein haben 99 MB. 1,03 Millionen Gebäude im Regierungsbezirk tragen eine Hausnummer, die die Ortsbeschreibung braucht. Die täglichen Änderungsdateien von Geofabrik hatten in den letzten sieben Tagen für ganz Deutschland 4,8 bis 7,1 MB, für den Regierungsbezirk Köln in einer Stichprobe 0,15 MB.

## Entscheidung

1. **Offline-first:** Nach dem Herunterladen einer Region arbeitet die App ohne Anfrage nach außen. Der Einsatzort verlässt das Gerät nicht.
2. **Electron-App:** Die App wird als gepackte Anwendung über die Releases auf GitHub verteilt; wer will, baut sie aus dem Quellcode selbst. Lokales Hosting ist keine Option für Nutzer, weil es zusätzliche Software und technisches Verständnis verlangt.
3. **Verwaltung in der Oberfläche:** Regionen herunterladen, ihren Stand sehen, aktualisieren und löschen geschieht vollständig in der App.
4. **Kartendaten direkt von Geofabrik:** Die App lädt den Auszug einer Region einmal von der Geofabrik GmbH (Karlsruhe; Downloadserver bei Hetzner in Finnland, geprüft am 29.11.2026 über die RIPE-Datenbank) und hält ihn mit den Änderungsdateien von Geofabrik aktuell. Ein beigelegtes osmium-tool spielt die Änderungen ein (`osmium apply-changes`) und filtert die benötigten Daten heraus (`osmium tags-filter`); daraus baut die App ihr eigenes, räumlich gegliedertes Format. Es gibt keinen eigenen Server und keinen eigenen Ablageort für Pakete.
5. **Die Karte zeichnet die App weiter selbst**, ohne Kachelserver. Dunkelmodus und Druck bleiben, wie sie sind.
6. **Kein Online-Rückfall** (Maintainer, 29.11.2026): Ohne geladene Region plant die App nicht. Overpass (ADR-0002) und Photon (ADR-0003) entfallen mit dem Umbau, auch die Rückwärtssuche zu einem gesetzten Punkt. Grund: Genau dieser Weg schickt den Einsatzort an Dritte, er war am 29.11.2026 unzuverlässig, und ein zweiter Datenweg müsste doppelt gepflegt und getestet werden. Eine ganze Region lässt sich in einem Rutsch laden, etwa NRW, sodass ein Einsatz außerhalb der geladenen Region selten ist.
7. **Gebäude kommen ins Paket** (Maintainer, 29.11.2026). Den Rohauszug lädt die App ohnehin ganz, die Gebäude kosten also keinen zusätzlichen Download, sondern nur Platz auf der Platte (für den Regierungsbezirk Köln etwa 100 MB nach PBF gemessen) und etwas Umbau- und Zeichenzeit. Sie erleichtern die Orientierung am Bildschirm und auf den Handkarten. In der Übersichtskarte blendet der Renderer sie aus.
8. **Erst unsigniert** (Maintainer, 29.11.2026): Die ersten Builds erscheinen ohne Signatur. Das README erklärt mit Bildern, wie man die App unter macOS und Windows beim ersten Start freigibt. Eine Signatur lohnt sich erst, wenn der dritte Nutzungsweg wirklich kommt; dann entscheidet der Maintainer über die Kosten (nach Claudes Stand etwa 99 USD im Jahr für Apple, für Windows je nach Zertifikat etwa 10 USD im Monat bis einige hundert Euro im Jahr, nicht geprüft). Ohne Signatur gibt es auf dem Mac keine automatischen Updates.
9. **Lizenz EUPL-1.2** (Maintainer, 29.11.2026): Wer die App verändert und weitergibt, muss den Code offenlegen. Die EUPL hat eine amtliche deutsche Fassung und ist mit der GPL verträglich. osmium-tool (GPL-3.0) und die Schriften (SIL OFL 1.1; seit 29.11.2026 Inter und IBM Plex Mono statt Barlow) behalten ihre Lizenzen; ihre Lizenztexte liegen der App bei. Rechtlich geprüft ist das nicht.

## Verworfene Alternativen

- **Weiter online mit öffentlichen Diensten:** Der Betrieb bliebe schmal, aber die öffentlichen Server sind unzuverlässig (Befund oben), und jede Planung hinterlässt eine Spur bei Dritten.
- **Eigene Overpass-Instanz:** verlangt den Betrieb eines Datenbankservers und lässt sich auf die Wege 2 und 3 nicht übertragen.
- **Vorgerenderte Kacheln als Hintergrund:** Sie beschleunigen nur das Kartenbild, nicht die Posten, weil ein Bild keine Verknüpfung der Straßen enthält. Die schnellen Quellen (`tile.openstreetmap.org`, CARTO) werden über Fastly (USA) ausgeliefert, der Dunkelmodus ginge verloren, der Druck bräuchte hochaufgelöste Kacheln, und Kacheln vorab massenhaft zu laden ist nach den Nutzungsregeln untersagt.
- **Fertige Pakete aus einem eigenen Bau-Lauf** (wöchentlich aus Geofabrik gebaut, abgelegt auf GitHub Releases oder einem eigenen Webspace): Die Downloads wären kleiner, aber es bräuchte eine Pipeline und einen Ablageort, und der Download läge bei GitHub (USA) oder verlangte einen eigenen Webspace.
- **Lokales Hosting** (die App über einen lokalen Server im Browser): verlangt zusätzliche Software und technisches Verständnis.
- **Ein PBF-Leser in JavaScript statt osmium:** Es gäbe kein Programm je Plattform und keine Frage zur GPL, aber das Einspielen von Änderungen wäre teurer Eigenbau.

## Folgen

- ADR-0001 ist teilweise ersetzt: Die App ist keine statische Seite ohne Abhängigkeiten mehr, Electron und osmium kommen hinzu. Bis zum Umbau gilt der heutige Stand.
- Beim ersten Laden einer Region fallen große Downloads an: 226 MB für den Regierungsbezirk Köln (115 s gemessen), 919 MB für NRW. Danach genügen die Änderungsdateien.
- Regionen gibt es nur in den Zuschnitten von Geofabrik.
- Die Adresssuche läuft offline über die Adressen und benannten Einrichtungen im Paket statt über Photon und ist weniger fehlertolerant.
- osmium-tool steht unter der GPL Version 3; so steht es im README des Projekts (geprüft 29.11.2026), Homebrew führt es abweichend als „GPL-3.0-or-later“. Die App liefert Lizenztext und Verweis auf den Quellcode mit. Das Projekt selbst hat eine Datei `LICENSE` mit dem amtlichen englischen Text der EUPL-1.2; alle Sprachfassungen sind gleichwertig (Artikel 13).
- Unsignierte Builds lösen beim Start unter macOS und Windows Warnungen aus oder werden blockiert; das README muss den ersten Start deshalb Schritt für Schritt zeigen.
- Am fertigen Build ist zu prüfen, dass weder Electron noch ein Updater Verbindungen öffnen, außer zu Geofabrik.
- Geofabrik kommt mit dem Umbau in die Liste „Externe Dienste“ im README.
- Releases, Build-Pipeline und Signatur sind Deployment und geschehen nur nach Freigabe des Maintainers.

## Nachtrag 29.11.2026: Paketformat, gemessen

Die Probe (Schritt 0 des Umbauplans) hat das Format festgelegt; Code in `tools/region-build.mjs`, `src/regionformat.js` und `src/region.js`.

- **Aufbau:** `osmium tags-filter` mit denselben Merkmalen wie die frühere Overpass-Abfrage, dann `osmium export` (jeder Weg genau einmal als Linie, Multipolygone als Flächen). Ein Skript verteilt die Objekte auf Zellen von etwa 4 × 4 km und legt eine Übersichtsebene und einen Suchindex an. Alles ist brotli-komprimiert.
- **Genauigkeit:** Straßen, Bahn, Gewässerlinien und Knoten bleiben auf 1e-7 Grad wie in OSM, damit gemeinsame Knoten gemeinsam bleiben. Gebäude und Flächen stehen auf 1e-6 Grad (etwa 10 cm), leicht vereinfacht (Gebäude 0,3 m, Flächen 1 m). Gebäudeadressen sind eigene Punkte am Schwerpunkt des vollen Umrisses, damit die Vereinfachung keine Hausnummer verschiebt.
- **Gemessen am Regierungsbezirk Köln** (Auszug vom 28.11.2026): Zellen 116 MB, Übersicht 1,6 MB, Suchindex 5,7 MB; Aufbau 65 s; Laden um den OV Aachen 136 ms (Node, lokale Platte). Erste Fassung mit gzip und 2 × 2 km: 194 MB.
- **Abgleich mit den Overpass-Daten vom 15.11.2026:** keine Straße und kein Gebäude fehlt, die Posten sind über alle 101 Radien gleich, alle 143 Ortsbeschreibungen gleich, der Dichtheitstest findet kein Leck. Gefunden und behoben wurden dabei zwei Ursachen fehlender Wege: geschlossene Wege mit `area=yes`, die osmium nur als Fläche liefert, und Wege 1 bis 3 m hinter der Grenze von 1,7 km (Overpass misst auf der Kugel; der Lader nimmt 10 m Zuschlag).
- **Rohauszug bleibt** (Maintainer, 29.11.2026): Die App behält den Auszug von Geofabrik (Köln 226 MB), damit eine Aktualisierung nur die täglichen Änderungsdateien laden muss (Köln etwa 0,15 MB je Tag). Platzbedarf je Regierungsbezirk damit etwa 350 MB. `osmium apply-changes` brauchte für eine Tagesänderung 3 s; danach baut die App das Paket vollständig neu. Die Nummer der letzten Änderung führt die App in `meta.json`, weil sie nach dem Einspielen nicht mehr im Auszug steht.
- **Verworfen:** Lange Wege über Zellgrenzen zu entdoppeln brächte noch etwa 10 %, macht Bauskript und Lader aber deutlich komplizierter. Nur einen gefilterten Auszug zu behalten spart 38 MB, kann aber bei neuen Wegen Lücken erzeugen.
- **osmium unter Windows** ist nach Recherche machbar: conda-forge bietet osmium-tool 1.19.1 für Windows x64, und das CI des osmium-Projekts baut unter Windows x64 und arm64 mit vcpkg. Getestet ist das nicht.

## Nachtrag 29.11.2026: Build und Release

Entschieden vom Maintainer (Plattformen, Sichtbarkeit, Installationsform, Ablauf); Umsetzung und Werkzeugwahl von Claude.

- **Plattformen:** Windows x64, macOS Apple Silicon und Linux x64. Ein Intel-Mac ist nicht dabei, weil GitHub dafür kaum noch Runner anbietet.
- **osmium wird selbst gebaut** (`tools/build-osmium.sh`): osmium-tool v1.19.1 mit libosmium v2.23.1 und protozero v1.8.2, die übrigen Bibliotheken über vcpkg mit statischen Triplets. So ist osmium eine einzelne Datei, die nur an Systembibliotheken hängt (unter Linux mit statischer libstdc++, gebaut auf Ubuntu 22.04 für ältere glibc). Die Fassung aus Homebrew taugt nicht, weil sie an Boost und lz4 aus Homebrew hängt; conda-forge wäre eine zweite Quelle mit eigenen Bibliotheken je Plattform gewesen.
- **Paketieren mit electron-builder:** Windows als NSIS-Installer ohne Adminrechte (`oneClick`, `perMachine: false`), macOS als DMG mit Ad-hoc-Signatur (`identity: "-"`, verhindert auf Apple Silicon die Meldung „beschädigt“), Linux als AppImage. osmium liegt im Paket unter `resources/bin/<plattform>-<arch>/`, die Lizenztexte unter `resources/licenses/`. Keine Dateien für automatische Updates.
- **Release über GitHub Actions** (`.github/workflows/release.yml`): Ein Tag `v*` baut alle drei Plattformen und veröffentlicht das Release direkt mit Prüfsummen (Maintainer: kein Entwurf). Der Tag muss zur Version in `package.json` passen. „Run workflow“ ist ein Probelauf ohne Release. vcpkg ist auf einen Tag festgelegt, gebautes osmium bleibt im Cache, bis sich Skript oder vcpkg-Tag ändern.
- **Sichtbarkeit:** Das Repository wird zum ersten Release öffentlich; die Umstellung macht der Maintainer bei GitHub.
- **Geprüft am 29.11.2026:** osmium für macOS arm64 lokal gebaut (nur `libc++` und `libSystem`), DMG gebaut, die gepackte App ohne Homebrew im Suchpfad gestartet und Liechtenstein geladen und aufbereitet. Damit sind das mitgelieferte osmium und der Hintergrundprozess aus dem asar belegt. Windows und Linux sind nur im CI gebaut, nicht von Hand gestartet.
