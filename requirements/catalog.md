# Kriterienkatalog für Anforderungen

Zentraler Katalog, gegen den `cova ai check <confluence-seite>` eine Anforderung prüft. Testerinnen und Tester pflegen
ihn hier per Pull Request. Jedes Kriterium hat eine ID (erscheint im Confluence-Kommentar), eine Prüffrage und
Hinweise. Halte den Katalog knapp: er geht bei jeder Prüfung vollständig an die KI (kostet AI-Credits).

Status je Kriterium: ✅ erfüllt · ⚠️ teilweise · ❌ offen · – nicht anwendbar

## T – Testbarkeit & Akzeptanzkriterien

- **T1 Akzeptanzkriterien vorhanden** – Gibt es ausdrücklich benannte Akzeptanzkriterien?
  Hinweis: ein eigener Abschnitt, eine Tabelle oder Given/When/Then. ❌ wenn nur Fließtext ohne prüfbare Kriterien.
- **T2 Akzeptanzkriterien prüfbar** – Lässt sich jedes Kriterium eindeutig mit bestanden/nicht bestanden bewerten?
  Gut: „Bei falscher PIN erscheint ‚PIN ungültig‘ und die Eingabe wird geleert.“ Schlecht: „Fehler werden sauber behandelt.“
- **T3 Erwartete Ergebnisse konkret** – Sind Meldungen, Werte, Zustände, Statuswechsel oder Daten benannt?
- **T4 Vorbedingungen und Testdaten ableitbar** – Ist klar, welcher Ausgangszustand und welche Daten nötig sind
  (Kundentyp, Depot, Konto, Konfiguration)?
- **T5 Rollen und Berechtigungen** – Ist beschrieben, wer die Funktion nutzen darf und was andere sehen?

## E – Eindeutigkeit & Vollständigkeit

- **E1 Keine vagen Begriffe** – Kommen unbestimmte Begriffe ohne Maß vor?
  Signalwörter: schnell, zeitnah, ggf., gegebenenfalls, etc., usw., benutzerfreundlich, intuitiv, möglichst,
  in der Regel, angemessen, flexibel, einfach, sollte. Jede Fundstelle zitieren.
- **E2 Fehler- und Ausnahmefälle** – Ist beschrieben, was bei ungültiger Eingabe, Timeout, nicht erreichbarem
  Fremdsystem oder fehlenden Daten passiert?
- **E3 Grenzwerte und Validierungen** – Sind Pflichtfelder, Formate, Längen, Min/Max-Werte und Rundungen festgelegt?
- **E4 Offene Punkte markiert** – Sind TODOs, „tbd“, „in Klärung“ oder Platzhalter vorhanden? Jeden auflisten.
- **E5 Abgrenzung** – Ist klar, was nicht zum Umfang gehört (Out of Scope)?

## K – Konsistenz & Abhängigkeiten

- **K1 Widerspruchsfrei** – Widersprechen sich Aussagen innerhalb der Seite (Text, Tabelle, Bild-Beschreibung)?
  Beide Stellen zitieren.
- **K2 Einheitliche Begriffe** – Wird dasselbe Ding immer gleich benannt (z. B. nicht abwechselnd Depot / Konto)?
- **K3 Schnittstellen und Abhängigkeiten** – Sind beteiligte Fremdsysteme, Schnittstellen, Batches und andere
  Teams genannt, inklusive deren Verhalten im Fehlerfall?
- **K4 Verweise auflösbar** – Sind referenzierte Jira-Tickets, Seiten und Dokumente angegeben und eindeutig?
