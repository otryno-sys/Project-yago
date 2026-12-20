# Verifica Tecnica Indipendente – Fase 3

**Repository:** `otryno-sys/Project-yago`  
**Branch verificato:** `consolidamento/audit-e-architettura` (commit `8588896`)  
**Baseline originale:** [`missione_yago.html`](../missione_yago.html) — verificata intatta byte-per-byte.  
**Regole rispettate:** nessuna nuova funzionalità aggiunta, nessuna modifica al codice applicativo durante la verifica, nessun push, `main` intatto.

---

## 1. Sintesi e valutazione complessiva

**Esito: APPROVABILE CON CORREZIONI MIRATE (2 difetti di severità media da correggere prima della Fase 4, più 3 rilievi minori).**

La base implementata nella Fase 3 è solida, pulita, priva di dipendenze esterne e risolve correttamente tutti i bug critici principali dell'audit iniziale. Tuttavia, la verifica indipendente (test avversariali oltre la suite esistente + test interattivo in browser reale) ha individuato **due difetti reali** non coperti dai 27 test esistenti:
1. **Spostamento indietro dell'orologio di sistema durante un timer attivo** (può estendere arbitrariamente il tempo Switch e la finestra di grazia Jolly).
2. **Migrazione v1 → v2 di un giorno con `dn.ric === true`** (nella giornata della migrazione consente di avviare una seconda sessione Switch perché `switchUsedSeconds` viene inizializzato a `0`).

---

## 2. Test eseguiti e risultati dettagliati

### 2.1 Saldo minuti
Verifica condotta tramite script avversariale dedicato sui moduli [`src/core/minutes.js`](../src/core/minutes.js), [`src/core/rewards.js`](../src/core/rewards.js), [`src/core/timer.js`](../src/core/timer.js) e verifica interattiva in browser.

| Scenario verificato | Esito | Evidenza osservata |
|---|---|---|
| Guadagno 60 min (solo `blo` + `pre`), consumo 15 min, residuo 45 min | **PASS** | `usedSeconds = 900`, `remainingSeconds = 2700` (45 min). |
| Interruzione anticipata (Stop confermato) | **PASS** | Scala esattamente i secondi trascorsi (testato sia in script a 900 s sia in browser reale a 18 s -> `Rimasti: 59:42`). |
| Doppio avvio durante sessione attiva | **PASS** | Il secondo `start()` viene rifiutato con `TIMER_ALREADY_ACTIVE`. |
| Tentativo di avviare seconda sessione a saldo esaurito | **PASS** | `remainingSeconds = 0`, `canStart = false`, pulsante disabilitato. |
| Cambio da ricompensa ridotta (`30 min`) a completa (`60 min`) dopo consumo | **PASS** | Dopo 30 min usati, completando `blo` + `pre` restano solo `30 min` (mai 60; totale giornaliero <= 60). |
| Cambio di giornata durante una sessione (Lun 23:50 → Mar 00:10) | **PASS** | I 20 minuti vengono attribuiti a `days[0]` (Lunedì, `1200 s`) e `days[1]` (Martedì) resta `0 s`. |
| Stop rapidissimo (< 500 ms dall'avvio) | **RILIEVO MINORE** | `Math.round` registra `0 s` per sessioni sotto i 500 ms. |
| Giorno migrato da v1 con `dn.ric === true` | **DIFETTO (MEDIO)** | `switchUsedSeconds = 0` → `canStart = true` (vedi Sezione 3, `VER-02`). |

### 2.2 Timer e gestione orologio
Verifica tramite test avversariali con clock controllato e test in browser reale Chromium su `http://localhost:8765/index.html`.

| Scenario verificato | Esito | Evidenza osservata |
|---|---|---|
| Chiusura / riapertura / ricarica durante timer attivo | **PASS** | Stato ripristinato da `yago_active_timer` con countdown esatto (`59:48` dopo riapertura in browser; `1200 s` dopo 10 min in test). |
| Pausa e ripresa | **PASS** | In browser mostra `Timer in pausa` / `Riprendi`; il tempo in pausa non consuma minuti Switch; Wake Lock rilasciato in pausa e riacquisito alla ripresa. |
| Arresto (Stop) con conferma | **PASS** | Richiede `Conferma Stop` / `Continua`; contabilizza solo i secondi attivi. |
| Scadenza naturale | **PASS** | Stato `finished`, saldo aggiornato a `totalSeconds`, Wake Lock rilasciato, pulsante `Fatto ✔` marca l'attività. |
| Doppio tap (Switch e Jolly) | **PASS** | Secondo avvio bloccato (`TIMER_ALREADY_ACTIVE`), nessun doppio consumo. |
| Finestra di grazia Jolly (10 s) + Annulla + riapertura durante finestra | **PASS** | In browser: banner 10 s + `Annulla Jolly` -> `Jolly rimasti: 2 su 2`. Riapertura al secondo 5 preserva finestra; dopo 10 s consuma 1 sola volta. |
| Sospensione / ripresa (`visibilitychange`) | **PASS (logica)** | Ricalcola residuo da `endAt - now` e richiede nuovamente Wake Lock. *Non verificato su Android fisico (vedi Sezione 4).* |
| Orologio spostato AVANTI (+2 ore) | **PASS** | Timer termina subito ma il consumo Switch resta clampato a `totalSeconds` (1800 s, non 7200 s). |
| **Orologio spostato INDIETRO (-30 min)** | **DIFETTO (MEDIO)** | Su timer da 30 min (`1800 s`), `remainingSeconds` sale a `3600 s` (`60:00`) e `pausedRemainingMs` può fissare quel valore (vedi Sezione 3, `VER-01`). |

**Cosa è effettivamente garantito vs cosa dipende dal sistema operativo:**
- **Garantito dal codice:** ricostruzione esatta del tempo residuo alla riapertura/risveglio (salvo salto indietro dell'orologio, da correggere con `VER-01`), protezione doppio conteggio minuti, rilascio e riacquisizione Wake Lock via API standard.
- **Dipende dal sistema operativo / browser:** mantenimento esecuzione JS in background, emissione di beep audio/vibrazione a schermo spento, concessione effettiva del Wake Lock (richiede Secure Context `https://` o `localhost`; non funziona su `file://`).

### 2.3 Migrazione dati originali (v1 → v2)
Verifica con dataset realistico completo contenente `ys` (impostazioni personalizzate + PIN `'2468'`), due settimane (`yw2026-3-30` e `yw2026-4-6`) con 7 giorni popolati (spunte, stelle, Jolly) e una chiave corrotta (`yw2026-3-23 = '{corrotto'`), confrontando ogni campo prima e dopo.

| Aspetto verificato | Esito | Evidenza osservata |
|---|---|---|
| Configurazione (`sw:55, red:25, jp:7, jn:3, all:70`) | **PASS** | Tutti i 5 valori corrispondono esattamente in `yago_settings`. |
| PIN legacy (`'2468'`) | **PASS** | Convertito in `pinHash` + `pinSalt`, verificato con `verifyPin('2468') === true`, nessuna stringa `'2468'` in chiaro in `yago_settings`. |
| Stelle, Jolly, attività completate (`dn`, `j`, `s`) su 7 giorni | **PASS** | Corrispondenza 1:1 campo per campo su entrambe le settimane migrate (`2026-03-30` e `2026-04-06`). |
| Conservazione chiavi originali (`ys`, `yw*`) | **PASS** | Tutte le chiavi originali restano identiche in storage. |
| Gestione dati corrotti (`yw2026-3-23`) | **PASS** | Chiave corrotta conservata intatta, registrata in `skippedLegacyKeys` e segnalata in `migrationWarnings`. |
| Migrazione ripetuta (idempotenza) | **PASS** | Seconda esecuzione restituisce `alreadyUpToDate: true` e non sovrascrive i dati v2 modificati. |
| **Giorno v1 già segnato `dn.ric: true`** | **DIFETTO (MEDIO)** | `switchUsedSeconds` viene lasciato a `0`, consentendo di riavviare la Switch nello stesso giorno della migrazione (`VER-02`). |

### 2.4 PIN e validazione
Verifica su [`src/core/auth.js`](../src/core/auth.js), [`src/core/validation.js`](../src/core/validation.js) e in browser reale.

| Scenario verificato | Esito | Evidenza osservata |
|---|---|---|
| Creazione PIN con conferma errata (`1234` / `1235`) | **PASS** | Mostra `"I due PIN non coincidono."` e non salva. |
| Creazione PIN valida + accesso successivo | **PASS** | Salva hash + salt, riapertura richiede `Solo adulti` e accetta `1234`. |
| Cambio PIN annullato (regressione BUG-08) | **PASS** | Cliccando `Annulla`, il vecchio PIN `1234` resta attivo e invariato. |
| Input errati (`red=90 > sw=60`, `jp=0`, decimali, `NaN`, `"6e1"`, negativi) | **PASS** | Errori inline chiari; nessun dato salvato. |
| Correttezza SHA-256 puro JS | **PASS** | Testato contro vettore standard FIPS 180-4 (`sha256("abc") === ba7816bf...20015ad`). |
| Gestione errori crittografici / compatibilità browser | **PASS** | Usa SHA-256 sincrono puro JS (non dipende da `crypto.subtle`, quindi non fallisce su `file://` o HTTP non sicuro); `generateSalt()` usa `crypto.getRandomValues` con fallback `Date.now()+Math.random()`. |

**Limiti reali della protezione PIN (documentati):**
- Il PIN resta una barriera pratica contro tocchi accidentali o tentativi del bambino, **non** una protezione crittografica contro chi può ispezionare `localStorage` via DevTools (può cancellare `yago_settings` o fare brute-force offline su 10.000 combinazioni di 4 cifre).

### 2.5 Interfaccia modulare (`index.html`)
Verifica interattiva in browser reale su `http://localhost:8765/index.html`:
- **Missioni, Ricompense, Timer, Jolly, Area Adulti, Configurazione, Messaggi di errore:** tutti raggiungibili e funzionanti senza alcun errore JavaScript in console.
- **Rilievi minori osservati:**
  - `404 Not Found` per `/favicon.ico` in console (`VER-04`).
  - Riaprendo l'app durante un timer avviato su un tab diverso dal giorno corrente, il timer si ripristina correttamente ma il tab dietro la modale torna al giorno odierno (`VER-03`).

### 2.6 Versione single-file (`dist/missione_yago_standalone.html`)
Rigenerata con `npm run build:single` (15 moduli, 92.254 byte) e verificata:
- **Assenza dipendenze esterne:** confermata (zero `<link rel="stylesheet">`, zero `<script type="module">`, zero CDN/URL esterni).
- **Sintassi e funzionamento in browser:** caricata su `http://localhost:8765/dist/missione_yago_standalone.html` con **zero errori console**; persistenza `localStorage` verificata (spunte e saldo Switch `59:42` preservati), navigazione tab, spunte e Area Adulti con PIN funzionanti.
- **Compatibilità apertura diretta `file://` e browser Android:** **NON dichiarata verificata** (vedi Sezione 4).

---

## 3. Problemi trovati (riepilogo)

| ID | Severità | File | Descrizione |
|---|---|---|---|
| **VER-01** | **Media** | [`src/core/timer.js`](../src/core/timer.js) | Spostando indietro l'orologio del dispositivo durante un timer attivo, `remainingMs = endAt - now` supera `totalSeconds * 1000` (allungando la Switch e la finestra di grazia Jolly). |
| **VER-02** | **Media** | [`src/data/migration.js`](../src/data/migration.js) | Migrando un giorno v1 con `dn.ric === true`, `switchUsedSeconds` viene inizializzato a `0`, consentendo di rigiocare la Switch nel giorno stesso della migrazione. |
| **VER-03** | **Bassa** | [`src/main.js`](../src/main.js) | Alla riapertura durante un timer attivo avviato su un tab diverso dal giorno corrente, il tab sullo sfondo torna al giorno odierno invece di allinearsi a `snapshot.dayIndex`. |
| **VER-04** | **Bassa** | [`index.html`](../index.html) / [`src/core/timer.js`](../src/core/timer.js) | Richiesta 404 su `/favicon.ico` (manca icona inline); arresto Switch sotto 500 ms arrotondato a `0 s` anziché `1 s`. |
| **VER-05** | **Bassa** | [`scripts/build-single-file.mjs`](../scripts/build-single-file.mjs) | Il bundler custom supporta solo `import { ... }` ed `export function/const` (non `export default` o `import * as`). Adeguato oggi, da tenere presente in Fase 4–5. |

---

## 4. Problemi non verificabili in questo ambiente

Per correttezza tecnica, **non dichiaro verificate** le seguenti condizioni perché richiedono un dispositivo Android fisico:
1. **Browser Android reale e Android WebView:** resa touch reale, comportamento `localStorage` aprendo `dist/missione_yago_standalone.html` via `file://` da file manager Android (alcuni browser/viewer Android isolano o disabilitano `localStorage` su `content://` / `file://`).
2. **Standby/Doze reale su Android:** sospensione effettiva dei timer JS, rilascio hardware del Wake Lock e mancata emissione dell'allarme Web Audio a schermo spento.
3. **Audio e vibrazione hardware reale:** `AudioContext` e `navigator.vibrate` su smartphone Android (incluso comportamento in modalità silenzioso).
4. **Apertura diretta `file://` nel browser sandbox:** il browser integrato di verifica non consente la navigazione su `file://`, quindi lo standalone è stato verificato via HTTP locale (`http://localhost:8765/dist/missione_yago_standalone.html`) + validazione statica/sintattica.

---

## 5. Rischi residui

1. **Allarmi a schermo spento:** nessuna web app pura può garantire il suono esatto a schermo spento su Android; resterà un limite noto fino all'eventuale wrapper Android con notifiche native.
2. **Avvio Switch su tab di altri giorni:** come nella baseline originale, il bambino può selezionare un tab diverso da oggi e avviare il timer di quel giorno. (Comportamento intenzionalmente preservato dalla baseline; valutare se lasciarlo invariato.)
3. **Pulizia cache browser:** finché non viene implementata la Fase 5 (Backup JSON), svuotare i dati del browser elimina i progressi.
4. **Qualità della suite test esistente:** i 27 test originali coprono bene i flussi nominali e i bug dell'audit, ma mancavano casi su salto indietro dell'orologio, migrazione con `dn.ric === true`, e cambio giornata durante una sessione.

---

## 6. Piano di correzioni consigliate (prima della Fase 4)

Propongo **2 piccoli commit mirati** prima di passare alla Fase 4 (da eseguire solo dopo tua approvazione):

1. **Commit A – `fix(timer): clamp clock rollback and align restored timer tab`**
   - In [`src/core/timer.js`](../src/core/timer.js): clampare `remainingMs <= totalSeconds * 1000` e `graceMs <= graceSeconds * 1000`; salvare `lastSeenAt` per rilevare salti indietro dell'orologio e aggiustare `endAt`/`graceEndAt` coerentemente senza mai regalare tempo; usare `Math.ceil` sui secondi effettivi allo stop Switch (se `> 0 ms`).
   - In [`src/main.js`](../src/main.js): al `restore()` di un timer attivo sulla settimana corrente, allineare `currentDayIndex` a `snapshot.dayIndex`.
   - Aggiungere test di regressione per `VER-01` (clock indietro) e cambio giornata durante sessione.

2. **Commit B – `fix(migration): preserve completed Switch status and add inline favicon`**
   - In [`src/data/migration.js`](../src/data/migration.js): quando un giorno v1 ha `dn.ric === true`, inizializzare `switchUsedSeconds` alla quota spettante di quel giorno (calcolata con le impostazioni migrate) così da impedire una doppia sessione Switch nel giorno della migrazione (`VER-02`).
   - In [`index.html`](../index.html): aggiungere una favicon SVG inline data-URI (elimina il 404 in console, zero dipendenze) e rigenerare `dist/missione_yago_standalone.html`.
   - Aggiungere test di regressione per `VER-02`.

---

## 7. Esito delle correzioni applicate post-verifica

Tutte le correzioni autorizzate (**VER-01 ÷ VER-05**) sono state applicate in commit separati sul branch `consolidamento/audit-e-architettura`:

| ID | Stato | Commit | Verifica effettuata |
|---|---|---|---|
| **VER-01** | **Risolto** | `915a026` | Aggiunti `lastSeenAt` (aggiornato e persistito periodicamente) e clamp assoluti (`remainingMs <= totalSeconds * 1000`, `graceMs <= graceSeconds * 1000`) in [`src/core/timer.js`](../src/core/timer.js). Verificati con test automatici: salto indietro orologio, salto avanti (+2h), riapertura dopo salto indietro, finestra Jolly durante salto indietro. |
| **VER-02** | **Risolto** | `c1f2f28` | In [`src/data/migration.js`](../src/data/migration.js), i giorni migrati da v1 con `dn.ric === true` inizializzano `switchUsedSeconds` alla quota spettante di quel giorno (feriale, sabato e domenica), impedendo doppi utilizzi senza alterare gli altri campi né toccare le chiavi legacy. |
| **VER-03** | **Risolto** | `915a026` | In [`src/main.js`](../src/main.js), al `restore()` di un timer attivo nella settimana corrente, `currentDayIndex` viene riallineato al giorno della sessione ripristinata prima del render. |
| **VER-04** | **Risolto** | `915a026`, `c1f2f28` | Aggiunta favicon SVG inline data-URI in [`index.html`](../index.html) (zero dipendenze, nessun 404). In [`src/core/timer.js`](../src/core/timer.js), gli stop Switch con `elapsedMs > 0` usano `Math.ceil(elapsedMs / 1000)` (es. 250 ms → `1 s`, mai `0 s`). Rigenerato [`dist/missione_yago_standalone.html`](../dist/missione_yago_standalone.html) (15 moduli, 97.474 byte). |
| **VER-05** | **Documentato** | `c1f2f28` | Documentate esplicitamente le limitazioni sintattiche in [`scripts/build-single-file.mjs`](../scripts/build-single-file.mjs) senza ampliare il generatore: ammessi `import { ... } from '...'`, `export function`, `export const`; esclusi `export default`, `export let/var`, `export { ... }`, `import * as`, `import()` dinamico. |

### Limiti intrinseci dell'orologio civile del dispositivo (documentati)
Qualsiasi soluzione basata su `Date.now()` (orologio civile) senza server remoto né clock monotono persistente a livello OS presenta un limite fisico noto: se l'applicazione è **completamente chiusa** e l'orologio viene spostato indietro durante la chiusura, il tempo reale trascorso mentre l'app era chiusa non può essere misurato dal solo orologio civile. La protezione `lastSeenAt` garantisce comunque che il tempo residuo **non aumenti mai** oltre l'ultimo valore osservato e che nessun salto possa generare minuti extra oltre la durata originale della sessione.

### Esito finale test automatici e integrità baseline
- **Test eseguiti (`npm test`):** **33/33 superati, 0 falliti** (+6 nuovi test di regressione rispetto ai 27 iniziali).
- **Build single-file (`npm run build:single`):** rigenerata e validata sintatticamente (`dist/missione_yago_standalone.html`).
- **Baseline [`missione_yago.html`](../missione_yago.html):** verificata identica byte-per-byte all'originale.
- **Stato:** pronto per eventuale autorizzazione alla Fase 4 (Storico).

