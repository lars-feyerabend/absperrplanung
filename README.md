# Absperrplanung

Ermittelt für einen beliebigen Mittelpunkt und Radius, an welchen Stellen Wege in das Gebiet führen, wie viele Absperrposten nötig sind und wie viel Personal das braucht. Umgekehrt lässt sich berechnen, welcher Radius mit vorhandenem Personal absperrbar ist.

## Starten

```bash
npm run dev        # oder: node server.mjs 5173
```

Dann http://localhost:5173 öffnen. Es gibt keine Abhängigkeiten, Node 18 oder neuer reicht.

```bash
npm test           # prüft mit gespeicherten Daten um den OV Aachen, ob jede Absperrlinie dicht ist
```

Die Druckansicht lässt sich kopflos als PDF erzeugen, bei laufender Vorschau: `node test/druck-blink.mjs` (Microsoft Edge, also dieselbe Druck-Engine wie Chrome; mit `CHROME=<Pfad>` Google Chrome) und `node test/druck-firefox.mjs`. Erwartet sind bei 300 m um den OV 13 A4-Seiten: zwei für die Postenliste und je eine Handkarte. Geprüft am 15.11.2026 mit Edge und Firefox 159: jede Handkarte genau eine Seite, Tabellenzeilen nicht getrennt, Barlow eingebettet.

## Externe Dienste

🔴 **Die App nutzt ausschließlich Dienste, deren Betreiber und Server in der EU oder in Großbritannien sitzen, vorzugsweise in Deutschland.** Dienste mit Bezug zu anderen Ländern sind ausgeschlossen. Festgelegt vom Maintainer am 15.11.2026 für die EU, am 29.11.2026 um Großbritannien erweitert (ADR-0003). Ein neuer Dienst kommt erst nach Prüfung von Betreiber und Serverstandort in diese Liste und in den Code.

⚠️ **Noch nicht entschieden:** Dienste mit Betreiber in der EU oder in Großbritannien, die über das Netz eines Anbieters aus den USA ausgeliefert werden. Beispiele sind die Kartenkacheln von `tile.openstreetmap.org` und von CARTO, beide über Fastly (geprüft am 29.11.2026 an den Antwortköpfen, Auslieferung aus Frankfurt). Solche Dienste sind bis zu einer Entscheidung nicht im Einsatz.

| Dienst | Wofür | Betreiber | Server | Adresse im Code |
|---|---|---|---|---|
| Overpass API | Kartendaten (Wege, Gebäude, Adressen), 1. Wahl | FOSSGIS e.V., Deutschland | Hetzner, Deutschland | `https://z.overpass-api.de/api/interpreter` |
| Overpass API | Kartendaten, 2. Wahl | FOSSGIS e.V., Deutschland | Hetzner, Finnland | `https://lz4.overpass-api.de/api/interpreter` |
| Overpass API | Kartendaten, 3. Wahl | Private.coffee, Verein in Graz, Österreich (ZVR 1758485319) | Alwyzon, Österreich | `https://overpass.private.coffee/api/interpreter` |
| Photon | Adresssuche und Adresse zu einem gesetzten Punkt | komoot GmbH, Potsdam, Deutschland | Hetzner, Deutschland | `https://photon.komoot.io` |
| Karte OpenStreetMap Deutschland | Link „Auf karte.openstreetmap.de zeigen“ im Infofenster eines Postens; wird nur beim Klick geöffnet | FOSSGIS e.V., Deutschland | Hetzner, Deutschland | `https://karte.openstreetmap.de` |

Serverstandorte geprüft am 15.11.2026 über die IP-Adressen und die RIPE-Datenbank.

**Nicht verwendet:** keine Schriftdienste (Barlow liegt unter `fonts/` im Repository, Lizenz SIL OFL 1.1 in `fonts/OFL.txt`), keine Google-Dienste (die Koordinaten stehen nur im Zahlenformat von Google Maps, die App ruft Google nicht auf), keine Analyse- oder Werbedienste, keine Kachelserver (die Karte zeichnet die App selbst).

**Lizenzlink:** Der Lizenzhinweis unten rechts auf der Karte verlinkt auf `https://www.openstreetmap.org/copyright`, die Lizenzseite der OpenStreetMap Foundation (Großbritannien). Die App lädt von dort nichts; der Link ist der Hinweis, den die Lizenz der Kartendaten (ODbL) verlangt, und auch OpenStreetMap Deutschland verlinkt genau dorthin. Am 15.11.2026 blieb er als einzige Ausnahme; seit dem 29.11.2026 fällt er unter die Regel oben (ADR-0003).

Die Kartendaten selbst stammen aus OpenStreetMap, einem weltweiten Gemeinschaftsprojekt; die App bezieht sie ausschließlich über die Server oben.

## Datenquellen

- Kartendaten live über die Overpass-API (OpenStreetMap), Umkreis 1,7 km um den Mittelpunkt
- Adresssuche und Rückwärtssuche über Photon

Beide Dienste sind kostenlos, aber begrenzt.

**Geplant (ADR-0005, beschlossen am 29.11.2026):** Die App wird zu einer Electron-Anwendung, die offline arbeitet. Sie lädt die Kartendaten einer Region einmal von Geofabrik, hält sie mit deren Änderungsdateien aktuell und schickt danach keine Anfrage mehr nach außen. Bis zum Umbau gilt der Stand oben.

Die App fragt die Overpass-Server gestaffelt: Scheitert einer, kommt sofort der nächste; antwortet einer nicht binnen 25 s, läuft der nächste zusätzlich. Antworten mit Fehlerhinweis (Zeit- oder Speicherüberschreitung) gelten als unvollständig und werden verworfen. Jede Antwort landet komprimiert in einem Zwischenspeicher im Browser (IndexedDB, die letzten sechs Mittelpunkte); ist sie jünger als sieben Tage, lädt die App beim nächsten Mal ohne Abfrage. „Neu laden“ unter dem Mittelpunkt holt frische Daten. Einzelheiten in `docs/adr/0002-overpass-gestaffelt-mit-zwischenspeicher.md`.

## Wie die Posten bestimmt werden

1. Aus den OSM-Wegen entsteht ein Wegenetz (Knoten sind die OSM-Punkte, gemeinsame Punkte verbinden Wege).
2. Kreuzungsknoten, die entlang der Wege höchstens 20 m auseinander liegen, bilden einen Kreuzungsbereich (größte Ausdehnung 25 m). So gilt etwa die Kreuzung zweier Straßen mit einem Radweg, den OSM als drei Knoten erfasst, als eine Kreuzung.
3. Alles innerhalb von *Radius − Verschiebung* gilt als innen, alles außerhalb von *Radius + Verschiebung* als außen. Ausnahme: Eine Ausbuchtung jenseits davon, die höchstens 50 m tief reicht und keinen eigenen Weg nach draußen hat (etwa eine Zufahrtsschleife, die kurz über die Linie ragt), zählt nicht als außen und braucht deshalb keinen Posten.
4. Im Ring dazwischen sucht ein Minimalschnitt (Max-Flow, Dinic) die Absperrlinie, die am wenigsten Kräfte braucht. Ein Posten kann einen einzelnen Wegabschnitt sperren oder eine ganze Kreuzung mit allen Abzweigen; beides kostet die Kräfte je Posten, bei der Kreuzung die der anspruchsvollsten Wegeart dort. Bei gleichen Kosten gewinnt die Lösung, die näher an der Kreislinie liegt.
5. Posten am selben Kreuzungsbereich werden zu einem zusammengefasst, ebenso Posten, die näher als der eingestellte Abstand beieinander liegen.

Mit Verschiebung 0 entspricht das Ergebnis genau den Schnittpunkten der Wege mit der Kreislinie.

## Ortsbeschreibung

- **Benannte Straße:** Straßenname, Hausnummer in der Nähe und Lage zur nächsten Kreuzung, etwa „Eckenerstraße, in Höhe Hausnummer 38, ca. 130 m südwestlich der Kreuzung Weiern“.
- **Unbenannter Weg** (Zufahrt, Fußweg, Treppe): Die App folgt dem Weg bis zur ersten benannten Straße und nennt ihn danach, etwa „Zufahrt von Im Erdbeerfeld, in Höhe Hausnummer 20“. Liegt der Posten weiter als 20 m von der Abzweigung entfernt, kommt die Entfernung dazu, und Bezüge an der Abzweigung stehen dahinter: „Zufahrt von Nordstraße, ca. 45 m nach der Abzweigung in Höhe Hausnummer 85“.
- Als Kreuzung zählt nur ein Knoten, an dem mindestens zwei benannte Straßen zusammentreffen. Die eigene Straße erscheint nie als Querstraße.

## Aufbau

- `src/osm.js` Laden von Overpass und Photon, Projektion in lokale Meter
- `src/cache.js` Zwischenspeicher der Overpass-Antworten (IndexedDB)
- `src/plan.js` Wegenetz, Minimalschnitt, Postenbildung
- `src/describe.js` Ortsbeschreibung (Straße, Hausnummer, Bezug zur Kreuzung)
- `src/coords.js` Google-Maps-Format und UTMREF (MGRS, WGS84)
- `src/render.js` Kartendarstellung auf Canvas
- `src/print.js` Druckansicht mit Postenliste und Handkarten
- `src/main.js` Oberfläche

Kartendaten © OpenStreetMap-Mitwirkende, ODbL.
