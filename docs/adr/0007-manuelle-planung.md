# ADR-0007: Planung von Hand mit Markierungen, taktischen Zeichen, Speichern als Datei und Lageübersicht im Ausdruck

- **Status:** Angenommen; umgesetzt am 29.11.2026 auf dem Branch `manuelle-planung`
- **Datum:** 29.11.2026
- **Entschieden von:** Maintainer, im Dialog mit Claude; Einzelheiten der Umsetzung von Claude, wo unten so vermerkt
- **Quelle:** Sitzung vom 29.11.2026; Entscheidungen im Einzelnen in `memory/project_stand.md` unter „Manuelle Planung“

## Kontext

Bis hierhin berechnete die App die Posten und druckte sie; ändern ließ sich daran nichts. Im Einsatz und in der Ausbildung wird eine Absperrung aber verfeinert: Ein Posten steht besser an der nächsten Kreuzung, eine Zufahrt bleibt für Rettungskräfte offen, die Polizei gibt eine Linie vor. Dazu gehören Bereitstellungsräume, Anfahrtswege und taktische Zeichen. Der Ausdruck soll eine vollständige Lageunterlage sein. Kein Einsatzort darf das Gerät verlassen oder auf ihm zurückbleiben (ADR-0005, ADR-0006).

## Entscheidung

1. **Ablauf:** Ort festlegen, dann wahlweise **Abschätzen** (Was-wäre-wenn mit Rechenweg, Regler, Diagramm und Live-Vorschau, endet mit „Radius übernehmen“) oder gleich **Planen** mit dem Radius aus der Kopfleiste, zuletzt der **Ausdruck**. Live gerechnet wird nur im Abschätzen; in der Planung melden geänderte Einstellungen „Die Posten passen nicht mehr zu den Einstellungen“ mit „Neu berechnen“. Neu berechnen ersetzt alle Posten (Rückfrage, wenn Posten von Hand geändert sind); Markierungen bleiben immer.
2. **Aufbau der Oberfläche** (zweiter Entwurf nach Bildschirmfotos, Maintainer): Kopfleiste mit Menü (Regionen, Planung öffnen und speichern), Wortmarke, Ort und Radius; Karte über die volle Breite; Seitenbereich als einklappbares Overlay rechts, erst mit einem Ort; Werkzeugleiste links in der Karte; Koordinaten unter dem Mauszeiger als Box unten links (schaltbar); Statuszeile mit Posten, Kräften, Lücken und Datenstand. „Postenliste erzeugen …“ steht unten im Overlay, erst wenn es Posten gibt, und öffnet einen Dialog mit Handkarten und Schwarzweiß.
3. **Posten von Hand:** Setzen und Verschieben rasten am nächsten Kreuzungsbereich (bis 12 m) oder Weg (bis 15 m) ein; weiter weg entsteht ein freier Posten ohne Sperrwirkung. Löschen über Entf. Danach wird im Uhrzeigersinn ab Norden neu nummeriert.
4. **Lücken-Prüfung** (`seal` in `src/plan.js`): Nach jeder Änderung prüft die App, ob ein Weg ungesperrt von innen an den Rand der geladenen Daten führt. Innen ist alles innerhalb von R minus Verschiebung, bei einer Linie von Hand weiter innen ab 20 m vor dem nächsten Posten. Sackgassen jenseits der Linie gelten nicht als Zugang. Offene Zugänge stehen rot in der Karte und in der Hinweiszeile („Zeigen“); ein schaltbares Overlay färbt die Wege innerhalb der Linie und die Wege, über die es nach außen geht (Idee des Maintainers). Liegt die Linie zu nah am Datenrand, meldet die App „nicht prüfbar“ statt „dicht“. Dieselbe Prüfung steckt in `test/dichtheit.mjs`.
5. **Markierungen:** Linie, Pfeil, Fläche, Rechteck, Kreis und Text, frei gestaltet (Maintainer): Name, Farbe aus einer festen Palette von acht Farben, Füllung keine, halbtransparent oder schraffiert, Linie durchgezogen oder gestrichelt. Jede Farbe hat einen festen Ersatz aus Grauwert und Muster für den Schwarzweiß-Druck. Gespeichert in Breite und Länge; überall in den geladenen Regionen möglich, die Karte lädt die Details nach dem sichtbaren Ausschnitt nach (Maintainer).
6. **Taktische Zeichen:** alle 996 Zeichen aus `release.zip` von `jonas-koeritz/Taktische-Zeichen` v2.0.1, offline im Repository (`assets/zeichen/`, farbige PNG mit 256 Pixeln, 3,4 MB). Auswahl mit Suche, Gruppe und „Zuletzt verwendet“ (nur Kennungen von Zeichen, kein Ort). Feste Größe in drei Stufen, Name darunter.
   - *Claude bei der Umsetzung:* PNG statt SVG, weil die SVGs ihre Beschriftung in Roboto Slab setzen, die ein als Bild gezeichnetes SVG nicht nachladen kann. Die Druckfassung des Projekts (weiß mit farbiger Kontur) war in Graustufen zu blass; für Schwarzweiß rechnet die App die farbigen Zeichen um.
   - *Lizenz:* Laut README des Projekts sind die fertigen Zeichen aus `release.zip` gemeinfrei (CC0 1.0), nur der Code steht unter CC BY 4.0. Die Namensnennung steht trotzdem in `THIRD-PARTY-NOTICES.md`, im Auswahldialog und auf der Übersicht.
7. **Messen und UTMREF-Gitter:** Messen über mehrere Punkte mit Teil- und Gesamtlänge, vorübergehend, als Linie übernehmbar. Gitter alle 100 m, 1 km oder 10 km nach Maßstab, mit Knick an der Zonengrenze und Beschriftung nach UTMREF; eigene Rechnung (`src/grid.js`), nichts aus `goerdy/Kartenkunde`, das keine Lizenz für den Code hat. Das Gitter kommt auf den Ausdruck, wenn es in der Karte eingeschaltet ist (Maintainer).
8. **Rückgängig und Wiederholen** über das Menü „Bearbeiten“ (⌘ Z, ⇧ ⌘ Z) und Knöpfe im Seitenbereich; Momentaufnahmen in der Speicherform der Datei.
9. **Speichern nur als Datei** (Maintainer; Nachtrag zu ADR-0006): „Planung öffnen …“, „Planung speichern“ und „Speichern unter …“ im Menü „Datei“ und im Menü der Kopfleiste. Den Speicherort wählt der Nutzer. Die App behält nichts, führt keine Liste zuletzt geöffneter Planungen und ruft `app.addRecentDocument` nie auf. Die Datei (`.absperrplanung`, JSON) enthält Mittelpunkt, Radius, Posten mit den OSM-Koordinaten der Knoten, die sie sperren, Markierungen, die Einstellungen der Berechnung und den Datenstand. Fehlt nach einer Aktualisierung ein gespeicherter Knoten, meldet die App den Posten. Rückfrage bei ungespeicherten Änderungen vor einem neuen Ort, vor dem Öffnen und beim Schließen.
10. **Ausdruck:** Die erste Seite ist eine Lageübersicht auf DIN A4 quer mit Umkreis, Posten, Markierungen, Zeichen und Legende nach den vergebenen Namen, Datum, Ort, Radius, Datenstand und den Hinweisen auf OSM und die Zeichen. Danach Postenliste und Handkarten wie bisher, beide mit Markierungen in der Umgebung. „Für Schwarzweiß-Druck optimieren“ zeichnet Karte, Markierungen und Zeichen in Graustufen; Standard ist Farbe. Offene Zugänge stehen als Warnung im Dialog und auf Übersicht und Liste.
11. **Geräte:** Notebook mit Drucker; das Handy ist kein Anwendungsfall, die Regeln für schmale Bildschirme entfallen.

## Verworfene Alternativen

- **Seitenleiste in einer Spalte** mit festem Ort-Block oben und fester Leiste unten (erster Entwurf): zu wenig Platz für die Postenliste (auf 1366 × 768 vier Posten), unübersichtlich nach Urteil des Maintainers. Ersetzt durch Kopfleiste und Overlay.
- **Planung im Browser-Speicher behalten:** bequemer, hinterlässt aber eine Spur des Einsatzorts auf dem Gerät (ADR-0006).
- **Feste Arten von Markierungen** (etwa „Bereitstellungsraum“ als Vorlage): Der Maintainer wollte freie Gestaltung; die Namen tragen die Bedeutung.
- **Gitter-Code aus Kartenkunde übernehmen:** keine Lizenz.
- **Posten als Indizes des Wegenetzes speichern:** Indizes ändern sich bei jedem Laden und nach jeder Aktualisierung; deshalb OSM-Koordinaten der Knoten.

## Folgen

- `src/main.js` ist deutlich gewachsen (Planung, Werkzeuge, Markierungen, Zeichen, Datei, Druckstart). Ausgelagert sind Rechenkern (`src/plan.js`), Zustand und Dateiformat (`src/planung.js`), Markierungen (`src/marks.js`, `src/palette.js`), Gitter (`src/grid.js`) und Teile des Seitenbereichs (`src/ui/`). Eine weitere Aufteilung lohnt beim Feinschliff.
- Das Repository enthält 3,4 MB Zeichen. Ein neues Release der Zeichen liest `tools/zeichen-import.mjs` ein.
- macOS merkt sich den zuletzt benutzten Ordner des Dateidialogs; der Ort des Einsatzes steht darin nicht.
- Nicht automatisch prüfbar: der Druckdialog des Systems und die Wirkung der Graustufen auf einem echten Schwarzweißdrucker; Rückgängig über die Tastatur im echten Menü (der Test steuert die App über die Fernsteuerung, die das Menü umgeht).
- Offen für den Feinschliff am Ende (Maintainer): Gestaltung im Einzelnen, Platz der Infokarte zum gewählten Posten.
