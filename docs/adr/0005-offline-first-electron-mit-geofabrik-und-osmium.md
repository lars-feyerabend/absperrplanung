# ADR-0005: Offline-first als Electron-App, Kartendaten von Geofabrik mit beigelegtem osmium

- **Status:** Angenommen als Richtung; Ausgestaltung offen (siehe „Offen“), Umbau steht aus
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
- osmium-tool steht unter GPL-3.0-or-later. Die App liefert Lizenztext und Verweis auf den Quellcode mit. Die Lizenz des Projekts selbst ist noch festzulegen.
- Unsignierte Builds lösen beim Start unter macOS und Windows Warnungen aus oder werden blockiert. Was eine Signatur kostet, ist nicht geprüft.
- Am fertigen Build ist zu prüfen, dass weder Electron noch ein Updater Verbindungen öffnen, außer zu Geofabrik.
- Geofabrik kommt mit dem Umbau in die Liste „Externe Dienste“ im README.
- Releases, Build-Pipeline und Signatur sind Deployment und geschehen nur nach Freigabe des Maintainers.

## Offen

- Ob Gebäude ins Paket kommen (Kartenbild gegen Größe: 188 MB oder 88 MB für den Regierungsbezirk Köln).
- Ob Overpass und Photon als Online-Rückfall bleiben oder entfallen (ADR-0002, ADR-0003).
- Das Format des App-Pakets und die Laufzeit des Umbaus auf dem Notebook; beides ist nicht gemessen.
- Ob die Builds signiert werden.
