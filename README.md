# Absperrplanung

Ermittelt für einen beliebigen Mittelpunkt und Radius, an welchen Stellen Wege in das Gebiet führen, wie viele Absperrposten nötig sind und wie viel Personal das braucht. Umgekehrt lässt sich berechnen, welcher Radius mit vorhandenem Personal absperrbar ist.

## Starten

```bash
npm run dev        # oder: node server.mjs 5173
```

Dann http://localhost:5173 öffnen. Es gibt keine Abhängigkeiten, Node 18 oder neuer reicht.

## Datenquellen

- Kartendaten live über die Overpass-API (OpenStreetMap), Umkreis 1,7 km um den Mittelpunkt
- Adresssuche und Rückwärtssuche über Nominatim (OpenStreetMap)

Beide Dienste sind kostenlos, aber begrenzt. Für den Produktivbetrieb eine eigene Overpass-Instanz oder einen kommerziellen Anbieter einplanen.

Die App fragt vier öffentliche Overpass-Server gestaffelt: Scheitert einer, kommt sofort der nächste; antwortet einer nicht binnen 12 s, läuft der nächste zusätzlich. Antworten mit Fehlerhinweis (Zeit- oder Speicherüberschreitung) gelten als unvollständig und werden verworfen. Jede Antwort landet komprimiert in einem Zwischenspeicher im Browser (IndexedDB, die letzten sechs Mittelpunkte); ist sie jünger als sieben Tage, lädt die App beim nächsten Mal ohne Abfrage. „Neu laden“ unter dem Mittelpunkt holt frische Daten. Einzelheiten in `docs/adr/0002-overpass-gestaffelt-mit-zwischenspeicher.md`.

## Wie die Posten bestimmt werden

1. Aus den OSM-Wegen entsteht ein Wegenetz (Knoten sind die OSM-Punkte, gemeinsame Punkte verbinden Wege).
2. Alles innerhalb von *Radius − Verschiebung* gilt als innen, alles außerhalb von *Radius + Verschiebung* als außen.
3. Im Ring dazwischen sucht ein Minimalschnitt (Max-Flow, Dinic) die Absperrlinie, die am wenigsten Kräfte braucht. Kosten je durchtrenntem Wegabschnitt sind die Kräfte je Posten der Wegeart. Bei gleichen Kosten gewinnt die Lösung, die näher an der Kreislinie liegt.
4. Liegt ein geschnittener Abschnitt an einer Kreuzung im Ring, wird der Posten auf die Kreuzung gelegt, sodass ein Posten mehrere Abzweige sperrt.
5. Posten, die näher als der eingestellte Abstand beieinander liegen, werden zusammengefasst.

Mit Verschiebung 0 entspricht das Ergebnis genau den Schnittpunkten der Wege mit der Kreislinie.

## Ortsbeschreibung

- **Benannte Straße:** Straßenname, Hausnummer in der Nähe und Lage zur nächsten Kreuzung, etwa „Eckenerstraße, in Höhe Hausnummer 38, ca. 130 m südwestlich der Kreuzung Weiern“.
- **Unbenannter Weg** (Zufahrt, Fußweg, Treppe): Die App folgt dem Weg bis zur ersten benannten Straße und nennt ihn danach, etwa „Zufahrt von Im Erdbeerfeld, in Höhe Hausnummer 20“. Liegt der Posten weiter als 20 m von der Abzweigung entfernt, kommt die Entfernung dazu, und Bezüge an der Abzweigung stehen dahinter: „Zufahrt von Nordstraße, ca. 45 m nach der Abzweigung in Höhe Hausnummer 85“.
- Als Kreuzung zählt nur ein Knoten, an dem mindestens zwei benannte Straßen zusammentreffen. Die eigene Straße erscheint nie als Querstraße.

## Aufbau

- `src/osm.js` Laden von Overpass und Nominatim, Projektion in lokale Meter
- `src/cache.js` Zwischenspeicher der Overpass-Antworten (IndexedDB)
- `src/plan.js` Wegenetz, Minimalschnitt, Postenbildung
- `src/describe.js` Ortsbeschreibung (Straße, Hausnummer, Bezug zur Kreuzung)
- `src/coords.js` Google-Maps-Format und UTMREF (MGRS, WGS84)
- `src/render.js` Kartendarstellung auf Canvas
- `src/print.js` Druckansicht mit Postenliste und Handkarten
- `src/main.js` Oberfläche

Kartendaten © OpenStreetMap-Mitwirkende, ODbL.
