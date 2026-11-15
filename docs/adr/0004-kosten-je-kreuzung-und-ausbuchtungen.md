# ADR-0004: Kosten je Kreuzung statt je Wegabschnitt, Kreuzungsbereiche, Ausbuchtungen ohne Ausgang

- **Status:** Angenommen, Grenzwerte zur Prüfung durch den Maintainer
- **Datum:** 15.11.2026
- **Entschieden von:** Claude, im Auftrag des Maintainers „Postenplatzierung plausibilisieren; prüfen, ob Kosten im Minimalschnitt pro Kreuzungsknoten statt pro Kante sinnvoller sind“ (offener Punkt c der Übergabe)
- **Quelle:** Auswertung mit gespeicherten Overpass-Daten um THW OV Aachen, 15.11.2026

## Kontext

Der Minimalschnitt rechnete Kosten je durchtrenntem Wegabschnitt. Erst danach legte die App Posten an einer Kreuzung zusammen. Der Schnitt wusste also nicht, dass ein Posten an einer Kreuzung alle Abzweige zugleich sperrt, und wählte Linien mit mehr Posten als nötig. Bei 300 m Radius um den OV fanden sich drei Fälle:

- **Vennbahnweg, Weiern, An der Unterbahn:** drei Posten an drei Knoten binnen 21 m, die vor Ort eine Kreuzung sind (OSM erfasst Straße, Fußwege und Bahntrassenweg getrennt).
- **Zufahrt am Im Erdbeerfeld:** zwei Posten an einer Zufahrtsschleife, die nur 4 m über den Verschiebebereich hinausragt und keinen Weg nach draußen hat. Jeder Knoten jenseits von *Radius + Verschiebung* galt als außen, auch eine solche Sackgasse.
- **Treppe und Fußweg „an der Einmündung Nordstraße“:** Das sah nach einer Kreuzung aus, die beiden Posten liegen aber 70 m auseinander an zwei verschiedenen Einmündungen. Hier war die Ortsbeschreibung irreführend, nicht die Platzierung (behoben mit Punkt b).

## Entscheidung

1. **Kreuzungsbereiche:** Kreuzungsknoten, die entlang der Wege höchstens 20 m auseinander liegen, bilden einen Bereich, solange keine zwei seiner Knoten mehr als 25 m Luftlinie trennen. Jeder Knoten mit drei oder mehr Abzweigen ist mindestens sein eigener Bereich.
2. **Kosten je Kreuzung:** Im Minimalschnitt ist jeder Kreuzungsbereich im Ring in Eingang und Ausgang geteilt, verbunden mit den Kosten eines Postens dort (Kräfte der anspruchsvollsten Wegeart am Bereich). Der Schnitt kann so wählen zwischen einem Posten auf einem einzelnen Weg und einem Posten, der die ganze Kreuzung sperrt.
3. **Posten am selben Bereich** werden immer zusammengefasst und stehen auf dessen Hauptknoten (meiste Straßennamen, dann meiste Abzweige). Die Ortsbeschreibung nennt dann die Kreuzung: „An der Unterbahn, Kreuzung Weiern und Vennbahnweg“.
4. **Ausbuchtungen:** Als außen zählt nur, was über Knoten jenseits von *Radius + Verschiebung* mehr als 50 m weiter hinausreicht. Eine flachere Ausbuchtung ohne eigenen Weg nach draußen liegt innerhalb der Absperrung.

## Prüfung

- **Dichtheit:** 768 Fälle (Radius 50 bis 1 000 m, Verschiebung 0, 10, 25 und 50 m, Brücken mitgezählt oder nicht), je eine Suche von innen über alle nicht gesperrten Wege: in keinem Fall ein Weg nach draußen, weder vorher noch nachher.
- **Personalbedarf:** über 101 Radien nie höher als vorher, niedriger bei 83. Beispiele: 300 m 30 statt 22 Kräfte (15 statt 11 Posten), 600 m 80 statt 64.
- **Rechenzeit:** Kurve über alle Radien 87 ms statt 43 ms, Netzaufbau 14 ms statt 6 ms.

## Verworfene Alternativen

- **Nur den Abstand fürs Zusammenfassen erhöhen** (etwa 20 m statt 5 m): fasst auch Posten an verschiedenen Wegen zusammen, die nur zufällig nahe liegen, und spart im Schnitt selbst nichts, weil der Schnitt die Ersparnis nicht kennt.
- **Kreuzungsbereich über Luftlinie statt Wegstrecke:** würde Knoten zweier paralleler Straßen ohne Verbindung zu einer Kreuzung machen.
- **Jede Ausbuchtung ohne Ausgang einschließen, egal wie tief:** könnte ganze Wohngebiete jenseits der Linie in die Absperrung nehmen, deren Bewohner dann ungesehen in den Sperrbereich laufen könnten.

## Folgen

- ⚠️ Die drei Grenzwerte (20 m Wegstrecke, 25 m Ausdehnung, 50 m Ausbuchtung) sind Annahmen von Claude, keine Erfahrungswerte aus dem Einsatz. Sie stehen als Konstanten in `src/plan.js` (`JUNCTION_SPAN`, `JUNCTION_EXTENT`, `POCKET_MAX`). Ob eine Kreuzung mit 20 m Ausdehnung für zwei Kräfte überschaubar ist und ob eine Ausbuchtung ohne Posten vertretbar ist, beurteilt der Maintainer.
- „Gesperrte Wege“ zählt jetzt jeden Weg, der eine gesperrte Kreuzung nach außen verlässt; die Zahl ist deshalb höher als vorher, obwohl es weniger Posten sind.
