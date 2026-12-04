# ADR-0011 (Kartengenerationen und Wiederanlauf)

**Status** Umgesetzt

**Datum** 04.12.2026

**Entschieden von** Maintainer für die Bindung an Kartengenerationen und den Umgang mit bestehenden Paketen. Die technische Umsetzung folgt dieser Entscheidung.

## Kontext

Fehlende Wege können zu fehlenden Absperrposten führen. Die Regel „Sicherheit vor Bequemlichkeit“ und [ADR-0006 (Start ohne Ort und Eingabe von Koordinaten)](0006-start-ohne-ort-und-koordinaten-eingabe.md) verlangen eine ausreichende Kartenabdeckung. Bei einem Regionsupdate ändern sich sowohl die Wege als auch ihre Zuordnung zu den gespeicherten Posten. Eine offene Planung braucht deshalb bis zum Ausdruck denselben Kartenstand.

## Entscheidung

Die App erstellt Auszug, Umriss, Zellen, Übersicht, Suchindex und Metadaten gemeinsam in einem Arbeitsordner der Region. Der Hintergrundprozess prüft den Umriss, die Lesbarkeit der Übersicht und des Suchindex sowie alle im Zellverzeichnis eingetragenen Dateien mit SHA-256 und den bestehenden Entpackgrenzen. Erst danach wird der Arbeitsordner unter der neuen Generationskennung sichtbar. Eine Umbenennung auf demselben Dateisystem veröffentlicht den ganzen Ordner. Der Hauptprozess koordiniert Regionsoperationen in einer App-Instanz je Datenordner und räumt beim nächsten Start liegengebliebene Arbeitsordner auf.

Das Zellverzeichnis enthält die beim Bau tatsächlich erzeugten Dateien. Ein dort fehlender Schlüssel steht für eine leere Zelle. Fehlt dagegen eine eingetragene Datei oder ist sie unlesbar, erscheint „Dichtheit nicht prüfbar“. Die Prüfung neuer Pakete betrachtet die Vereinigung der Umrisse. Eine Lücke im Inneren löst ebenfalls den Prüfhinweis aus. Überlappende Regionen können eine Lücke ausfüllen. Liegt ein Stück des Kreisrands außerhalb, bleibt die Berechnung gesperrt.

Die Planung verwendet für Umrissprüfung, Wegenetz, Karte und Ausdruck dieselben Generationen. Das Dateiformat speichert die Regions- und Generationskennungen in Lesereihenfolge. Eine Datei mit diesen Kennungen wartet bei einem fehlenden Stand auf seine Wiederherstellung. Eine ältere Planungsdatei ohne Kennungen kann wie bisher mit dem verfügbaren Bestand geöffnet werden. Das alte Regionslayout sowie das Leseverhalten von Paketen ohne Zellverzeichnis bleiben bis zu einer eigenen Entscheidung bestehen.

## Verworfene Alternativen

Der dateiweise Austausch lässt nach Abbruch verschiedene Datenstände nebeneinander liegen. Die Übernahme des aktuellen Kartenstands beim Öffnen einer gebundenen Datei könnte Wegzuordnungen und Prüfung unbemerkt ändern. Das automatische Entfernen früherer Generationen würde Planungsdateien treffen, deren Speicherorte und Sicherungen die App nicht kennt.

## Folgen

Ein Abbruch vor der Veröffentlichung lässt den vorherigen Stand verfügbar. Beim normalen Regionswechsel wachsen die Ordner, weil frühere Generationen erhalten bleiben. Das ausdrückliche Löschen einer Region gibt deren Speicherplatz frei und entfernt auch die Stände, die Planungsdateien zum Öffnen brauchen.

Für den Offline-Wiederanlauf werden die Planungsdateien und die vollständigen Regionsordner mit den referenzierten Generationen gesichert. Bei geschlossener App werden die Regionsordner in `regionen/` zurückkopiert. Beim anschließenden Öffnen lässt sich der gesicherte Kartenstand am angezeigten Datum und an den gespeicherten Kennungen prüfen. Ein erneuter Bau desselben Auszugs erzeugt eine eigene Generationskennung.
