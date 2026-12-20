# Progettazione Architetturale – Missione Yago

**Obiettivo:** trasformare il prototipo [`missione_yago.html`](../missione_yago.html) in un'applicazione modulare, affidabile, offline-first, testabile automaticamente e pronta per una futura integrazione in Android WebView, **senza dipendenze esterne** e **senza complicare l'esperienza d'uso** per bambino e adulti.

---

## 1. Principi architetturali

1. **Zero dipendenze runtime:** HTML5, CSS3 e JavaScript standard (ES Modules). Nessun framework pesante, nessun cloud, nessun account.
2. **Separazione netta tra dominio puro e UI/DOM:** i moduli di calcolo (missioni, ricompense, minuti, timer, storico, validazione, migrazione, backup) sono funzioni pure o dipendono da astrazioni iniettabili (`clock`, `storage`), così da essere testabili in Node.js senza browser.
3. **Evoluzione incrementale:** la baseline [`missione_yago.html`](../missione_yago.html) resta intatta; la nuova struttura vive in `index.html` + `src/` e può essere completata per commit piccoli e indipendenti.
4. **Compatibilità totale con i dati esistenti:** all'avvio, eventuali chiavi legacy (`ys` e `ywYYYY-M-D`) vengono migrate automaticamente nel nuovo schema versionato senza cancellare i dati originali finché la migrazione non è confermata.
5. **Android-ready tramite astrazione di piattaforma:** Wake Lock, audio/vibrazione, notifiche e salvataggio file passano da un piccolo adapter (`platform.js`) capace di usare sia le Web API standard sia un futuro bridge nativo Android WebView (`window.YagoNative`).

---

## 2. Diagramma dei moduli

```mermaid
flowchart TD
    UI["8. Interfaccia (Main / Timer / Storico)"]
    ADULT["9. Area Adulti (PIN / Impostazioni / Validazione)"]

    CFG["1. Configurazione e Dati"]
    MIS["2. Motore Missioni"]
    REW["3. Sistema Ricompense"]
    MIN["4. Gestione Minuti"]
    TMR["5. Timer + WakeLock"]
    HIS["7. Storico"]
    BKP["10. Backup e Ripristino"]

    STO["6. Persistenza + Migrazione (localStorage)"]
    PLT["Adapter Piattaforma (Web API / Android Bridge)"]

    UI --> MIS
    UI --> REW
    UI --> MIN
    UI --> TMR
    UI --> HIS
    ADULT --> CFG
    ADULT --> HIS
    ADULT --> BKP
    ADULT --> STO

    MIS --> CFG
    REW --> MIS
    REW --> CFG
    MIN --> REW
    TMR --> MIN
    TMR --> PLT
    HIS --> STO
    BKP --> STO

    MIS --> STO
    MIN --> STO
    TMR --> STO
```

---

## 3. Struttura proposta dei file

```text
Project-yago/
├── missione_yago.html          # Baseline originale (NON modificare né eliminare)
├── index.html                  # Nuovo entry point modulare
├── styles/
│   └── app.css                 # Stili separati (preserva palette, layout e safe-area)
├── src/
│   ├── main.js                 # Bootstrap, routing vista, listener visibilitychange/mezzanotte
│   ├── core/
│   │   ├── config.js           # 1. Configurazione, piani settimanali, default e limiti validazione
│   │   ├── missions.js         # 2. Motore missioni (giorni, completamento, prerequisiti)
│   │   ├── rewards.js          # 3. Sistema ricompense (stelle, bonus domenica, sblocco Switch)
│   │   ├── minutes.js          # 4. Gestione saldo minuti (guadagnati, consumati, residui)
│   │   ├── timer.js            # 5. Motore timer persistente (stati, timestamp, avvisi)
│   │   ├── jolly.js            # Gestione gettoni Jolly (prenotazione, conferma, annullamento)
│   │   ├── history.js          # 7. Aggregazioni giornaliere e riepiloghi settimanali
│   │   ├── validation.js       # Validazione input Area Adulti e integrità strutture dati
│   │   └── auth.js             # Gestione PIN (hash con salt, verifica, cambio sicuro)
│   ├── data/
│   │   ├── storage.js          # 6. Wrapper localStorage con gestione errori e fallback sicuro
│   │   ├── migration.js        # Migrazione da schema v1 (ys / ywYYYY-M-D) a v2
│   │   └── backup.js           # 10. Export/Import JSON e validazione file di backup
│   ├── platform/
│   │   └── platform.js         # Wake Lock, Web Audio, vibrazione e hook opzionale Android Bridge
│   └── ui/
│       ├── mainView.js         # 8. Vista bambino (tab giorni, attività, Jolly, stelle)
│       ├── timerView.js        # Modale timer (countdown, pausa/ripresa, stop confermato)
│       ├── adultView.js        # 9. Area Adulti (PIN, parametri, reset, backup)
│       └── historyView.js      # Vista Storico (accessibile da Area Adulti)
├── tests/                      # Test automatici (Node test runner nativo, zero dipendenze)
└── docs/
    ├── AUDIT_INIZIALE.md
    ├── ARCHITETTURA.md
    └── PIANO_TEST.md
```

> **Nota sull'esecuzione da `file://`:** i browser moderni bloccano `<script type="module">` via `file://` per policy CORS. Per mantenere l'uso offline semplice:
> - in sviluppo/browser: apertura tramite server locale, PWA locale o hosting statico (es. GitHub Pages);
> - su Android: `WebViewAssetLoader` (`https://appassets.androidplatform.net/`), che supporta nativamente ES Modules, Wake Lock e `localStorage` stabile completamente offline;
> - se la famiglia desidera continuare ad aprire un singolo file locale via `file://`, si potrà opzionalmente prevedere un semplice script di concatenazione in build senza dipendenze esterne. (Decisione da confermare nella Sezione 8.)

---

## 4. Dettaglio dei 10 moduli logici

### 4.1 Configurazione e dati (`core/config.js`)
- Centralizza:
  - definizione delle attività (`MAT`, `POM`, `TOR`, `BLO`, `PRE`, `RIC`, `AVV`, `SE1`, `SE2`, `POMC`, `POMS`, `ORG`, `RICD`) con testi dinamici (niente `"1 ora"` hardcoded: la descrizione riflette `settings.sw` e `settings.all`);
  - piani settimanali (feriali, sabato, domenica) con esplicita indicazione di quali attività costituiscono il prerequisito per lo sblocco Switch (`unlockRequiredIds`);
  - stelle serali (`PTS = [2, 1, 1, 1]`, testi e totale massimo derivato dinamicamente `maxStars`, `maxExtraMinutes`);
  - valori di default delle impostazioni e limiti di validazione (`MIN`/`MAX` interi per ogni parametro).

### 4.2 Motore delle missioni (`core/missions.js`)
- Calcola l'indice giorno corrente (`0..6`) e la chiave settimana ISO normalizzata (`YYYY-MM-DD` del lunedì, zero-padded, es. `2026-04-06`) usando un `clock` iniettabile.
- Gestisce il completamento delle attività (`toggleActivity`, `markActivityCompleted`) assicurando sempre l'allineamento con la settimana corretta (previene scritture su settimana stantia dopo mezzanotte).
- Espone `isMissionComplete(dayPlan, dayState)` basandosi sui prerequisiti configurati in `config.js` (risolvendo in modo trasparente BUG-01 in base alla regola scelta dalla famiglia).

### 4.3 Sistema delle ricompense (`core/rewards.js`)
- Calcola le stelle settimanali (lun–ven) e i minuti extra guadagnati (`computeWeeklyStars(weekState)`).
- Determina la quota giornaliera Switch spettante (`computeDailySwitchAllowance(dayIndex, dayState, weekState, settings)`):
  - feriali / sabato: `settings.sw` se missione completa, `settings.red` altrimenti;
  - domenica: `settings.all` se tutte le stelle sono completate (`stars === 20`), altrimenti i minuti guadagnati dalle stelle (e condizionata o meno alla missione domenica in base alla Decisione D2).
- Espone sempre etichette coerenti con i valori configurati nell'Area Adulti.

### 4.4 Gestione dei minuti (`core/minutes.js`)
Risolve BUG-03 e BUG-04 introducendo un **saldo minuti giornaliero esplicito** in ogni giorno (`switchUsage`):
- `earnedMinutes`: quota spettante nel giorno (calcolata dal sistema ricompense).
- `usedSeconds`: secondi di Switch effettivamente fruiti (aggiornati al termine o all'interruzione della sessione).
- `remainingSeconds = Math.max(0, earnedMinutes * 60 - usedSeconds)`.
- **Comportamento coerente:**
  - Non è possibile avviare la Switch se `remainingSeconds <= 0` (impedisce riavvii infiniti).
  - Se il bambino gioca 20 minuti e interrompe, restano 40 minuti disponibili (non 60).
  - Se il bambino gioca 30 minuti con missione incompleta (`red = 30`) e successivamente completa la missione (`sw = 60`), il saldo residuo diventa `60 - 30 = 30` minuti aggiuntivi (totale giornaliero comunque limitato a `60`, mai `90`).
  - L'adulto può eventualmente rettificare/resettare il saldo del giorno dall'Area Adulti in caso di errore.

### 4.5 Timer e Wake Lock (`core/timer.js`, `platform/platform.js`)
Risolve BUG-05, BUG-06 e BUG-10:
- **Stato persistito (`activeTimer` in `localStorage`):**
  ```json
  {
    "id": "t_1712400000000",
    "type": "switch | activity | jolly",
    "weekKey": "2026-04-06",
    "dayIndex": 2,
    "activityId": "ric",
    "label": "Switch",
    "totalSeconds": 3600,
    "warnAtSeconds": 300,
    "warned": false,
    "status": "running | paused | finished",
    "startedAt": 1712400000000,
    "endAt": 1712403600000,
    "pausedRemainingMs": null,
    "elapsedCountedSeconds": 0
  }
  ```
- **Ripresa dopo chiusura/standby:** all'avvio dell'app e sull'evento `visibilitychange` / `pageshow`:
  - se esiste `activeTimer` in stato `running`:
    - ricalcola `remainingMs = endAt - Date.now()`;
    - se `remainingMs > 0`, riapre la modale timer con il residuo esatto e riacquisisce il Wake Lock;
    - se `remainingMs <= 0`, porta il timer in stato `finished`, contabilizza il tempo effettivo nel saldo minuti (per `type === 'switch'`), mostra il messaggio finale e i pulsanti di completamento.
- **Pausa / Ripresa e Stop confermato:**
  - Pausa salva `pausedRemainingMs` e mette `status = 'paused'` (rilasciando il Wake Lock).
  - Ripresa ricalcola `endAt = Date.now() + pausedRemainingMs` e riattiva il Wake Lock.
  - Stop richiede conferma (es. doppia pressione o modale breve) e, per la Switch, registra i secondi realmente trascorsi nel saldo minuti prima di chiudere.
- **Wake Lock completo (`platform.js`):**
  - Salva il riferimento `wakeLockSentinel`.
  - Lo rilascia sempre in `pause()`, `stop()` e a fine timer.
  - Su `document.visibilitychange === 'visible'`, lo riacquisisce automaticamente se il timer è ancora `running`.
  - Se presente `window.YagoNative?.setKeepScreenOn(bool)` (futura WebView Android), delega al bridge nativo.
- **Gestione coerente Jolly (`core/jolly.js`):**
  - Il gettone Jolly viene scalato solo se la pausa viene effettivamente avviata/confermata (o dopo una soglia di grazia configurabile, es. 10 secondi, oppure con pulsante "Annulla" durante i primi secondi + ripristino dall'Area Adulti; vedere Decisione D3).

### 4.6 Persistenza e migrazione (`data/storage.js`, `data/migration.js`)
- **Schema dati v2** (chiave radice unificata o struttura chiara con versione):
  - Chiave `yago_meta`: `{ schemaVersion: 2, migratedAt, lastUpdatedAt }`.
  - Chiave `yago_settings`: impostazioni validate + `pinHash` / `pinSalt`.
  - Chiave `yago_active_timer`: stato timer attivo (o `null`).
  - Chiavi settimanali `yago_week_YYYY-MM-DD`: dati completi della settimana (attività, stelle, Jolly, minuti Switch guadagnati/usati, eventuale nota/log eventi essenziali).
- **Migrazione sicura da v1 (`ys` e `ywYYYY-M-D`):**
  1. Al primo avvio, se `yago_meta` non esiste ma esistono chiavi `ys` o `yw*`:
  2. Legge `ys` (applicando sanitizzazione per eventuali `null`/`NaN` e mantenendo il PIN convertendolo in hash solo se valido `^\d{4}$`).
  3. Scansiona tutte le chiavi `ywYYYY-M-D`, normalizza la data in `YYYY-MM-DD`, converte ciascun giorno in formato v2 (inizializzando `switchUsedSeconds` a `0` — o a quota piena se `dn.ric === true`, da confermare — e preservando `dn`, `j`, `s`).
  4. Salva i dati v2 e imposta `yago_meta.schemaVersion = 2`.
  5. **Non cancella** le vecchie chiavi `ys`/`yw*` in modo distruttivo (rimangono come rete di sicurezza finché non esplicitamente rimosse o sovrascritte da un ripristino).
- **Gestione errori `localStorage`:**
  - Ogni `read`/`write` restituisce `{ ok, data, errorCode }` (`STORAGE_UNAVAILABLE`, `QUOTA_EXCEEDED`, `CORRUPTED_JSON`).
  - In caso di errore di scrittura o JSON corrotto, l'app mostra un avviso non invasivo all'utente (e mantiene lo stato in memoria evitando di sovrascrivere un dato corrotto senza consenso).

### 4.7 Storico (Fase 4 – `core/history.js`, `ui/historyView.js`)
Progettato come strumento di **riflessione serena per gli adulti**, NON come cruscotto punitivo o di pressione per il bambino:
- **Accesso:** collocato nell'Area Adulti (o in una sezione discreta protetta/separata), così la schermata del bambino resta pulita e focalizzata solo sul presente.
- **Dati consultabili per settimana e per giorno:**
  - Progressi giornalieri (missioni completate rispetto al piano del giorno).
  - Stelle accumulate (giorno per giorno e totale settimanale `X / 20`).
  - Minuti Switch: guadagnati, utilizzati e residui.
  - Gettoni Jolly: disponibili e utilizzati.
  - Missioni completate nei giorni precedenti (con etichetta leggibile, evitando ambiguità di ID riusati).
  - **Riepilogo settimanale:** giorni con missione completata, stelle totali, minuti Switch totali fruiti, Jolly totali usati, confronto sintetico tra settimane navigabili (`< Settimana prec.` / `Settimana succ. >`).
- **Tono UI:** linguaggio descrittivo e neutro/positivo (es. *"4 giorni su 5 completati"*, *"17 stelle raccolte"*), senza punteggi rossi allarmistici, classifiche o "streak" ansiogene.

### 4.8 Interfaccia (`ui/mainView.js`, `ui/timerView.js`)
- Preserva integralmente l'estetica amichevole, i colori per giorno, le pillole e i pulsanti grandi della baseline.
- Sostituisce gli `onclick` inline con event delegation pulita (`data-action`, `data-id`) compatibile con CSP rigorosa.
- Aggiorna automaticamente la vista al cambio giorno/settimana (controllo su `visibilitychange` + timer leggero di controllo cambio data).
- Mostra chiaramente nella card Switch i **minuti residui** (es. `▶ Switch 40 min rimasti` / `Switch completata per oggi`).

### 4.9 Area Adulti (`ui/adultView.js`, `core/auth.js`, `core/validation.js`)
- **PIN:**
  - Creazione e modifica richiedono **doppia immissione** (PIN + Conferma PIN).
  - *Cambia PIN* NON cancella il vecchio PIN finché il nuovo non è validato e confermato (risolve BUG-08).
  - Supporto invio da tastiera (`Enter`) e `autocomplete="off"`.
  - Salvataggio come hash con salt (SHA-256 via `crypto.subtle` + fallback).
- **Validazione input (risolve BUG-09):**
  - Tutti i parametri devono essere interi dentro range sensati:
    - `sw`: `5..180` min
    - `red`: `0..180` min e `red <= sw`
    - `all`: `0..180` min
    - `jp`: `1..30` min (mai `0`!)
    - `jn`: `0..10` gettoni
  - Messaggi di errore chiari in italiano vicino al campo; il salvataggio non accetta mai `NaN`, negativi o valori fuori range.
- **Conferme operazioni distruttive:**
  - *Azzera la settimana*: conferma esplicita che spiega cosa verrà azzerato (solo settimana corrente, storico intatto).
  - *Ripristina backup*: anteprima sintetica del file (data export, numero settimane) + conferma esplicita prima di sovrascrivere.
  - Eventuale rettifica singola (es. restituire 1 Jolly o azzerare i minuti usati di oggi) senza dover azzerare l'intera settimana.

### 4.10 Backup e ripristino (Fase 5 – `data/backup.js`)
- **Esportazione JSON:** genera un file `missione-yago-backup-YYYY-MM-DD.json` con struttura:
  ```json
  {
    "app": "missione-yago",
    "schemaVersion": 2,
    "exportedAt": "2026-04-06T18:30:00.000Z",
    "settings": { "sw": 60, "red": 30, "all": 60, "jp": 5, "jn": 2 },
    "weeks": { "2026-04-06": { "..." } }
  }
  ```
  *(Nota: per sicurezza/igiene, il backup non esporta il PIN in chiaro; opzionalmente esclude il PIN così l'import su un nuovo dispositivo non blocca l'adulto.)*
- **Importazione e validazione:**
  - Legge il file JSON, verifica `app === "missione-yago"`, `schemaVersion` supportata (incluse eventuali versioni future gestite con messaggio chiaro), struttura di `settings` e di ciascuna settimana/giorno.
  - Se il file è malformato o corrotto, rifiuta l'importazione senza toccare i dati esistenti e mostra un messaggio comprensibile.
  - Supporta opzionalmente la scelta tra **Sostituisci tutto** o **Unisci settimane** (o solo sostituzione semplice con conferma, da decidere in Sezione 8).
- **Compatibilità Android WebView:** usa `Blob` + download link su browser standard e delega a `window.YagoNative?.exportBackup(json, filename)` quando integrato in Android.

---

## 5. Preparazione alla futura versione Android (WebView)

Per evitare riscritture future, `platform/platform.js` definirà un contratto opzionale `window.YagoNative`:
- `setKeepScreenOn(enabled: boolean)` → in Android mappa su `FLAG_KEEP_SCREEN_ON`.
- `scheduleTimerAlarm(id: string, endAtMs: number, title: string, body: string)` / `cancelTimerAlarm(id: string)` → in Android mappa su `AlarmManager` / notifica locale affidabile anche a schermo spento.
- `exportBackup(jsonString: string, filename: string)` → in Android mappa su `ACTION_CREATE_DOCUMENT` (Storage Access Framework).
- **Requisiti WebView consigliati per il futuro wrapper Android:**
  - `domStorageEnabled = true`
  - `WebViewAssetLoader` (origin `https://appassets.androidplatform.net/`)
  - permesso `android.permission.VIBRATE`

Se `window.YagoNative` non esiste (uso nel browser), ogni metodo ricade automaticamente sulle Web API standard.

---

## 6. Piano di lavoro suddiviso in commit (da eseguire solo dopo approvazione)

Ogni commit sarà piccolo, verificabile e accompagnato dai relativi test automatici.

### Fase 3 – Consolidamento Core e Affidabilità
1. `chore: setup modular structure and test runner preserving baseline`
   - Crea scheletro `index.html`, `styles/app.css`, `src/` e configurazione test (Node built-in `node:test`), senza toccare `missione_yago.html`.
2. `feat(storage): add versioned storage wrapper and legacy v1 migration`
   - Implementa `storage.js`, `migration.js`, gestione errori `localStorage` e migrazione automatica da `ys` / `ywYYYY-M-D`.
3. `fix(rewards): align Switch unlock rules and dynamic reward labels`
   - Implementa `config.js`, `missions.js`, `rewards.js` risolvendo BUG-01 e BUG-02 secondo le regole approvate.
4. `feat(minutes): add daily Switch minutes ledger and prevent infinite restarts`
   - Implementa `minutes.js` con saldo guadagnati/usati/residui risolvendo BUG-03 e BUG-04.
5. `feat(timer): persist active timer with end timestamp and resume on reopen`
   - Implementa `timer.js` persistente con pausa/ripresa, conferma Stop, contabilizzazione minuti e recupero dopo chiusura/standby (BUG-05, BUG-10).
6. `fix(wakelock): store, release and re-acquire Wake Lock via platform adapter`
   - Implementa `platform.js` con gestione completa Wake Lock + `visibilitychange` e hook Android opzionale (BUG-06).
7. `fix(jolly): handle Jolly consumption safely with undo/adult restore`
   - Implementa `jolly.js` risolvendo il consumo prematuro e irreversibile (BUG-07).
8. `fix(adult): add strict input validation, safe PIN change and confirmations`
   - Implementa `validation.js`, `auth.js` e `adultView.js` risolvendo BUG-08 e BUG-09.
9. `feat(ui): wire modular child view and automatic day/week rollover`
   - Collega `mainView.js`, `timerView.js` e `main.js` mantenendo l'esperienza semplice e fedele alla baseline.

### Fase 4 – Storico consultabile
10. `feat(history): add weekly and daily history aggregation and adult view`
    - Implementa `history.js` e `historyView.js` nell'Area Adulti (progressi, stelle, minuti, Jolly, riepiloghi settimanali).

### Fase 5 – Backup e ripristino
11. `feat(backup): add validated JSON export and restore flow`
    - Implementa `backup.js` e i controlli di export/import con validazione e conferma nell'Area Adulti.

### Fase 6 – Test e rifinitura
12. `test: complete automated regression suite and Android checklist verification`
    - Completa tutti gli scenari in [`PIANO_TEST.md`](PIANO_TEST.md) e verifica accessibilità base.

---

## 7. Decisioni che richiedono la tua approvazione prima della Fase 3

Prima di iniziare qualsiasi modifica funzionale, ti chiedo conferma sui seguenti punti:

| # | Tema | Situazione attuale | Opzioni | Raccomandazione |
|---|---|---|---|---|
| **D1** | **Regola sblocco Switch (Lun–Ven)** | Il testo dice *"giochi e zaino"* (`blo`, `pre`), ma il codice richiede tutte le 5 attività prima di `ric` (`mat`, `pom`, `tor`, `blo`, `pre`). | **A)** Richiedere solo `blo` + `pre` (allineare codice al testo).<br>**B)** Richiedere tutte le 5 attività (aggiornare il testo per chiarirlo). | **Opzione A** (o B se in famiglia usate davvero tutte e 5 le spunte prima della Switch). |
| **D2** | **Regola sblocco Switch (Sabato e Domenica)** | Sabato richiede `mat`, `pom`, `tor`, `blo`; Domenica NON controlla `mis` e sblocca sempre i minuti delle stelle. | **A)** Domenica richiede almeno `org` + `blo` (o tutte le 4 attività prima di `ricd`) prima di usare i minuti.<br>**B)** Domenica permette sempre di usare i minuti già guadagnati con le stelle in settimana. | **Opzione B** (le stelle sono già state guadagnate durante la settimana; chiarirlo nel testo). |
| **D3** | **Consumo e annullamento Jolly** | Il Jolly viene scalato subito al tap e non è annullabile. | **A)** Scalare il Jolly dopo una finestra di grazia (es. 10 s) o al completamento, con pulsante *"Annulla"* nei primi secondi + ripristino da Area Adulti.<br>**B)** Richiedere una breve conferma prima di avviare il Jolly + ripristino da Area Adulti. | **Opzione A** (più fluida per il bambino, evita errori da tap accidentale). |
| **D4** | **Ordine `POM` e `TOR` nei feriali** | In `WD`, `POM` (*Merenda e relax*) viene mostrato prima di `TOR` (*Appena torno – controllo zaino e merenda*). | **A)** Mantenere l'ordine attuale.<br>**B)** Invertire mettendo `APPENA TORNO` prima di `POMERIGGIO`. | Da confermare in base alla vostra routine reale. |
| **D5** | **Modalità di apertura dell'app** | Oggi è un singolo file HTML apribile anche via `file://`. | **A)** Struttura modulare ES Modules (`index.html` + `src/`, per server/PWA/Android `WebViewAssetLoader`).<br>**B)** Come A + piccolo script locale per generare anche una versione single-file offline se serve aprirla via `file://`. | **Opzione A** (con opzione B facile da aggiungere in seguito se vi serve `file://`). |
| **D6** | **Accesso allo Storico** | Non esiste ancora. | **A)** Visibile solo dentro l'Area Adulti (protetta da PIN).<br>**B)** Accessibile anche fuori dal PIN in sola lettura. | **Opzione A** (mantiene l'interfaccia bambino essenziale ed evita che lo storico diventi fonte di pressione). |
| **D7** | **Comportamento Import Backup** | Non esiste ancora. | **A)** Sostituzione completa con anteprima e conferma.<br>**B)** Scelta tra *Sostituisci tutto* e *Unisci settimane*. | **Opzione A** per massima semplicità (estendibile a B se desiderato). |

---

## 8. Stato avanzamento – Fase 3 completata

Le decisioni **D1–D7** sono state approvate e la **Fase 3** è stata implementata sul branch `consolidamento/audit-e-architettura` preservando integralmente [`missione_yago.html`](../missione_yago.html):

- **D1 / D2 / D4:** implementati in `src/core/config.js`, `src/core/missions.js`, `src/core/rewards.js`, `src/core/minutes.js`.
- **D3:** finestra di grazia di 10 s con pulsante *Annulla Jolly*, consumo singolo dopo la finestra, protezione doppio tap e ripristino da Area Adulti implementati in `src/core/jolly.js`, `src/core/timer.js`, `src/ui/timerView.js`, `src/ui/adultView.js`.
- **D5:** struttura modulare ES Modules (`index.html`, `styles/app.css`, `src/*`) + generatore automatico a zero dipendenze `scripts/build-single-file.mjs` → `dist/missione_yago_standalone.html`.
- **Migrazione v1 → v2:** implementata in `src/data/storage.js` e `src/data/migration.js` in modalità non distruttiva e idempotente (inclusa `VER-02` per giornate v1 con `dn.ric === true`).
- **Fase 4 (Storico – completata su `feature/storico-fase-4`):** implementati `src/core/history.js` (chiave `yago_history`, eventi tipizzati con deduplicazione, raggruppamento cronologico per giorno, riepiloghi settimanali) e `src/ui/historyView.js` accessibile esclusivamente dall'Area Adulti protetta da PIN. Dettagli in [`FASE_4_STORICO.md`](FASE_4_STORICO.md).
- **Fasi 5 (Backup JSON) e 6 (Rifinitura/Android):** non ancora avviate, in attesa di verifica e nuova autorizzazione.

