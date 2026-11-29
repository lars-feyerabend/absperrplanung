# ADR-0001: Statische Web-App ohne Abhängigkeiten, Kartendaten live aus OpenStreetMap

- **Status:** Angenommen; Adresssuche über Nominatim ersetzt durch ADR-0003 (Photon); Ablösung durch ADR-0005 (offline-first als Electron-App) beschlossen am 29.11.2026, Umbau steht aus
- **Datum:** 15.11.2026 (rückwirkend festgehalten; entstanden im Claude-Chat vor der Übergabe)
- **Entschieden von:** Claude im Chat, vom Maintainer mit der Übergabe übernommen
- **Quelle:** Übergabe-Prompt vom 15.11.2026, `README.md`

## Kontext

Die Absperrplanung entstand in einem Claude-Chat als einzelne Seite. Sie soll ohne Installation laufen und für jeden Ort in Deutschland funktionieren, ohne dass jemand vorher Kartendaten aufbereitet.

## Entscheidung

Die App ist eine statische Seite mit ES-Modulen, ohne Build und ohne npm-Abhängigkeiten. Ein kleiner Node-Server (`server.mjs`) liefert sie lokal aus. Kartendaten kommen live über die Overpass-API aus OpenStreetMap (Umkreis 1,7 km um den Mittelpunkt), die Adresssuche über Nominatim. Die Karte zeichnet die App selbst auf einem Canvas, ohne Kachelserver.

## Verworfene Alternativen

- **Kartenbibliothek wie Leaflet mit Kachelserver:** bringt Abhängigkeiten und einen weiteren Dienst mit Nutzungsgrenzen; für die Handkarten braucht die App ohnehin eine eigene Zeichnung.
- **Vorbereitete Kartendaten für Aachen:** wäre schneller, aber auf einen Ort begrenzt und veraltet.

## Folgen

- Die App hängt von öffentlichen Overpass-Servern ab, die überlastet sein können (siehe ADR-0002).
- Gezählt werden nur Wege, die in OpenStreetMap erfasst sind; die App weist darauf hin, dass vor Ort zu prüfen ist.
