# Architecture Decision Records

Hier steht, **warum** die Absperrplanung so gebaut ist, wie sie ist. Jede Entscheidung mit Tragweite hat ein eigenes Dokument: Kontext, Entscheidung, verworfene Alternativen und Folgen.

„Entschieden von“ unterscheidet, ob der Maintainer eine Entscheidung selbst getroffen, einen Vorschlag von Claude übernommen oder Claude sie ohne ausdrückliche Rückfrage gesetzt hat.

| Nr. | Entscheidung | Status | Datum |
|---|---|---|---|
| [0001](0001-statische-app-ohne-abhaengigkeiten.md) | Statische Web-App ohne Abhängigkeiten, Kartendaten live aus OpenStreetMap | Ersetzt durch ADR-0005 | 15.11.2026 |
| [0002](0002-overpass-gestaffelt-mit-zwischenspeicher.md) | Overpass gestaffelt abfragen, unvollständige Antworten verwerfen, Antworten zwischenspeichern | Ersetzt durch ADR-0005 | 15.11.2026 |
| [0003](0003-nur-dienste-aus-der-eu.md) | Nur Dienste mit Betreiber und Servern in der EU, vorzugsweise Deutschland | Angenommen, Lizenzlink bleibt (Nachtrag 15.11.), Großbritannien zugelassen, Overpass und Photon entfallen, Geofabrik neu (Nachträge 29.11.) | 15.11.2026 |
| [0004](0004-kosten-je-kreuzung-und-ausbuchtungen.md) | Kosten je Kreuzung statt je Wegabschnitt, Kreuzungsbereiche, Ausbuchtungen ohne Ausgang | Angenommen, Grenzwerte zur Prüfung | 15.11.2026 |
| [0005](0005-offline-first-electron-mit-geofabrik-und-osmium.md) | Offline-first als Electron-App, Kartendaten von Geofabrik mit beigelegtem osmium | Angenommen, umgesetzt; Release steht aus | 29.11.2026 |
| [0006](0006-start-ohne-ort-und-koordinaten-eingabe.md) | Start ohne vorbelegten Ort, kein gespeicherter Einsatzort, Übersichtskarte und Koordinaten als Eingabe | Angenommen, umgesetzt; Nachtrag: Planungen nur als Datei | 29.11.2026 |
| [0007](0007-manuelle-planung.md) | Planung von Hand mit Markierungen, taktischen Zeichen, Speichern als Datei und Lageübersicht im Ausdruck | Angenommen, umgesetzt; Feinschliff offen | 29.11.2026 |
| [0009](0009-update-prozess.md) | Update-Releases prüfen, freigeben und zurücknehmen | Vorschlag | 01.12.2026 |
| [0010](0010-planimport-und-dichtheit.md) | Planimport und Prüfung der Dichtheit | Umgesetzt, fachliche Grenzwerte vorläufig | 01.12.2026 |
| [0011](0011-kartengenerationen-und-wiederanlauf.md) | Kartengenerationen und Wiederanlauf | Veröffentlichung und Bindung umgesetzt, Aufbewahrung und Pakete ohne Zellverzeichnis offen | 04.12.2026 |

## Neue Einträge

Nächste Nummer, Dateiname `NNNN-kurzer-titel.md`, Kopf mit Status, Datum, „Entschieden von“ und Quelle, dann Kontext, Entscheidung, verworfene Alternativen und Folgen. Alte ADRs werden nicht umgeschrieben, sondern durch ein neues ersetzt, das auf sie verweist; das alte bekommt den Status „Ersetzt durch ADR-NNNN“.
