# Codex aus einer Claude-Session nutzen

Für Claude-Sessions, die Codex (OpenAI) bauen oder gegenprüfen lassen. Alles hier ist am
2026-12-27 mit `codex-cli` 0.180.0 und einem Plus-Abo in einer Cloud-Session gemessen, außer
wo „ungeprüft“ steht. Lokal gilt die globale Config des Users; dieser Text ist für die Cloud.

## Einrichten (einmal pro Session)

1. **CLI:** `codex --version`; fehlt sie, `npm install -g @openai/codex`.
2. **Netz:** Die Umgebung muss `chatgpt.com`, `auth.openai.com` und
   `codex-cloud-backend.chatgpt.com` erlauben. Meldungen des Proxys zu `*.oaiusercontent.com` und
   `ab.chatgpt.com` sind folgenlos.
3. **Login:** `codex login status`. „Not logged in“ ⇒ `codex login --device-auth` im
   Hintergrund starten und dem User Link **und** Code schicken. Er gilt 15 Minuten, also nie auf
   Vorrat. Der User bestätigt mit dem Account, dessen Abo zählen soll. Lehnt die Seite ab, fehlt in
   den ChatGPT-Einstellungen unter „Security“ die Anmeldung per Gerätecode.
   Der Login liegt in `~/.codex/auth.json` im Container und ist in der nächsten Session weg.
   Die Datei nie ausgeben oder committen.

⚠️ **`codex debug models` beweist keinen Zugang:** Ohne Login zeigt es den eingebauten Katalog.
Erst ein echter Lauf zeigt, ob Modell und Limit reichen.

## Welcher Weg

| | Im Container | In Codex' eigener Cloud |
|---|---|---|
| Aufruf | `codex exec -m <modell> …` | `codex exec --cloud -m <modell> …` |
| Sieht | den Arbeitsbaum, auch Ungepushtes | einen eigenen Klon des Repos (Stand `master`) |
| Gut für | Gegenprüfung, kleine Umsetzung | abgeschlossene Aufgaben |
| Ergebnis | steht im Worktree | nur als Text, Patch anfordern |

Die Limit-Abfrage unten kennt nur ein gemeinsames Limit für beide Wege. Prompt über stdin
(`- < datei`), die Schlussantwort landet mit `-o <datei>` in einer Datei.

## Welches Modell

| Aufgabe | Aufruf |
|---|---|
| Normales Feature, Bugfix, Design und Optik | `-m gpt-6.2-sol --effort medium` |
| Kniffliges: Geräte-Sync, Playlists, Datenbank, Sicherheit, Datenverlust-Risiko, hartnäckiger Bug | `-m gpt-6.3-astra --effort high` |
| Gegenprüfung eines Diffs | `-m gpt-6.3-astra --effort high` |
| Stellen suchen, Texte, Kleinkram | `-m gpt-6.2-sol --effort low` |

Im Zweifel das stärkere. Mehr als `high` nur nach Rückfrage beim User. Die Beispiele unten zeigen den
Normalfall; für Kniffliges Modell und Stufe tauschen.

⚠️ **In der Cloud ungeprüft:** gemessen ist dort nur `gpt-6.3-astra` mit `medium`. `gpt-6.2-sol` und die Stufe
`high` sind im Modellkatalog gelistet, ein erfolgreicher Lauf steht noch aus (Limit war zu).

## Aufruf

**Codex liest `CLAUDE.md` nicht von selbst** (es sucht `AGENTS.md`, die gibt es hier nicht). Der
Auftrag nennt deshalb die Regeln, die gelten: „Lies zuerst `CLAUDE.md` und `.claude/INDEX.md`“
plus die passende Bereichsregel.

### Im Container

```bash
# Gegenprüfung, nur lesend
codex exec -m gpt-6.3-astra --effort high -s read-only \
  -c 'approval_policy="never"' --ephemeral --color never -o review.out - < review.txt

# Umsetzung, im eigenen Worktree gestartet
codex exec -m gpt-6.2-sol --effort medium -s workspace-write \
  --add-dir ~/.cache/uv --add-dir ~/.local/share/uv \
  -c 'sandbox_workspace_write.network_access=true' \
  -c 'approval_policy="never"' --ephemeral --color never -o impl.out - < impl.txt
```

⚠️ Ohne die beiden `--add-dir` und die Netzfreigabe kann Codex seine Tests nicht ausführen:
`uvx` bricht mit „Failed to initialize cache … Read-only file system“ ab. Der Code sieht dann fertig
aus und ist ungetestet.

### In Codex' eigener Cloud

```bash
codex exec --cloud -m gpt-6.2-sol --effort medium --color never -o impl.out - < impl.txt
```

- Der User muss GitHub in Codex verbunden haben. Sonst scheitert der Start mit
  `thread/start failed … RpcStatus { code: 7 }`, ohne den Grund zu nennen.
- `-s`, `--worktree` und Profile lehnt `--cloud` ab.
- Der Auftrag endet mit „nicht committen, nicht pushen, kein PR“ und verlangt als Schlussantwort die
  Basis (`git rev-parse HEAD`), die echte Testausgabe und den vollständigen Diff in **einem**
  ` ```diff `-Block (`git add -N .`, dann `git diff`). Den Block hier in eine Datei schreiben und auf
  derselben Basis anwenden: `git apply --check impl.patch && git apply impl.patch`.
- `uvx` funktioniert dort sofort, `yarn` fehlt und `corepack enable` scheitert an Rechten:
  `export PATH="$HOME/.local/bin:$PATH"; npm_config_prefix="$HOME/.local" npm i -g yarn@1`.

## Nachprüfen

Codex' Bericht ist kein Beleg. Die Hauptsession liest den Diff und fährt die Tests selbst. Ein „no
findings“ sagt für sich wenig; ob ein Review etwas taugt, zeigt ein absichtlich eingebauter Fehler in
einem Wegwerf-Worktree.

## Limit

Es gibt ein 5-Stunden- und ein Wochenlimit pro Account, geteilt mit allem, was sonst auf diesem
Account läuft. Ist es zu, bricht der Lauf nach Sekunden mit „You've hit your usage limit“ und dem Reset-Datum
ab. Stand abfragen: `codex app-server` starten, `initialize` und `initialized` senden, dann
`account/rateLimits/read` (JSON-RPC, eine Zeile pro Nachricht). Ist es zu oder fast leer, dem User
Bescheid geben und mit Subagenten weiterbauen.
