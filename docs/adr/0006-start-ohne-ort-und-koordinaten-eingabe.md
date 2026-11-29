# ADR-0006: Start ohne vorbelegten Ort, kein gespeicherter Einsatzort, Übersichtskarte und Koordinaten als Eingabe

- **Status:** Angenommen; umgesetzt am 29.11.2026 mit dem Umbau nach ADR-0005; Nachtrag zum Speichern als Datei (29.11.2026)
- **Datum:** 29.11.2026
- **Entschieden von:** Maintainer, auf Vorschläge von Claude
- **Quelle:** Sitzung vom 29.11.2026 (offener Punkt „Adresseingabe ohne Startwert“)

## Kontext

Die App startet heute mit dem THW OV Aachen, der fest im Code steht (`DEFAULT_CENTER` in `src/main.js`), oder mit dem zuletzt geplanten Mittelpunkt, und lädt sofort die Daten dafür. Dieser Mittelpunkt bleibt im Browser gespeichert (`localStorage`, Schlüssel `absperrplanung-v1`), ebenso die Mittelpunkte der letzten sechs Overpass-Antworten als Schlüssel im Zwischenspeicher (IndexedDB). Einen Punkt per Tipp setzen geht nur, wenn schon eine Karte geladen ist. Die Suche nimmt nur Adressen und Orte an.

Abzusperrende Bereiche sind sicherheitsrelevant (ADR-0005, Kontext). Ein gespeicherter Einsatzort verrät bei einem verlorenen Gerät, wo zuletzt geplant wurde.

## Entscheidung

1. **Start ohne vorbelegten Ort:** weder der OV Aachen noch der letzte Einsatzort. Der erste Schritt ist, eine Adresse einzugeben oder einen Punkt zu setzen.
2. **Kein gespeicherter Mittelpunkt:** Nach dem Schließen ist der Ort weg. Gespeichert bleiben nur die Einstellungen, also Radius, Kategorien und Kräfte je Posten.
3. **Übersichtskarte beim Start:** Ohne Ort zeigt die App die geladene Region vereinfacht (Hauptstraßen, Ortsnamen, Gewässer, ohne Gebäude). Man zoomt hinein und setzt den Punkt per Tipp. So gehen auch Einsatzorte ohne Adresse, etwa ein Acker oder ein Waldstück.
4. **Koordinaten als Eingabe:** Das Suchfeld nimmt auch Dezimalgrad im Format von Google Maps (`50.757389, 6.159270`) und UTMREF (`32U LB 12345 67890`) an. Beides funktioniert offline.
5. **Keine Planung über den Rand der geladenen Regionen hinaus** (Maintainer, 29.11.2026): Reicht der Umkreis von 1,7 km um den Mittelpunkt über die installierten Regionen hinaus, rechnet die App keine Posten. Sie nennt die fehlende Region und bietet an, sie zu laden. Grund: Am Rand fehlten sonst stillschweigend Wege und damit Posten. Geprüft wird gegen den Umriss jeder Region, den Geofabrik als `.poly`-Datei liefert. Der Auszug enthält Wege, die über die Grenze reichen, vollständig (gemessen am Regierungsbezirk Köln: 2 684 Straßen); Wege ganz jenseits der Grenze fehlen.

## Verworfene Alternativen

- **Letzten Ort speichern, etwa für eine Liste „Zuletzt verwendet“:** bequemer, hinterlässt aber eine Spur des Einsatzorts auf dem Gerät.
- **Beim Start nur die Suche zeigen:** einfacher, aber ohne Adresse käme man nur über Koordinaten an einen Ort.

## Folgen

- Das Regionspaket braucht eine vereinfachte Übersichtsebene, und der Renderer braucht Detailstufen, weil er heute alles zeichnet, was geladen ist. Beides gehört in die Probe des Paketformats (ADR-0005, „Offen“).
- Für UTMREF fehlt die Rückrechnung in Dezimalgrad; die Hinrichtung steht in `toUTMREF` in `src/coords.js`.
- Der Zwischenspeicher mit den Overpass-Antworten entfällt mit ADR-0005; bis zum Umbau liegen dort weiter die Mittelpunkte der letzten Abfragen.

## Nachtrag vom 29.11.2026: Planungen nur als Datei

Mit der Planung von Hand (ADR-0007) lässt sich eine Planung speichern, aber nur auf ausdrücklichen Wunsch als Datei an einem Ort, den der Nutzer im Dialog des Systems wählt („Planung öffnen …“, „Planung speichern“, „Speichern unter …“). Die App selbst behält weiterhin keinen Einsatzort: kein Mittelpunkt im Browser-Speicher, keine Liste zuletzt geöffneter Planungen, kein Eintrag in den zuletzt benutzten Dokumenten des Systems. Den Pfad der geöffneten Datei kennt nur der Hauptprozess, solange das Fenster offen ist. `test/app.mjs` prüft, dass der Datenordner der App nach Speichern und Öffnen weder Koordinate noch Ortsname der Planung enthält. Nicht vermeiden lässt sich, dass macOS sich den zuletzt benutzten Ordner des Dialogs merkt.
