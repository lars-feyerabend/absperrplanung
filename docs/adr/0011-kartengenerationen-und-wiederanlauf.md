# ADR-0011 (Kartengenerationen und Wiederanlauf)

**Status** Veröffentlichung und Planungsbindung umgesetzt. Aufbewahrung älterer Pakete und Umgang mit Paketen ohne Zellverzeichnis offen.

**Datum** 04.12.2026, Nachtrag 08.12.2026

**Entschieden von** Der Maintainer hat am 4. Dezember 2026 festgelegt, wie der Datenstand gebildet wird und wie die App beim Öffnen einer Datei mit einem fehlenden Stand verfährt.

## Kontext

Fehlende Wege können zu fehlenden Absperrposten führen. Die Regel „Sicherheit vor Bequemlichkeit“ und [ADR-0006 (Start ohne Ort und Eingabe von Koordinaten)](0006-start-ohne-ort-und-koordinaten-eingabe.md) verlangen eine ausreichende Kartenabdeckung. Bei einem Regionsupdate ändern sich sowohl die Wege als auch ihre Zuordnung zu den gespeicherten Posten. Eine offene Planung braucht deshalb bis zum Ausdruck denselben Kartenstand.

## Entscheidung

Die App erstellt Auszug, Umriss, Zellen, Übersicht, Suchindex und Metadaten gemeinsam in einem Arbeitsordner der Region. Der Hintergrundprozess prüft den Umriss, die Lesbarkeit der Übersicht und des Suchindex sowie alle im Zellverzeichnis eingetragenen Dateien mit SHA-256 und den bestehenden Entpackgrenzen. Erst danach wird der Arbeitsordner unter der neuen Generationskennung sichtbar. Eine Umbenennung auf demselben Dateisystem veröffentlicht den ganzen Ordner. Der Hauptprozess koordiniert Regionsoperationen in einer App-Instanz je Datenordner und räumt beim nächsten Start liegengebliebene Arbeitsordner auf.

Das Zellverzeichnis enthält die beim Bau tatsächlich erzeugten Dateien. Ein dort fehlender Schlüssel steht für eine leere Zelle. Fehlt dagegen eine eingetragene Datei oder ist sie unlesbar, erscheint „Dichtheit nicht prüfbar“. Die Prüfung neuer Pakete betrachtet die Vereinigung der Umrisse. Eine Lücke im Inneren löst ebenfalls den Prüfhinweis aus. Überlappende Regionen können eine Lücke ausfüllen. Liegt ein Stück des Kreisrands außerhalb, bleibt die Berechnung gesperrt.

## Datenstand einer Planung

Eine offene Planung verwendet für Umrissprüfung, Wegenetz, Karte und Ausdruck dieselben lokalen Paketordner. Die Planungsdatei enthält pro Region die Regionskennung, Replikationssequenz und den Zeitstempel. Bei einem neuen Auszug ohne vollständige Replikationsangaben bestimmt die SHA-256-Summe des PBF den Datenstand auch bei einem anderen Dateinamen. Damit lässt sich derselbe Datenstand auch auf einem anderen Rechner oder nach dem erneuten Übernehmen desselben Auszugs finden. Gibt es mehrere Pakete mit demselben Stand, wählt die App das neueste. Ein altes Paket mit Sequenz und Zeitstempel in `region.json` kann ebenfalls einem Datenstand zugeordnet werden.

Fehlt ein gespeicherter Stand, bietet die App an, die Planung mit den vorhandenen Regionen zu öffnen, sofern diese den Umkreis abdecken. Sie nennt beide Stände. Bei Ablehnung wartet die Datei weiter. Beim Öffnen mit dem vorhandenen Stand prüft die App die Zuordnung der gespeicherten Posten nach [ADR-0010 (Planimport und Prüfung der Dichtheit)](0010-planimport-und-dichtheit.md). Bis zur Neuberechnung meldet sie zusätzlich „Dichtheit nicht prüfbar“ wegen des abweichenden Kartenstands. Bildschirm und PDF nennen beide Stände. Erst die Neuberechnung bindet die Planung an den vorhandenen Stand.

## Verworfene Alternativen

Der dateiweise Austausch lässt nach Abbruch verschiedene Datenstände nebeneinander liegen. Die Kennung eines lokalen Ordners lässt sich auf einem anderen Rechner und nach einem Neubau aus demselben Auszug nicht wiederfinden. Die ungefragte Übernahme eines anderen Kartenstands könnte Wegzuordnungen und Prüfung unbemerkt ändern.

## Folgen und offene Punkte

Ein Abbruch vor der Veröffentlichung lässt den vorherigen Stand verfügbar. Erst nachdem der neue Stand aktiv ist, entfernt die App die PBF-Auszüge älterer Stände und des alten Layouts. Der aktive Auszug bleibt für die nächste Aktualisierung erhalten. Bei einem Löschfehler bleibt die neue Generation aktiv und die App versucht die Bereinigung beim nächsten Start erneut.

Die fertigen älteren Pakete bleiben vorläufig erhalten und belegen weiter Speicherplatz. Die Aufbewahrungsdauer ist offen. Der Umgang mit alten Paketen ohne Zellverzeichnis ist ebenfalls offen. Sie behalten ihr bisheriges Leseverhalten. Bei einem Altbestand ohne bestimmbaren Datenstand bleibt eine daraus gespeicherte Planung wie eine ältere Planungsdatei ohne feste Bindung lesbar.

Für den Offline-Wiederanlauf werden die Planungsdateien und die Regionsordner mit den benötigten Kartenständen gesichert. Bei geschlossener App werden die Regionsordner in `regionen/` zurückkopiert. Derselbe ursprüngliche Auszug kann den passenden Stand auch durch einen erneuten Bau bereitstellen. Das ausdrückliche Löschen einer Region entfernt alle ihre Pakete.

## Nachtrag 08.12.2026: Anzeige der Kartenstände nach einem Rückfall

Der Maintainer hat am 8. Dezember 2026 entschieden, dass den Vergleich der Kartenstände nur die planende Person am Rechner lesen muss, nicht die Einsatzkräfte auf Papier. Der Satz „Bildschirm und PDF nennen beide Stände“ im Abschnitt „Datenstand einer Planung“ gilt deshalb nur noch für den Bildschirm.

Auf dem Bildschirm nennen das Angebot beim Öffnen und die Hinweise im Seitenbereich beide Stände in Klartext: „Gespeichert:“ und „Vorhanden:“, jeweils mit Regionsname und Datum mit Uhrzeit in Ortszeit, etwa „Regierungsbezirk Köln, Stand 28.11.2026, 22:20“. Replikationssequenz und SHA-256-Summe bleiben in der Planungsdatei. Ein Stand ohne Zeitpunkt erscheint als „Stand unbekannt“, ein über die SHA-256-Summe erkannter Stand mit dem Zusatz „(eigener Auszug)“. Die Statuszeile zeigt den vorhandenen Stand in derselben Form.

Auf Papier steht kein Vergleich. Der Warnkasten auf jedem Blatt lautet bis zur Neuberechnung „Dichtheit nicht prüfbar. Die Planung beruht auf einem anderen Kartenstand und wurde nicht neu berechnet.“ Die Aufforderung „Bitte neu berechnen“ bleibt dem Bildschirm vorbehalten, weil sich auf Papier nicht neu berechnen lässt.

Die Datum-Zeit-Gruppe des THW (TThhmmMMMJJ, etwa 081106dez26) gilt nach Festlegung des Maintainers nur für einsatzbezogene Zeitangaben. Der Kartenstand gehört nicht dazu.

## Nachtrag 08.12.2026: Posten behalten nach einem Rückfall

Bisher hob nur eine Neuberechnung den Hinweis „Dichtheit nicht prüfbar“ nach einem Rückfall auf. Sie ersetzt alle Posten, auch die von Hand gesetzten oder verschobenen und solche, die schon eingeteilt oder ausgedruckt sind. Die Dichtheitsprüfung lief dabei auf dem vorhandenen Kartenstand mit, ihr Ergebnis wurde aber durch den Hinweis ersetzt.

Der Maintainer hat am 8. Dezember 2026 einen zweiten Weg freigegeben. Die Warnzeile auf dem Bildschirm bietet „Neu berechnen“ und „Posten behalten und prüfen“ als Knöpfe an; die Aufforderung „Bitte neu berechnen“ aus dem vorigen Nachtrag entfällt dafür auch auf dem Bildschirm. „Posten behalten und prüfen“ lässt alle Posten unverändert und bindet die Planung an den vorhandenen Kartenstand. Danach zeigt die App das Ergebnis der Dichtheitsprüfung auf diesem Stand: alle Zugänge gesperrt, offene Zugänge oder, bei einer ungeklärten Wegzuordnung nach ADR-0010 (Planimport und Prüfung der Dichtheit), weiterhin „Dichtheit nicht prüfbar“. Posten, deren Weg fehlt, bleiben als nicht mehr passend markiert. Der Schritt geschieht nur auf ausdrücklichen Klick, nie beim Öffnen, und lässt sich rückgängig machen. Fehlen Kartendaten, sind beide Knöpfe gesperrt.

Die Entscheidung beruht darauf, dass die Dichtheitsprüfung auf dem neuen Stand genauso aussagekräftig ist wie bei jeder von Hand geänderten Planung. Verloren geht nur die Gewähr, dass die Posten die kleinstmögliche Zahl bilden; das betrifft den Personalbedarf, nicht die Sicherheit. Verworfen wurden das stille Übernehmen des Prüfergebnisses beim Öffnen, weil es den neuen Stand ohne Zustimmung übernähme, und eine Neuberechnung nur der berechneten Posten um feste Handposten herum, weil der Minimalschnitt keine festen Posten kennt und gemischte Ergebnisse schwer nachzuvollziehen wären.
