# ADR-0003: Nur Dienste mit Betreiber und Servern in der EU, vorzugsweise Deutschland

- **Status:** Angenommen; Nachtrag 15.11.2026: Lizenzlink zu openstreetmap.org bleibt (Maintainer); Nachtrag 29.11.2026: Großbritannien zugelassen (Maintainer)
- **Datum:** 15.11.2026
- **Entschieden von:** Maintainer („verwende auf jeden Fall nur APIs aus der EU, vorzugsweise Deutschland. Bezugspunkte zu Nicht-EU-Ländern sind absolut tabu“); Auswahl der Ersatzdienste durch Claude
- **Quelle:** Sitzung vom 15.11.2026; Prüfung der IP-Adressen über die RIPE-Datenbank am selben Tag
- **Ersetzt teilweise:** ADR-0002 (Serverliste und Staffelzeit)

## Kontext

Der übergebene Stand nutzte Dienste außerhalb der EU: den Overpass-Server `maps.mail.ru` (VK, Russland), Nominatim (OpenStreetMap Foundation, Großbritannien, ausgeliefert über Fastly, USA), Google Fonts (Google, USA) und einen Link „In Google Maps öffnen“. Die App plant Absperrungen für das THW; Einsatzorte sollen nicht an Anbieter außerhalb der EU gehen.

## Entscheidung

- **Overpass:** `z.overpass-api.de` (FOSSGIS e.V., Hetzner Deutschland), dann `lz4.overpass-api.de` (FOSSGIS e.V., Hetzner Finnland), dann `overpass.private.coffee` (Verein Private.coffee, Graz, Server in Österreich). `maps.mail.ru` ist entfernt. `overpass.kumi.systems` ist entfernt, weil es auf denselben Server zeigt wie `overpass.private.coffee`. Der allgemeine Name `overpass-api.de` verteilt nur auf die beiden FOSSGIS-Server und entfällt zugunsten der Reihenfolge Deutschland vor Finnland.
- **Staffelzeit 25 s statt 12 s:** Die FOSSGIS-Server brauchten am 15.11.2026 selbst für eine kleine Zählabfrage 26 bis 28 s. Mit 12 s hätte fast jede Abfrage beide FOSSGIS-Server belastet.
- **Adresssuche:** Photon von komoot (komoot GmbH, Potsdam; Server bei Hetzner in Deutschland) statt Nominatim. Die Suche bevorzugt Treffer nahe dem aktuellen Mittelpunkt und zeigt nur Treffer in Deutschland und den Nachbarländern.
- **Schriften:** Barlow und Barlow Condensed liegen im Repository unter `fonts/` (übernommen aus einem anderen Projekt, Lizenz SIL OFL 1.1). Kein Schriftdienst zur Laufzeit.
- **Kartenlink:** „Auf karte.openstreetmap.de zeigen“ (FOSSGIS e.V., Hetzner Deutschland) statt Google Maps. Das Zahlenformat „Google-Maps-Format“ für die Koordinaten bleibt, weil der Maintainer es ausdrücklich wollte; die App ruft Google nicht auf.
- Die Liste aller Dienste mit Betreiber und Serverstandort steht im README unter „Externe Dienste“. Ein neuer Dienst kommt erst nach dieser Prüfung in Code und Liste.

## Verworfene Alternativen

- **`overpass.openstreetmap.fr`** (OpenStreetMap France, Server in Frankreich): lehnt Abfragen aus dem Browser ab (Anfrage scheitert ohne Antwort, vermutlich fehlende CORS-Freigabe).
- **Geokodierer des Bundesamts für Kartographie und Geodäsie:** wäre für das THW als Bundesanstalt naheliegend, braucht aber Zugangsdaten. Kandidat für den Betrieb.
- **Eigene Overpass-Instanz:** die belastbare Lösung für den Einsatz, gehört aber zum Thema Betrieb, das der Maintainer später angeht.
- **Bunny Fonts** (Slowenien) als Schriftquelle: liefert die Dateien inzwischen über jsDelivr aus, also über einen Anbieter außerhalb der EU.

## Folgen

- ⚠️ Für Kartendaten gibt es praktisch nur noch einen Betreiber: FOSSGIS mit zwei Servern. `overpass.private.coffee` hat am 15.11.2026 in drei Versuchen nie geantwortet. Fallen beide FOSSGIS-Server aus, hilft nur der Zwischenspeicher (ADR-0002). Das spricht für eine eigene Instanz im Betrieb.
- Der Lizenzhinweis auf der Karte verlinkt auf `https://www.openstreetmap.org/copyright` (OpenStreetMap Foundation, Großbritannien). Die App lädt von dort nichts; die Lizenz der Kartendaten verlangt den Hinweis, und die Richtlinie der Foundation nennt genau diesen Link. Ein reiner Texthinweis bliebe hinter der Richtlinie zurück.

## Nachtrag 15.11.2026

Der Maintainer hat entschieden, dass der Lizenzlink auf `https://www.openstreetmap.org/copyright` bleibt. Er ist die einzige zulässige Ausnahme von der Regel dieses ADR, weil er ein Lizenzhinweis ist und die App über ihn keine Daten lädt oder sendet. Weitere Ausnahmen gibt es nicht.

## Nachtrag 29.11.2026

Anlass war die Frage, ob vorgerenderte Kartenkacheln das Laden beim Start beschleunigen. Die Kacheln, die in einem früheren Projekt schnell luden, kamen von `tile.openstreetmap.org` (OpenStreetMap Foundation, Großbritannien) und von CARTO (Sitz in Spanien). Der Maintainer dazu: „großbritannien und spanien ist auch okay. lass uns das einfach sauber in der readme vermerken.“

- **Großbritannien ist zugelassen.** Die Regel lautet jetzt: Betreiber und Server in der EU oder in Großbritannien, vorzugsweise Deutschland. Damit ist der Lizenzlink keine Ausnahme mehr. Der Satz „Weitere Ausnahmen gibt es nicht“ aus dem Nachtrag vom 15.11.2026 ist dadurch überholt.
- **Spanien** liegt in der EU und war schon zugelassen.
- ⚠️ **Offen:** Beide genannten Kachelquellen werden über Fastly ausgeliefert, ein Netz eines Anbieters aus den USA. Das zeigen die Antwortköpfe vom 29.11.2026 (`x-served-by: cache-fra-…`, `via: 1.1 varnish`); ausgeliefert wurde aus Frankfurt. Aus demselben Grund wurde am 15.11.2026 Nominatim ersetzt. Ob ein solches Netz zulässig ist, entscheidet der Maintainer; bis dahin ist keine dieser Quellen im Einsatz. `tile.openstreetmap.de` (FOSSGIS e.V.) antwortete am selben Tag direkt, ohne ein solches Netz; Serverstandort und RIPE-Eintrag sind noch nicht geprüft.
