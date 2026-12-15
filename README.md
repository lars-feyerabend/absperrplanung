# Absperrplanung

Eine Desktop-App, die eine Absperrung um einen Einsatzort plant: Sie findet jeden Weg, der in das Gebiet führt, schlägt Absperrposten an den richtigen Stellen vor, rechnet den Personalbedarf aus und druckt eine Lageübersicht, eine Postenliste und Handkarten für die eingesetzten Kräfte. Die App arbeitet offline; kein Einsatzort verlässt den Rechner.

![Planung einer Absperrung um den Katschhof in Aachen mit 16 Posten, Bereitstellungsraum, Anfahrtsweg, Sammelplatz und taktischen Zeichen](docs/bilder/planung.png)

## Wofür

**Für wen:** Führungskräfte und Planende im THW, bei Feuerwehren und in anderen Hilfsorganisationen, die eine Absperrung vorbereiten oder üben, etwa für eine Bombenentschärfung, eine Großveranstaltung oder eine Gefahrstofflage. Die App ist für das Notebook mit Drucker gedacht, nicht für das Handy.

**Welches Problem:** Wer eine Absperrung auf der Karte plant, übersieht leicht einen Fußweg, eine Zufahrt oder eine Treppe, und wie viele Kräfte ein Radius braucht, weiß man erst, wenn alle Posten eingezeichnet sind. Die App liest alle Wege aus OpenStreetMap, bestimmt mit einem Minimalschnitt die kleinste Zahl an Posten, die das Gebiet dicht abriegelt, und meldet jeden Zugang, der offen bleibt. Umgekehrt rechnet sie aus, welcher Radius mit dem vorhandenen Personal absperrbar ist.

**Was dabei herauskommt:** eine Planung, die man von Hand verfeinern kann (Posten verschieben, Bereitstellungsräume, Anfahrtswege und taktische Zeichen einzeichnen), und ein Ausdruck mit Lageübersicht, Postenliste und je Posten einer Handkarte mit Koordinaten in UTMREF und Dezimalgrad, auch als PDF.

## So sieht es aus

**Abschätzen:** Posten und Kräfte für einen Radius, mit Diagramm des Personalbedarfs und Vorschau in der Karte.

![Abschätzen: 16 Posten und 32 Kräfte bei 220 m Radius, Diagramm des Personalbedarfs je Radius](docs/bilder/abschaetzen.png)

**Planen:** Infokarte eines Postens mit änderbarer Zahl der Kräfte; das Overlay „Gesperrter Bereich“ zeigt grün, welche Wege die Posten abschirmen.

![Planen: ausgewählter Posten mit Infokarte, grün markierte abgeschirmte Wege](docs/bilder/planung-auswahl.png)

**Ausdruck:** Lageübersicht auf DIN A4 quer mit Legende, Postenliste und Handkarte je Posten.

| Lageübersicht | Handkarte |
|---|---|
| ![Lageübersicht mit Posten, Markierungen und Legende](docs/bilder/ausdruck-uebersicht.png) | ![Handkarte für Posten 15 mit Koordinaten, Karte und Feldern zum Ausfüllen](docs/bilder/ausdruck-handkarte.png) |

**Kartendaten:** Regionen von Geofabrik, ausgewählt in Spalten wie im Finder, mit Größe des Downloads.

![Dialog Regionen mit Deutschland, Nordrhein-Westfalen und Regierungsbezirk Köln](docs/bilder/regionen.png)

Die Bilder zeigen ein Beispiel: eine Absperrung von 220 m um den Katschhof in Aachen.

## Ausprobieren

In wenigen Minuten zur ersten Absperrung, ohne Konto und ohne weitere Software:

1. **Herunterladen:** Unter [Releases](https://github.com/lars-feyerabend/absperrplanung/releases) liegt je Version:
   - **Windows (x64):** `Absperrplanung-<Version>-win-x64.exe`, ein Installer, der ohne Adminrechte in den Benutzerordner installiert und Verknüpfungen im Startmenü und auf dem Desktop anlegt.
   - **macOS (Apple Silicon):** `Absperrplanung-<Version>-mac-arm64.dmg`; die App aus dem Fenster in den Ordner „Programme“ ziehen.
   - **Linux (x64):** `Absperrplanung-<Version>-linux-x86_64.AppImage`, ohne Installation lauffähig.
   - `SHA256SUMS.txt` mit den Prüfsummen der Dateien.
   osmium ist in jedem Build enthalten; es muss nichts zusätzlich installiert werden. Die App hat keine automatische Aktualisierung: Eine neue Version lädt man von Hand.
2. **Erster Start:** Die Builds sind nicht signiert (ADR-0005, Entscheidung 8). Das Betriebssystem fragt deshalb beim ersten Start nach:
   - **macOS:** Die App lässt sich zunächst nicht öffnen. In den Systemeinstellungen unter „Datenschutz & Sicherheit“ erscheint ein Hinweis auf die Absperrplanung; dort „Trotzdem öffnen“ wählen und bestätigen.
   - **Windows:** Beim Start des Installers erscheint „Der Computer wurde durch Windows geschützt“. Auf „Weitere Informationen“ klicken, dann auf „Trotzdem ausführen“. Adminrechte braucht die Installation nicht.
   - **Linux:** Die Datei ausführbar machen (`chmod +x Absperrplanung-*.AppImage`) und starten. Manche Systeme brauchen dafür das Paket `libfuse2`.
   Bilder dieser Schritte kommen mit dem ersten Release dazu.
3. **Region laden:** Beim ersten Start bittet die App, eine Region zu laden. Der Dialog „Regionen“ zeigt die Regionen in Spalten wie der Finder, jeweils mit der Größe des Downloads. Eine Region wählen, etwa Deutschland › Nordrhein-Westfalen › Regierungsbezirk Köln, und rechts „Herunterladen“ drücken. Die App lädt den Auszug von Geofabrik (Köln: 226 MB) und bereitet ihn auf (etwa eine Minute). Auf dem Rechner bleiben dafür rund 350 MB je Regierungsbezirk.
4. **Ort wählen:** Adresse, Ort oder Koordinaten oben suchen oder in der Übersichtskarte einen Punkt setzen. Koordinaten gehen als Dezimalgrad wie bei Google Maps („50.757389, 6.159270“) oder als UTMREF („32U LB 12345 67890“). Reicht der Umkreis über die geladenen Regionen hinaus, rechnet die App nicht und nennt die Region, die fehlt (ADR-0006).
5. **Abschätzen oder gleich planen:** „Abschätzen“ zeigt Posten und Kräfte für einen Radius oder den Radius für vorhandene Kräfte, mit Diagramm und Vorschau in der Karte; „Radius übernehmen“ beginnt die Planung. „Ohne Abschätzung planen“ nimmt den Radius aus der Kopfleiste.
6. **Planen:** Posten verschieben, löschen oder von Hand setzen, Markierungen und taktische Zeichen einzeichnen, messen (siehe „Planen von Hand“). Offene Zugänge zeigt die App rot.
7. **Ausdruck:** „Postenliste erzeugen …“ öffnet die Druckansicht mit Lageübersicht, Postenliste und auf Wunsch Handkarten, farbig oder für Schwarzweiß. Oben rechts stehen „Drucken“ und „PDF speichern“; das PDF entsteht direkt, ohne den Druckdialog, und landet dort, wo man es im Dialog des Systems ablegt. Sind mehrere Vorschauen offen, speichert jede ihre eigenen Einträge.
8. **Aktualisieren:** Im Dialog „Regionen“ die Region wählen und „Aktualisieren“ drücken, oder oben „Alle aktualisieren“. Die App lädt nur die täglichen Änderungsdateien (Köln etwa 0,15 MB je Tag) und baut das Paket neu auf.

Die App merkt sich Radius, Wegearten und Kräfte je Posten, aber nie einen Mittelpunkt. Nach dem Schließen ist kein Einsatzort mehr auf dem Gerät gespeichert, außer in einer Planungsdatei, die man selbst gespeichert hat.

**Datenschutz:** Die App arbeitet offline. Ins Netz geht sie nur über den Dialog „Regionen“, um das Verzeichnis und die Kartendaten von Geofabrik zu laden oder zu aktualisieren; dabei erfährt Geofabrik nur, welche Region geladen wird, nie einen Einsatzort (ADR-0005, „Externe Dienste“ unten).

## Grenzen

- **Planungshilfe, keine Erkundung:** Die App rechnet mit den Wegen, die in OpenStreetMap erfasst sind. Fehlt dort ein Weg oder ist er falsch eingetragen, fehlt auch der Posten. Die Planung ersetzt nicht die Erkundung vor Ort, und die Verantwortung für die Absperrung bleibt bei der Führungskraft im Einsatz.
- **Stand der Daten:** Die App zeigt in der Statuszeile und auf der Lageübersicht im Ausdruck, von wann die Kartendaten sind. „Aktualisieren“ im Dialog „Regionen“ holt die Änderungen seit dem letzten Laden und schaltet den neuen Kartenstand nach der Prüfung als Ganzes frei. Offene Planungen verwenden weiter ihren bisherigen Stand.
- **Kein offizielles Werkzeug:** Die Absperrplanung ist ein privates Projekt und kein Produkt des THW oder einer anderen Organisation.
- **Geräte:** gedacht für Notebook oder Desktop mit Drucker unter Windows, macOS (Apple Silicon) und Linux, nicht für das Handy.

## Fragen und Feedback

Fragen, Fehler und Wünsche bitte als [Issue auf GitHub](https://github.com/lars-feyerabend/absperrplanung/issues). Hilfreich sind die Version (steht im Dateinamen des Downloads), das Betriebssystem und was man getan hat. Eine Sicherheitslücke bitte nicht als Issue, sondern privat melden; wie das geht, steht in `SECURITY.md`.

⚠️ Issues sind öffentlich. Bitte keine echten Einsatzorte, Planungsdateien oder Ausdrucke realer Lagen hochladen; für einen Fehler genügt fast immer eine vergleichbare Stelle oder eine Beschreibung.

Die App steht unter der EUPL-1.2 (`LICENSE`); Bestandteile anderer und ihre Lizenzen stehen in `THIRD-PARTY-NOTICES.md`.

## Planen von Hand

Die Werkzeuge stehen links in der Karte, sobald die Planung läuft (ADR-0007). Verwandte Werkzeuge teilen sich einen Knopf mit einem kleinen Dreieck in der Ecke: Ein Klick nimmt das zuletzt gewählte, langes Drücken oder ein Rechtsklick öffnet die übrigen.

- **Auswählen:** Klick wählt einen Posten oder eine Markierung, Ziehen verschiebt, Entf löscht, Esc hebt die Auswahl auf. Die Infokarte eines Postens zeigt Ort, Herkunft und Koordinaten; in der Planung lassen sich dort die Einsatzkräfte des Postens mit − und + ändern. Bei Markierungen verändern die Anfasser die Form; ein Doppelklick auf eine Kante fügt einen Eckpunkt ein.
- **Posten setzen:** Ein gestrichelter Posten folgt dem Mauszeiger und zeigt, wo der Posten einrasten würde; ein Klick setzt ihn. Er rastet am nächsten Kreuzungsbereich (bis 12 m) oder Weg (bis 15 m) ein; weiter weg wird er ein freier Posten ohne Sperrwirkung (grau).
- **Linie, Pfeil, Fläche:** Punkte klicken, Doppelklick oder Eingabe beendet. **Rechteck, Kreis:** zwei Klicks. **Text:** ein Klick. Name, Farbe (acht Farben), Füllung und Linienart stehen im Seitenbereich; der Name erscheint an der Markierung und in der Legende.
- **Taktisches Zeichen:** Auswahl aus 996 Zeichen mit Suche und Gruppen, dann ein Klick in die Karte. Drei Größen; die Zeichen sind kräftig nachgezeichnet, ihr Name erscheint als Tooltip am Mauszeiger und in der Legende des Ausdrucks, nicht auf der Karte.
- **Messen:** Punkte klicken, Teilstrecken und Summe erscheinen; „Als Linie übernehmen“ macht daraus eine Markierung.
- **Gesperrter Bereich** (Schild rechts oben in der Karte): färbt die Wege innerhalb der Linie grün und die Wege nach außen rot. Offene Zugänge stehen rot mit Ausrufezeichen in der Karte; „Zeigen“ in der Hinweiszeile springt hin.
- **UTMREF-Gitter** und **Koordinaten unter dem Mauszeiger** lassen sich im Menü oben links ein- und ausschalten. Die Koordinaten stehen unten rechts in der Karte, UTMREF zuerst, darunter Dezimalgrad. ⌘ C (Windows und Linux: Strg C) kopiert die Dezimalgrad unter dem Mauszeiger; in der Infokarte eines Postens kopiert ein Klick auf eine Koordinate sie.

Den Seitenbereich mit Postenliste und Markierungen blendet der Knopf rechts oben in der Kopfleiste ein und aus. Rückgängig und Wiederholen gehen über ⌘ Z und ⇧ ⌘ Z oder die Pfeile im Seitenbereich. „Neu berechnen“ ersetzt alle Posten, lässt Markierungen aber stehen.

**Speichern:** nur als Datei, über das Menü „Datei“ oder das Menü oben links (⌘ S, ⌘ O). Die Datei enthält Ort, Radius, Posten, Markierungen, die Einstellungen der Berechnung und, soweit bestimmbar, den Kartenstand. Ungespeicherte Änderungen zeigt ein Punkt im Fenstertitel. Beim Öffnen bleibt die bisherige Planung samt Speicherziel aktiv, bis die neue Datei und ihre Kartendaten bereit sind. Ein passender Kartenstand kann auch aus demselben Auszug auf einem anderen Rechner stammen. Fehlt er, bietet die App bei vorhandener Gebietsabdeckung an, die Planung mit dem angezeigten vorhandenen Stand zu öffnen. Bis zur Neuberechnung melden Bildschirm und Ausdruck „Dichtheit nicht prüfbar“. Der Bildschirm nennt dazu beide Stände mit Region, Datum und Uhrzeit; der Ausdruck vermerkt nur, dass die Planung auf einem anderen Kartenstand beruht und nicht neu berechnet wurde. Statt neu zu berechnen, kann man mit „Posten behalten und prüfen“ alle Posten behalten; die Planung gilt dann für den vorhandenen Stand, und die App zeigt das Ergebnis der Dichtheitsprüfung auf diesem Stand. Ältere Dateien ohne festen Stand verwenden weiterhin die verfügbaren Regionen.

Die Berechnungseinstellungen einer geöffneten Datei gelten für diese Planung. Wer dort Optionen ändert, speichert sie mit der Planung. Bei einem neuen Mittelpunkt gelten wieder die persönlichen Standardwerte. Überschreitet eine Datei die Mengengrenzen für Posten, Kräfte, Wegreferenzen, Markierungen oder Druck, nennt die App den Grund und lässt die bisherige Planung geöffnet.

**Dichtheit nicht prüfbar.** Dieser Hinweis erscheint bei neuen Paketen, wenn im Umkreis eine erwartete Kartenzelle fehlt oder unlesbar ist oder wenn die Regionsumrisse eine Lücke im Inneren lassen. Der Hinweis erscheint auch, wenn eine gespeicherte Wegzuordnung nicht zur Position des Postens passt, die Linie zu nah am Datenrand liegt oder das berücksichtigte Wegenetz schon ohne Posten keinen inneren Knoten mit dem äußeren Rand verbindet. Der Grund steht auch auf Lageübersicht, Postenliste und Handkarten. Einen Posten mit ungeklärter Zuordnung kann man prüfen und neu setzen. Die vorläufigen Grenzen für Wegzuordnung und Druck stehen in [ADR-0010 (Planimport und Prüfung der Dichtheit)](docs/adr/0010-planimport-und-dichtheit.md).

## Selbst bauen und entwickeln

Voraussetzungen: Node 18 oder neuer, Git und osmium-tool.

```bash
brew install osmium-tool        # macOS; Linux: Paket osmium-tool; Windows: conda-forge (osmium-tool)
npm install                     # lädt Electron und electron-builder für die Entwicklung
npm run app                     # startet die App
```

Die gepackte App verwendet ausschließlich das mitgelieferte osmium unter `resources/bin/<plattform>-<arch>/`. Fehlt es, fordert die App zur Neuinstallation auf. In der Entwicklung sucht die App zuerst über `OSMIUM_PATH`, dann in `/opt/homebrew/bin` und `/usr/local/bin` und zuletzt im Suchpfad.

Die Regionen liegen im Datenordner der App (macOS: `~/Library/Application Support/absperrplanung/regionen/`). Die App löscht nur installierte Regionen, deren Ordner direkt in diesem Ordner liegen. Beim Aktualisieren gilt die Region als aktuell, wenn die gültige Sequenznummer des Servers mit der installierten übereinstimmt. Meldet der Server einen ungültigen oder älteren Stand, zeigt die App einen Fehler an.

Auszug, Umriss, Zellen, Übersicht, Suchindex und Metadaten neuer Kartenstände liegen zusammen unter `generationen/` im Ordner der Region. Ein fehlgeschlagener Bau lässt den bisherigen Stand verfügbar. Sobald der neue Stand aktiv ist, entfernt die App die abgelösten PBF-Auszüge. Die fertigen älteren Kartenpakete bleiben vorläufig erhalten. Für eine Offline-Wiederherstellung die Planungsdatei und die Regionsordner mit den benötigten Ständen sichern und bei geschlossener App zurückkopieren. „Löschen“ entfernt die ganze Region mit ihren Ständen. Einzelheiten stehen in [ADR-0011 (Kartengenerationen und Wiederanlauf)](docs/adr/0011-kartengenerationen-und-wiederanlauf.md).

Beim Laden eines Auszugs prüft die App die von Geofabrik angegebene MD5-Summe. Fehlt sie, endet der Vorgang mit einer Fehlermeldung. Für einen Auszug gelten 64 GiB und sechs Stunden, für eine tägliche Änderung 256 MiB komprimiert, 2 GiB entpackt und 30 Minuten. Eine Weiterleitung verlängert die Frist nicht. Die App berücksichtigt den freien Platz am Ziel und lässt beim Schreiben der Downloads 256 MiB frei. Der anschließende Paketbau braucht zusätzlichen Platz.

Beim Lesen eines Pakets gelten entpackt 16 MiB je Zelle und 128 MiB je Zellabfrage, 512 MiB für die Übersicht und 1 GiB für den Suchindex einer Region. Übersicht und Suchindex sind so bemessen, dass auch ganz Deutschland als eine Region hineinpasst; nachgemessen ist das nicht.

In der Entwicklung bietet der Dialog „Regionen“ zusätzlich „Auszug aus Datei übernehmen“: Ein schon vorhandener Auszug (`…-latest.osm.pbf` mit der passenden `.poly`-Datei daneben) wird ohne Download übernommen. So muss Geofabrik nicht bei jedem Versuch neu liefern.

Ein Regionspaket lässt sich auch ohne App bauen:

```bash
npm run region -- --pbf koeln-regbez-latest.osm.pbf --out paket-koeln
```

### Paketieren und Release erstellen

Ein Paket für die eigene Plattform entsteht in zwei Schritten (ADR-0005, Nachtrag Build und Release):

```bash
VCPKG_ROOT=~/vcpkg tools/build-osmium.sh   # osmium statisch gebaut nach vendor/osmium/<plattform>-<arch>/
npm run dist                               # electron-builder, Ergebnis in dist/
```

`tools/build-osmium.sh` baut osmium-tool mit libosmium und protozero. Es prüft die Tags dieser drei Projekte gegen die festgelegten Commits. Boost, bzip2, expat, lz4, zlib und nlohmann-json kommen über vcpkg und werden statisch gelinkt. Das Skript prüft, dass die Datei nur an Systembibliotheken hängt, und legt die Lizenztexte nach `vendor/licenses/`. Unter `vendor/herkunft/<plattform>-<arch>/` hält es fest, welcher Lauf osmium gebaut hat, und kopiert die Statusdatei von vcpkg mit allen installierten Ports; beides kommt nicht ins Paket. Der Release-Bau holt vcpkg per Commit. Für einen lokalen Bau checkt man nach dem Klonen denselben Commit mit `git -C ~/vcpkg checkout --detach "$(tools/build-osmium.sh --vcpkg-commit)"` aus und startet `~/vcpkg/bootstrap-vcpkg.sh -disableMetrics`.

Die Releases baut GitHub Actions (`.github/workflows/release.yml`) für Windows x64, macOS Apple Silicon und Linux x64. Ablauf für eine neue Version:

1. Bei Codeänderungen die Minor-Version in `package.json` und der Sperrdatei erhöhen (etwa von `1.0.3` auf `1.1.0`), committen und nach `main` bringen. Patch-Versionen sind für automatische Releases mit reinen Abhängigkeitsupdates vorgesehen.
2. Den freigegebenen Tag setzen und pushen, etwa mit `git tag v1.1.0` und `git push origin v1.1.0`. Der Tag muss zur Version passen, sonst bricht der Lauf ab.
3. Der Lauf baut alle drei Plattformen und veröffentlicht das Release direkt. „Run workflow“ in GitHub ist ein Probelauf ohne Release; die Dateien, die Stücklisten und der Entwurf des Release-Texts liegen dann als Artefakte am Lauf. Die Option „osmium ohne Cache neu bauen“ prüft dabei den Weg eines Tag-Laufs.

Was ein Release enthält und wie man es prüft:

- **Pakete** für die drei Plattformen und `SHA256SUMS.txt` mit den SHA-256-Prüfsummen aller Dateien des Releases.
- **Stückliste je Plattform** (`Absperrplanung-<version>-<plattform>.cdx.json`, Format CycloneDX 1.6). Sie nennt die App mit Quellcommit, Electron mit Chromium, Node und V8, osmium-tool, libosmium und protozero mit Tag und Commit, vcpkg mit Commit und alle Ports, die vcpkg im Build von osmium installiert hat, dazu die Schriften mit Prüfsumme und die taktischen Zeichen mit der Prüfsumme des Quellarchivs. Die Versionen von Electron, Chromium, Node und V8 liefert das Electron aus `node_modules`, das electron-builder paketiert; sie sind nicht aus dem fertigen Paket gelesen. Die Prüfsumme von osmium ist die der Datei im Paket. Unter macOS ändert sich die Datei beim Paketieren, vermutlich durch die Ad-hoc-Signatur der App; deshalb steht die Prüfsumme vor dem Paketieren zusätzlich dabei. Gegen das Schema von CycloneDX ist die Stückliste nicht maschinell geprüft.
- **Herkunft von osmium:** Ein Tag-Lauf baut osmium ohne Cache neu. Probeläufe und Pull Requests übernehmen osmium aus dem Cache; die Stückliste nennt dann den Lauf und den Commit, mit denen es gebaut wurde.
- **Release-Text:** Er beginnt mit Quellcommit und Lauf, den Versionen der Bestandteile, dem Ergebnis des Rauchtests je Plattform (so, wie er tatsächlich gelaufen ist), den Prüfsummen und dem Hinweis zur Signatur. Darunter folgen die Notizen, die GitHub aus den Pull Requests erzeugt. Das Skript dafür ist `tools/release-info.mjs`, geprüft von `test/release-info.mjs`.

macOS-Builds tragen eine Ad-hoc-Signatur, Windows- und Linux-Builds keine (ADR-0005, Entscheidung 8). Ein lokal gebautes DMG kann mit einem Entwicklerzertifikat aus dem eigenen Schlüsselbund signiert sein; zum Weitergeben gelten nur die Builds aus GitHub Actions.

### Tests

```bash
npm test                        # Rechenkern, Regionspakete, Wiederanlauf, Übertragungsgrenzen, App-Dateien, Stückliste
REGION_DIR=paket-koeln npm test # zusätzlich Abgleich eines gebauten Pakets mit den Daten vom 15.11.2026
REGION_PBF=koeln-regbez-latest.osm.pbf npm run test:app
REGION=<installierte region> node test/karte-tempo.mjs
```

Der Paket-Rauchtest startet auf Linux die entpackte App unter einem virtuellen Bildschirm (Node 22, nach dem Paketieren):

```bash
xvfb-run -a node test/release-smoke.mjs dist/linux-unpacked/absperrplanung dist/linux-unpacked/resources/bin/linux-x64/osmium
```

Der Test baut die Aachener Testregion mit dem osmium des geprüften Pakets in einem frischen Datenordner auf, zuerst im alten Layout der Versionen 1.0.x. Darüber schaltet er eine neue Kartengeneration so frei, wie es die App bei einer Aktualisierung tut, und prüft, dass der abgelöste Auszug entfernt ist. Vor dem Start legt er eine unfertige Generation und einen abgelösten Auszug ab, die die App beim Start selbst entfernen muss. Danach prüft er App-Version, die aktive Generation, Offline-Suche, Postenzahl und Dichtheit bei festem Mittelpunkt und Radius, Druckfenster, unbehandelte Ausnahmen und beide Netzprotokolle. Die Sollwerte stehen in `test/fixtures/sollwerte.json`. Bau und Freischaltung laufen im Node des Tests auf demselben Betriebssystem, nicht im Hintergrundprozess der App, weil das Paket ohne Netz zu Geofabrik keinen Weg zu einer neuen Region bietet. Ungeprüft bleibt deshalb, dass die App selbst osmium aufruft und eine Generation freischaltet.

Der Linux-Rauchtest läuft in jedem Release-Bau, auch bei Probeläufen für Abhängigkeitsupdates. Alle drei Plattformen werden gebaut und ihr beigelegtes osmium wird geprüft. Beim Push eines Release-Tags startet der Lauf zusätzlich die App vom DMG, nach stiller NSIS-Installation und aus dem AppImage. Für einen Probelauf lässt sich in „Run workflow“ die Option für den vollständigen Test einschalten. Ein Lauf allein mit dem Linux-Rauchtest kann plattformspezifische Startfehler unter macOS und Windows übersehen.

`npm run test:app` startet die App, übernimmt den Auszug und prüft Start ohne Region, Übersicht, Suche, Posten, die Sperre am Regionsrand, UTMREF, Posten löschen und von Hand setzen samt Lücken-Prüfung, Markierung und taktisches Zeichen, Speichern und Öffnen ohne Spur im Datenordner, das Druckfenster mit Übersicht quer, Legende und Handkarten und die Netzverbindungen der App auf Systemebene (`lsof`). Erwartet sind nur Verbindungen zu Geofabrik und zur Fernsteuerung auf 127.0.0.1. Der Test prüft auch die Schließwarnung, den Dateiwechsel, den Inhalt der PDFs aus zwei gleichzeitig geöffneten Vorschauen und das Löschen der installierten Testregion. Er braucht macOS und `pdftotext` aus Poppler und läuft außerhalb der Sandbox.

`test/karte-tempo.mjs` misst, wie schnell die Karte beim Verschieben und Zoomen folgt (Modus „Abschätzen“, 1000 m in Wuppertal-Elberfeld, Zeichenzeit je Bild und lange Aufgaben). Er braucht den Ordner einer installierten Region, die Wuppertal enthält (Regierungsbezirk Düsseldorf), liest ihn nur und läuft ebenfalls nur außerhalb der Sandbox.

## Externe Dienste

🔴 **Die App nutzt ausschließlich Dienste, deren Betreiber und Server in der EU oder in Großbritannien sitzen, vorzugsweise in Deutschland.** Dienste mit Bezug zu anderen Ländern sind ausgeschlossen. Festgelegt vom Maintainer am 15.11.2026 für die EU, am 29.11.2026 um Großbritannien erweitert (ADR-0003). Ein neuer Dienst kommt erst nach Prüfung von Betreiber und Serverstandort in diese Liste und in den Code.

⚠️ **Noch nicht entschieden:** Dienste mit Betreiber in der EU oder in Großbritannien, die über das Netz eines Anbieters aus den USA ausgeliefert werden (etwa Fastly). Solche Dienste sind bis zu einer Entscheidung nicht im Einsatz.

| Dienst | Wofür | Betreiber | Server | Adresse im Code |
|---|---|---|---|---|
| Geofabrik Download | Regionsverzeichnis, Größe der Auszüge (Abfrage nur der Kopfzeilen, sieben Tage zwischengespeichert), Auszüge, Umrisse, tägliche Änderungsdateien; nur beim Öffnen des Dialogs „Regionen“ und beim Laden, Übernehmen oder Aktualisieren einer Region. Den Vorschlag einer fehlenden Region beim Planen sucht die App im zuletzt geladenen Verzeichnis auf der Platte, ohne Netz | Geofabrik GmbH, Karlsruhe, Deutschland | Hetzner, Finnland | `https://download.geofabrik.de` (`electron/regions.mjs`) |
| Spiegel von Geofabrik bei der GWDG | Große Auszüge, auf die Geofabrik weiterleitet (etwa ganz Deutschland, ganz Europa); nur als Ziel einer solchen Weiterleitung und nur unterhalb des Geofabrik-Ordners | Gesellschaft für wissenschaftliche Datenverarbeitung mbH Göttingen (GWDG), Deutschland | GWDG, Göttingen, Deutschland | `https://ftp.gwdg.de/pub/misc/openstreetmap/download.geofabrik.de/` (`electron/region-transfer.mjs`, `MIRRORS`) |

Serverstandort geprüft am 29.11.2026 über die IP-Adressen und die RIPE-Datenbank. An Geofabrik geht dabei nur, welche Region geladen wird, nie ein Mittelpunkt.

Das Protokoll `app://` liefert die Startseite, das Stylesheet und Dateien aus `src/`, `fonts/` und `assets/`. Es prüft die Freigabe am aufgelösten Dateipfad. Die Content-Security-Policy beschränkt die Oberfläche auf eigene Inhalte. Der Hauptprozess blockiert fremde Anfragen und hält in `netzsperre.log` Uhrzeit und Art der Sperre fest. Bei Regionsanfragen stehen Uhrzeit, Methode und Dienstname in `netz.log`. Beide Protokolle behalten jeweils die aktuelle und die vorherige Datei mit höchstens 256 KiB pro Datei. Beim Start entfernt die App Protokolle im früheren Format mit vollständigen Adressen. Die App hat keinen automatischen Updater und keine Rechtschreibprüfung (die Wörterbücher kämen sonst von Google).

**Nicht verwendet:** kein Overpass und kein Photon mehr (bis 29.11.2026 im Einsatz, ADR-0002, ADR-0003), keine Kachelserver (die Karte zeichnet die App selbst), keine Schriftdienste (Inter und IBM Plex Mono liegen unter `fonts/`), keine Google-Dienste (die Koordinaten stehen nur im Zahlenformat von Google Maps), keine Analyse- oder Werbedienste.

**Lizenzlink:** Der Hinweis „© OpenStreetMap-Mitwirkende, ODbL“ auf der Karte verlinkt auf `https://www.openstreetmap.org/copyright` (OpenStreetMap Foundation, Großbritannien). Ein Klick öffnet den Browser des Systems; die App selbst lädt von dort nichts. Es ist die einzige Adresse, die sie so öffnen darf.

**Für die Entwicklung** liefern npm und GitHub (USA) die Pakete und veröffentlichen die App-Releases. GitHub Dependabot schlägt Updates für Electron, electron-builder und die GitHub Actions vor. Ein GitHub-Workflow gleicht wöchentlich die festgelegten Commits der nativen Abhängigkeiten mit den neuesten Veröffentlichungen ab und startet bei einem Updatevorschlag einen Release-Probelauf. Ein Download der App verrät nichts über einen Einsatz.

## Datenquellen

Die Kartendaten stammen aus OpenStreetMap, als Auszug von Geofabrik. Die App filtert mit osmium dieselben Merkmale, die früher die Overpass-Abfrage holte (Straßen und Wege, Gebäude, Landnutzung, Wasser, Bahn, Adressen, benannte Einrichtungen), und legt sie als Regionspaket ab: Zellen von etwa 4 × 4 km, eine Übersichtsebene und einen Suchindex (`tools/region-build.mjs`, Format in `src/regionformat.js`, Messungen in ADR-0005). Um einen Mittelpunkt liest sie die Zellen im früheren Umkreis (Wege 1,7 km, Gebäude und Adressen 1,4 km). Der Abgleich mit der Overpass-Abfrage vom 15.11.2026 ergab dieselben Posten über alle Radien und dieselben Ortsbeschreibungen.

## Wie die Posten bestimmt werden

1. Aus den OSM-Wegen entsteht ein Wegenetz (Knoten sind die OSM-Punkte, gemeinsame Punkte verbinden Wege).
2. Kreuzungsknoten, die entlang der Wege höchstens 20 m auseinander liegen, bilden einen Kreuzungsbereich (größte Ausdehnung 25 m). So gilt etwa die Kreuzung zweier Straßen mit einem Radweg, den OSM als drei Knoten erfasst, als eine Kreuzung.
3. Alles innerhalb von *Radius − Verschiebung* gilt als innen, alles außerhalb von *Radius + Verschiebung* als außen. Ausnahme: Eine Ausbuchtung jenseits davon, die höchstens 50 m tief reicht und keinen eigenen Weg nach draußen hat (etwa eine Zufahrtsschleife, die kurz über die Linie ragt), zählt nicht als außen und braucht deshalb keinen Posten.
4. Im Ring dazwischen sucht ein Minimalschnitt (Max-Flow, Dinic) die Absperrlinie, die am wenigsten Kräfte braucht. Ein Posten kann einen einzelnen Wegabschnitt sperren oder eine ganze Kreuzung mit allen Abzweigen; beides kostet die Kräfte je Posten, bei der Kreuzung die der anspruchsvollsten Wegeart dort. Bei gleichen Kosten gewinnt die Lösung, die näher an der Kreislinie liegt.
5. Posten am selben Kreuzungsbereich werden zu einem zusammengefasst, ebenso Posten, die näher als der eingestellte Abstand beieinander liegen.

Mit Verschiebung 0 entspricht das Ergebnis genau den Schnittpunkten der Wege mit der Kreislinie.

## Ortsbeschreibung

- **Benannte Straße:** Straßenname, Hausnummer in der Nähe und Lage zur nächsten Kreuzung, etwa „Eckenerstraße, in Höhe Hausnummer 38, ca. 130 m südwestlich der Kreuzung Weiern“.
- **Unbenannter Weg** (Zufahrt, Fußweg, Treppe): Die App folgt dem Weg bis zur ersten benannten Straße und nennt ihn danach, etwa „Zufahrt von Im Erdbeerfeld, in Höhe Hausnummer 20“. Liegt der Posten weiter als 20 m von der Abzweigung entfernt, kommt die Entfernung dazu, und Bezüge an der Abzweigung stehen dahinter: „Zufahrt von Nordstraße, ca. 45 m nach der Abzweigung in Höhe Hausnummer 85“.
- Als Kreuzung zählt nur ein Knoten, an dem mindestens zwei benannte Straßen zusammentreffen. Die eigene Straße erscheint nie als Querstraße.

## Aufbau

- `electron/main.mjs` Hauptprozess: Fenster, Menü, Protokoll `app://`, Netzsperre, Druckfenster, Planung als Datei
- `electron/preload.cjs` Schnittstelle `window.absperr` zwischen Oberfläche und Hauptprozess
- `electron/regions.mjs` Regionen: Verzeichnis, Laden, Aktualisieren, Löschen, Zellen, Suche, Abdeckung
- `electron/region-operations.mjs` prüft den Regionsstand, das Löschziel und die Auswahl von osmium
- `electron/region-generations.mjs` schaltet vollständige Generationen frei, findet frühere Stände und räumt abgebrochene Builds auf
- `electron/worker.mjs` Hintergrundprozess für osmium und den Aufbau
- `tools/region-build.mjs` baut das Regionspaket aus einem Auszug
- `src/regionformat.js` Zeilenformat der Zellen
- `src/region.js` liest die Daten um einen Mittelpunkt aus den Zellen
- `src/search.js` Offline-Suche nach Adresse, Straße, Ort und Einrichtung
- `src/coverage.js` Umrisse der Regionen, Prüfung des Umkreises
- `src/osm.js` Projektion in lokale Meter, Aufbereitung der OSM-Elemente
- `src/plan.js` Wegenetz, Minimalschnitt, Postenbildung, Einrasten (`postAt`), Lücken-Prüfung (`seal`), Speicherform der Posten
- `src/planung.js` Planungszustand, Rückgängig, Dateiformat
- `src/marks.js` Markierungen: Zeichnen, Treffer, Anfasser, Messen; `src/palette.js` Farben mit Graustufen-Ersatz
- `src/grid.js` UTMREF-Gitter
- `src/describe.js` Ortsbeschreibung (Straße, Hausnummer, Bezug zur Kreuzung)
- `src/coords.js` Google-Maps-Format, UTMREF hin und zurück, Erkennen von Koordinaten
- `src/render.js` Kartendarstellung auf Canvas, mit Übersichtsebene
- `src/print.js` Druckansicht mit Lageübersicht quer, Postenliste und Handkarten
- `src/regions-ui.js` Dialog „Regionen“
- `src/ui/` Seitenbereich, Werkzeugleiste mit Gruppen, Dialog „Optionen“, Markierungen im Seitenbereich
- `src/main.js` Oberfläche: Modi, Karte, Werkzeuge, Datei, Druckstart
- `tools/zeichen-import.mjs` prüft die festgelegte SHA-256-Summe von `release.zip` und liest die taktischen Zeichen nach `assets/zeichen/` ein

Kartendaten © OpenStreetMap-Mitwirkende, ODbL.
