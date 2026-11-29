# ADR-0002: Overpass gestaffelt abfragen, unvollständige Antworten verwerfen, Antworten zwischenspeichern

- **Status:** Ersetzt durch ADR-0005 (Kartendaten offline aus Regionspaketen, umgesetzt am 29.11.2026); vorher Serverliste und Staffelzeit ersetzt durch ADR-0003
- **Datum:** 15.11.2026
- **Entschieden von:** Claude, im Auftrag des Maintainers „Fallback-Reihenfolge, Timeouts und Fehlermeldungen prüfen, Cache erwägen“ (offener Punkt a der Übergabe)
- **Quelle:** Live-Messungen am 15.11.2026 im Browser der Vorschau, Mittelpunkt THW OV Aachen

## Kontext

Bis zur Übergabe fragte die App vier Overpass-Server nacheinander mit je 45 s Wartezeit, während die Abfrage selbst 90 s Laufzeit erlaubte. Messungen am 15.11.2026 mit der echten Abfrage (6,4 MB, rund 8 700 Elemente):

| Server | Ergebnis |
|---|---|
| overpass-api.de | einmal nach 32 s geliefert, später sofort HTTP 502 („at capacity“) |
| overpass.private.coffee | zweimal keine Antwort binnen 90 s |
| overpass.kumi.systems | zweimal keine Antwort binnen 90 s |
| maps.mail.ru | jeweils nach 14 bis 18 s geliefert |

Damit hätte die alte Reihenfolge im ungünstigen Fall über zwei Minuten gewartet, bevor der einzige antwortende Server überhaupt gefragt worden wäre. Eine Rechteckabfrage statt des Umkreises war nicht schneller (17,6 s statt 14 s bei maps.mail.ru) und lieferte mehr Daten.

Außerdem übernahm die App jede Antwort mit HTTP 200. Overpass meldet eine Zeit- oder Speicherüberschreitung aber mit HTTP 200 und einem Hinweis im Feld `remark`, die Daten sind dann unvollständig. Fehlende Wege bedeuten fehlende Absperrposten.

## Entscheidung

1. **Gestaffelte Abfrage:** Die App fragt die Server in fester Reihenfolge. Scheitert einer schnell (HTTP-Fehler, nicht erreichbar, unvollständige Antwort), fragt sie sofort den nächsten. Antwortet einer nicht binnen 12 s, fragt sie zusätzlich den nächsten. Die erste vollständige Antwort gewinnt, alle anderen Anfragen werden abgebrochen.
2. **Zeitlimits passen zusammen:** Die Abfrage erlaubt dem Server 60 s, die App wartet 65 s. Vorher rechnete ein Server nach dem Abbruch durch die App noch bis zu 45 s weiter und blockierte damit einen der Abfrageplätze, die overpass-api.de je Nutzer vergibt.
3. **Unvollständige Antworten sind Fehler:** Eine Antwort mit `remark` oder ohne Elementliste gilt als gescheitert.
4. **Fehlermeldung in zwei Stufen:** ein Satz für die Einsatzkraft („Alle Overpass-Server sind gerade ausgelastet oder nicht erreichbar. Bitte in ein bis zwei Minuten erneut versuchen.“), darunter je Server der Grund, dazu „Erneut versuchen“. Ohne geladene Karte steht die Meldung auch über der Karte. Während des Ladens zeigt die Karte die verstrichenen Sekunden, die gefragten Server und bisherige Fehlschläge.
5. **Zwischenspeicher in IndexedDB** (`src/cache.js`): Die App speichert die letzten sechs Antworten gzip-komprimiert (rund 0,9 MB statt 6,4 MB je Eintrag), Schlüssel ist der Mittelpunkt auf sechs Nachkommastellen und eine Versionsnummer der Abfrage. Ein Eintrag, der jünger als sieben Tage ist, wird ohne Abfrage benutzt; „Neu laden“ erzwingt eine Abfrage. Scheitert eine Abfrage, dient ein älterer Eintrag als Ersatz, mit Hinweis auf den Stand. Unter dem Mittelpunkt steht immer, woher die Daten kommen und von wann sie sind.
6. Nominatim-Anfragen bekommen Zeitlimits (Suche 12 s, Rückwärtssuche 8 s), damit das Setzen eines Punkts nicht hängen bleibt.

## Verworfene Alternativen

- **Streng nacheinander mit kürzerer Wartezeit:** Die Abfrage braucht auf gesunden Servern 15 bis 40 s; eine kurze Wartezeit hätte gute Antworten abgeschnitten, eine lange hält den Nutzer bei hängenden Servern minutenlang auf.
- **Alle Server gleichzeitig:** am schnellsten, belastet aber bei jeder Abfrage alle öffentlichen Server. Die Staffelung belastet einen zweiten Server nur, wenn der erste langsam ist, und durch den Zwischenspeicher fragt die App ohnehin nur bei einem neuen Mittelpunkt.
- **Kleinere Abfrage (Rechteck statt Umkreis):** gemessen nicht schneller.
- **Verarbeitete Daten statt Antworttext speichern:** spart das Parsen (rund 50 ms), würde aber bei jeder Änderung an der Verarbeitung alte Einträge falsch lesen.

## Folgen

- Im ungünstigsten Fall (alle Server hängen) meldet die App den Fehler nach rund 103 s, vorher nach bis zu 180 s. Gemessen mit simulierten Servern am 15.11.2026.
- ⚠️ **Offen:** Die Reihenfolge der Server ist eine Momentaufnahme. maps.mail.ru war am 15.11.2026 der zuverlässigste Server, wird aber von VK betrieben; die Koordinaten eines Einsatzes gingen damit an einen russischen Anbieter. Ob er in der Liste bleiben soll und an welcher Stelle, entscheidet der Maintainer. Für den Betrieb bleibt eine eigene Overpass-Instanz die belastbare Lösung (README, „Datenquellen“).
