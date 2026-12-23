# ActivityWatch

Deine Computer in Gladys, aus [ActivityWatch](https://activitywatch.net), der
freien Open-Source-Zeiterfassung, die auf deinem Computer läuft: ob jemand an
der Tastatur ist, die Anwendung im Vordergrund, die aktive Zeit des Tages und
die Zeit in einer deiner Kategorien. Mit Szenen-Auslösern, wenn du einen
Computer verlässt oder zu ihm zurückkehrst, einer Szenen-Aktion und einem
Dashboard-Widget.

## Was du bekommst

Ein Gerät pro Computer, den der ActivityWatch-Server kennt (nach seinem
Hostnamen benannt, `desk-pc`), mit diesen Funktionen:

- **An der Tastatur**: 1, solange der Computer benutzt wird, 0, wenn seit
  einer Weile niemand Tastatur oder Maus berührt hat (standardmäßig 3 Minuten
  in ActivityWatch) oder wenn der Computer aus ist oder schläft (keine
  aktuellen Daten);
- **Anwendung im Vordergrund** (`firefox`, `Code`…, `Keine`, wenn der
  Computer aus ist);
- **Aktive Zeit heute** (Minuten an der Tastatur, seit Mitternacht in der
  Zeitzone von Gladys);
- **Fenstertitel**: nur wenn du **Fenstertitel veröffentlichen** aktivierst
  (standardmäßig aus: Ein Titel kann ein Dokument, eine Webseite oder eine
  Nachricht zeigen);
- **Zeit in Work heute** (für eine Kategorie namens `Work`): nur wenn du eine
  **zu verfolgende Kategorie** wählst; sie zählt die Kategorie und ihre
  Unterkategorien.

Die Werte stammen von den ActivityWatch-Watchern (`aw-watcher-afk` und
`aw-watcher-window` oder ihren Wayland-Entsprechungen): Die Integration liest
sie nur.

## Bevor du beginnst

ActivityWatch lauscht nur auf dem Computer selbst (`127.0.0.1`). Damit Gladys
es lesen kann, auf jedem Computer:

1. Beende ActivityWatch.
2. Öffne die Konfigurationsdatei seines Servers, `config.toml` (lege sie an,
   wenn sie fehlt):
   - Linux: `~/.config/activitywatch/aw-server-rust/config.toml`;
   - Windows: `%LOCALAPPDATA%\activitywatch\aw-server-rust\config.toml`;
   - macOS: `~/Library/Application Support/activitywatch/aw-server-rust/config.toml`.
3. Füge diese Zeilen hinzu und starte ActivityWatch neu:

   ```toml
   address = "0.0.0.0"
   port = 5600

   [auth]
   api_key = "waehle-einen-langen-zufaelligen-schluessel"
   ```

4. Erlaube den TCP-Port 5600 in der Firewall des Computers, am besten nur
   von der Adresse von Gladys.

Der Teil `[auth]` ist optional (ActivityWatch 0.14 oder neuer), aber
empfohlen: Ohne ihn kann jeder in deinem Netzwerk deine Aktivität lesen. Gib
allen Computern denselben Schlüssel. Der ältere Python-Server (`aw-server`)
nutzt `aw-server/aw-server.toml` mit `host = "0.0.0.0"` unter `[server]`, ohne
Schlüssel.

## Konfiguration

1. Öffne den Tab **Konfiguration** der Integration.
2. **Serveradressen**: die Adresse jedes Computers mit ActivityWatch, durch
   Kommas getrennt (`192.168.1.30, 192.168.1.31`). Der Port ist standardmäßig
   5600; `http://192.168.1.30:5600` geht auch.
3. **API-Schlüssel (optional)**: der `api_key` aus dem Teil `[auth]`, falls
   du einen gesetzt hast.
4. Optionen: die **zu verfolgende Kategorie** (wie in der ActivityWatch-
   Weboberfläche benannt, `Work` oder `Work > Programming`),
   **Fenstertitel veröffentlichen**, das **Aktualisierungsintervall**
   (standardmäßig 30 Sekunden, 10 Sekunden bis 1 Minute), die **Sprache der
   Texte** (Funktionsnamen, beim Hinzufügen des Geräts festgelegt, und
   Meldungen).
5. Speichere und füge die Computer über den Tab **Entdecken** hinzu.

Die Aktion **Verbindung testen** liest die Server sofort und listet die
gefundenen Computer auf. Die Kategorien sind die in der
ActivityWatch-Weboberfläche gespeicherten (**Settings → Categories**): Wurden
sie nie gespeichert, speichere sie dort einmal.

## Szenen

Auslöser in der Kategorie **Integrationen** des Szenen-Editors (Gladys 5.1
oder neuer), für einen Computer oder alle:

- **Zurück am Computer**: Ein Computer wird nach einer Pause wieder benutzt
  oder eingeschaltet. Variablen: Computer, Minuten weg, Anwendung.
- **Weg vom Computer**: Ein Computer hat seit einer Weile keine Eingabe oder
  ist aus. Variablen: Computer, Minuten der Sitzung, aktive Minuten heute,
  ausgeschaltet.

Aktion:

- **Computeraktivität lesen**: ob ein Computer (oder einer von ihnen) benutzt
  wird, seine Anwendung und seine aktive Zeit heute, als Satz für eine
  Nachricht oder eine Sprachansage („desk-pc in Benutzung (firefox), heute 2 h
  10 aktiv“), mit den Werten als Variablen für die nächsten Aktionen.

Ein Schwellenwert („mehr als 3 Stunden Bildschirm heute“) ist eine
Szenen-Bedingung auf der Funktion **Aktive Zeit heute**.

## Dashboard

Das Widget **Computer** zeigt die aktive Zeit heute, die Zeit in der
gewählten Kategorie, ein Balkendiagramm der letzten 7 Tage und eine Zeile pro
Computer (in Benutzung mit seiner Anwendung, inaktiv, aus). Es zeigt alle
Computer oder den gewählten, und Kategorie, Diagramm und Anwendung lassen
sich in den Widget-Einstellungen ausblenden.

## Grenzen

- Nur lesend: Die Integration schreibt nie in ActivityWatch.
- „Heute“ beginnt um Mitternacht in der Zeitzone von Gladys, nicht beim
  „Tagesbeginn“ der ActivityWatch-Weboberfläche (standardmäßig 4 Uhr): Früh
  am Morgen können die Zeiten von der Weboberfläche abweichen.
- Die aktive Zeit ist die Zeit an der Tastatur (AFK-Watcher); die
  Kategoriezeit zählt die Fenster während dieser Zeit, wie die Weboberfläche.
- Ein ActivityWatch-Server läuft meist auf dem Computer, den er beobachtet:
  Antwortet er nicht mehr, nachdem er einmal geantwortet hat, werden seine
  Computer als abwesend gezeigt, nicht als Fehler. Ein Server, der nie
  geantwortet hat, ist ein Fehler.
- Jede Abfrage kostet eine Anfrage pro Server, eine pro Watcher eines
  benutzten Computers und die Tageswerte höchstens einmal pro Minute: leicht
  für den Server.
- Getestet gegen einen echten ActivityWatch-Server (aw-server-rust 0.14.5)
  mit Ereignissen, wie die Watcher sie schreiben, noch nicht auf vielen
  Rechnern: **Feedback willkommen**.

## Fehlerbehebung

- **Keine Antwort**: ActivityWatch lauscht nur auf `127.0.0.1` (siehe „Bevor
  du beginnst“), die Firewall blockiert Port 5600, oder der Computer ist aus.
- **API-Schlüssel abgelehnt**: Kopiere den `api_key` aus dem Teil `[auth]`
  erneut; er muss auf allen Servern gleich sein.
- **Diese Adresse antwortet nicht wie ActivityWatch**: Prüfe Adresse und
  Port.
- **Kein Computer gefunden**: Die Watcher laufen auf diesem Computer nicht
  (das ActivityWatch-Symbol in der Taskleiste startet sie).
- Die Logs der Integration (Integrationen → ActivityWatch → Logs) sagen mehr;
  `LOG_LEVEL=debug` zeigt jede Abfrage.

## Feedback

Feedback willkommen: Eröffne ein Issue auf
<https://github.com/guim31/gladys-activitywatch/issues> oder schreib im
Gladys-Forum.
