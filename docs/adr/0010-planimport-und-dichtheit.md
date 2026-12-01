# ADR-0010 (Planimport und Prüfung der Dichtheit)

**Status:** Umgesetzt. Die fachliche Bestätigung der Grenzwerte steht aus.

**Datum:** 01.12.2026.

**Entschieden von:** Der Maintainer hat die planbezogenen Einstellungen und vorläufige Grenzen beauftragt. Codex hat die vorläufigen Werte gewählt.

**Quelle:** Auftrag zum Planimport vom 01.12.2026 und ADR-0007 (Planung von Hand).

## Entscheidung

Eine Planung im Dateiformat 1 behält beim Öffnen ihre Berechnungseinstellungen. Fehlende Optionen stammen aus den persönlichen Standards. Erst nach erfolgreicher Prüfung von Datei und Zuordnung wechselt das aktive Dokument. Eine strukturell gültige, fachlich zweifelhafte Planung lässt sich öffnen, korrigieren und mit ihren ursprünglichen Wegreferenzen wieder speichern.

Die vorläufigen Grenzen stehen zusammen in `PLAN_LIMITS` in `src/planung.js`.

| Größe | Vorläufige Grenze |
|---|---|
| Posten und Handkarten | Eine Planung enthält höchstens 128 Posten und erzeugt bis zu 128 Handkarten. |
| Personal und Druck | Je Posten oder Wegeart sind 0 bis 20 Kräfte möglich. Die Liste enthält höchstens 1.024 Namensfelder, die Handkarten zusammen ebenfalls. Auch ein Posten mit null Kräften erhält ein Feld. |
| Markierungen | Bis zu 256 Markierungen enthalten je höchstens 5.000 und zusammen höchstens 12.000 Punkte. |
| Wegreferenzen | Je Posten sind höchstens 256 Knotenschlüssel möglich, insgesamt 8.192. Ein Wegabschnitt zählt mit beiden Enden, eine Kreuzungsgruppe mit allen gespeicherten Knoten. |
| Weitere Listen | Die Datei kann bis zu 32 Wegearten und 64 Kartenstände enthalten. |
| Druckausschnitt | Die Übersicht lädt höchstens 64 Kartenzellen nach. Größere Ausschnitte verwenden die schon geladenen Daten um den Mittelpunkt. |
| Wegzuordnung | Der Posten darf höchstens 30 m vom jeweiligen Wegabschnitt oder von jedem gespeicherten Kreuzungsknoten entfernt sein. |

Die 30 m lassen Raum für Kreuzungsgruppen mit bis zu 25 m Ausdehnung. Die App erkennt vollständige Gruppen und einzeln gesperrte Kreuzungsknoten. Bei ungeklärten Referenzen, fehlender Verbindung von innen zum äußeren Datenrand im Netz ohne Posten oder zu wenig Abstand zum Datenrand erscheint „Dichtheit nicht prüfbar“. Der Ausdruck wiederholt den Grund auch auf den einzeln ausgegebenen Handkarten.

## Alternativen und Folgen

Stilles Kürzen von Listen würde Posten, Markierungen oder Einträge im Ausdruck verlieren. Ein automatisches Einrasten am nächstgelegenen Weg könnte eine andere Zufahrt sperren. Deshalb lehnt die App eine Überschreitung der Mengengrenzen mit Begründung ab und überlässt die Korrektur fachlicher Widersprüche der planenden Person. Vor der Einsatzfreigabe stimmen der Maintainer und eine planende Person die Grenzen anhand repräsentativer Planungen ab.
