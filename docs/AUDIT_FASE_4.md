# Audit Tecnico Indipendente – Fase 4 (Storico)

**Repository:** `otryno-sys/Project-yago`  
**Branch esaminato:** `feature/storico-fase-4` (HEAD `66142e4427f84e07cd11eadf95f2d9aa36e4347f`)  
**Branch di partenza:** `consolidamento/audit-e-architettura` (`1bc24a9`)  
**Regole rispettate:** nessuna modifica al codice applicativo, nessun push, nessun merge, nessun tag/release, `main` invariato, [`missione_yago.html`](../missione_yago.html) identica byte-per-byte alla baseline originale.

---

## 1. Valutazione complessiva

**Esito: SOLIDA E APPROVABILE (nessun difetto critico o di sicurezza; 3 rilievi edge-case di gravità medio-bassa / bassa).**

L'implementazione della Fase 4 è pulita, ben isolata, priva di dipendenze esterne, rigorosamente confinata all'Area Adulti protetta da PIN e non altera alcuna regola di missioni, ricompense, timer o Jolly. I 40 test automatici passano tutti, la build standalone corrisponde esattamente ai 17 moduli correnti e la baseline è intatta.

---

## 2. Controlli superati

### 2.1 Verifica Git e Build
- **Branch corrente:** `feature/storico-fase-4`, HEAD `66142e4` con i 4 commit della Fase 4 (`c82a69d`, `a85a477`, `83f2794`, `66142e4`) sopra `1bc24a9`.
- **Working tree:** pulito (`0` file modificati non committati).
- **Confronto con `consolidamento/audit-e-architettura`:** 11 file coinvolti (`+1774 / -30` righe), esclusivamente pertinenti allo storico e alla rigenerazione standalone.
- **`main`:** inesistente/invariato, mai toccato.
- **Controlli sintattici (`node --check`):** superati su tutti i moduli esaminati (`config.js`, `history.js`, `historyView.js`, `adultView.js`, `main.js`).
- **Build standalone (`npm run build:single`):** rigenerata (`17 moduli`, `119.320 byte`) con **diff zero** rispetto al file `dist/missione_yago_standalone.html` committato.
- **Test automatici (`npm test`):** **40/40 superati, 0 falliti**.
- **Baseline [`missione_yago.html`](../missione_yago.html):** verificata identica byte-per-byte (`cmp -s`).

### 2.2 Verifica puntuale dei 10 criteri del motore storico
| # | Controllo | Esito | Evidenza |
|---|---|---|---|
| 1 | Ogni evento viene registrato una sola volta | **PASS** | `onMarkActivityDone` verifica `!wasAlreadyDone`; `SWITCH_USED` e `JOLLY_USED` usano `dedupeKey`; `toggleActivity`/`toggleStar` registrano una volta per tap. |
| 2 | La deduplicazione non blocca eventi legittimi successivi | **PASS** *(con nota `AUD4-03`)* | `dedupeKey` include `snap.id` (e `totalUsed` per Switch): sessioni successive in millisecondi diversi hanno ID distinti. Vedi rilievo edge-case `AUD4-03` per avvio nello stesso ms. |
| 3 | Identificativi sessioni Switch e Jolly univoci | **RILIEVO (`AUD4-03`)** | In `timer.js`, `id = 't_' + now` dipende solo da `Date.now()` senza suffisso casuale/contatore. Sufficiente nell'uso umano normale, ma teoricamente vulnerabile a collisione in caso di rollback orologio esatto. |
| 4 | Secondi Switch registrati = secondi scalati dal saldo | **PASS** | `onCommitSwitchSeconds` riceve lo stesso `deltaSeconds` passato a `recordSwitchUsage(...)` e registra `deltaSeconds` e `totalUsed` identici. |
| 5 | Jolly annullato registrato senza essere conteggiato come consumato | **RILIEVO (`AUD4-01`)** | Premendo `Annulla Jolly` entro 10 s: **PASS** (`JOLLY_CANCELLED` registrato, 0 gettoni consumati). Premendo invece `Stop` → `Conferma Stop` entro 10 s: il gettone non viene consumato ma `JOLLY_CANCELLED` non viene registrato (`AUD4-01`). |
| 6 | Restituzione di un Jolly produce evento distinto | **PASS** | `onRestoreJolly` registra `ADULT_RESTORE_JOLLY` distinto da `JOLLY_USED` e `JOLLY_CANCELLED`. |
| 7 | Attività completate e poi deselezionate mantengono cronologia coerente | **PASS** | Registra `ACTIVITY_COMPLETED` e poi `ACTIVITY_UNCHECKED` con timestamp distinti e ordinamento cronologico inverso. |
| 8 | Salvataggio immediato prima della chiusura dell'app | **PASS** | `historyLogger.record()` scrive in modo sincrono su `localStorage` (`storage.writeJson`) subito al completamento dell'azione. |
| 9 | Il limite di 1000 eventi elimina soltanto i più vecchi | **PASS** | Verificato con script avversariale su `1005` eventi: restano esattamente `1000` eventi dal `#1005` (più recente) al `#6` (più vecchio); scartati solo `#1..#5`. |
| 10 | Azzeramento settimanale conserva integralmente lo storico | **PASS** | `onResetWeek` sovrascrive solo `yago_week_<wk>`, lascia intatto `yago_history` e aggiunge `ADULT_RESET_WEEK`. |

### 2.3 Audit sicurezza, accessibilità e migrazione
- **Accesso protetto da PIN:** **PASS.** `openHistory()` è privata dentro `adultView.js`, il pulsante `📜 Storico attività` è renderizzato solo dentro `openPanel()` (raggiungibile solo dopo `verifyPin` o dopo creazione PIN). Assente da `index.html` e `src/ui/mainView.js`.
- **Assenza PIN / dati sensibili nello storico:** **PASS.** `ADULT_SETTINGS_UPDATED` controlla e registra solo `['sw', 'red', 'all', 'jp', 'jn']`. Verificato su output raw JSON: nessuna traccia di `pin`, `pinHash` o `pinSalt`.
- **Protezione XSS nella vista storico:** **PASS.** Ogni campo dinamico in `src/ui/historyView.js` passa per `escapeHtml()` (verificato con payload `<img src=x onerror=alert(1)>`).
- **Resilienza a dati corrotti:** **PASS.** JSON rotto in `yago_history` non blocca l'app, mostra un banner chiaro nella vista Storico e non viene sovrascritto; singole voci incomplete vengono filtrate (`skippedCount`).
- **Migrazione e compatibilità:** **PASS.** Nessuna perdita dati per utenti esistenti, nessun evento passato inventato, migrazione v1→v2 idempotente e riepiloghi settimanali funzionanti sulle settimane migrate.

---

## 3. Problemi individuati (NON corretti in questo audit)

| ID | Gravità | File | Descrizione |
|---|---|---|---|
| **AUD4-01** | **Media-Bassa** | [`src/main.js`](../src/main.js) | Se il bambino avvia un Jolly ed entro la finestra di grazia di 10 s preme `Stop` → `Conferma Stop` (invece di `Annulla Jolly`), il gettone correttamente non viene consumato, ma l'evento `JOLLY_CANCELLED` non viene registrato nello storico (a differenza di `cancel-jolly`). |
| **AUD4-02** | **Bassa** | [`src/core/history.js`](../src/core/history.js) | L'ID generato `ev_${now}_${eventSeq}` presenta due edge case: (a) con ≥10 eventi nello stesso millisecondo `localeCompare` ordina `"9"` prima di `"12"` (tie-break lessicografico non numerico); (b) `eventSeq` si azzera al reload, quindi un reload con rollback dell'orologio allo stesso millisecondo può causare collisione su `id` e far scartare silenziosamente un evento diverso come duplicato. |
| **AUD4-03** | **Bassa** | [`src/core/timer.js`](../src/core/timer.js) | `state.id = 't_' + now` usa solo `Date.now()` senza suffisso casuale/monotono; in caso di avvio di due sessioni allo stesso identico millisecondo (es. rollback orologio esatto), `dedupeKey` (`jolly:t_<now>`) potrebbe collidere. |

---

## 4. Test mancanti da aggiungere (in caso di correzione)

1. Test esplicito sul limite `MAX_HISTORY_EVENTS = 1000` (inserimento di 1005 eventi → verifica conservazione `#1005..#6` ed eliminazione esclusiva di `#1..#5`).
2. Test su `AUD4-01`: stop confermato su Jolly entro 10 s registra `JOLLY_CANCELLED` senza consumare gettoni.
3. Test su `AUD4-02`: 12+ eventi nello stesso millisecondo ordinati correttamente e assenza di collisione ID dopo reload con stesso timestamp.
4. Test esplicito di assenza di `pin` / `pinHash` / `pinSalt` nella serializzazione di `yago_history` e verifica XSS escaping in `renderHistoryViewHtml`.

---

## 5. Correzioni raccomandate (opzionali, 1 piccolo commit mirato)

Se desideri chiudere anche questi 3 edge case prima del push o della Fase 5, propongo un singolo commit mirato (`fix(history): handle stop-during-jolly-grace and harden event/session IDs`):
1. In [`src/main.js`](../src/main.js): in `action === 'confirm-stop'`, se lo snapshot prima dello stop era un Jolly con `!jollyCommitted`, registrare `JOLLY_CANCELLED` (con lo stesso `dedupeKey` `jolly-cancel:<id>`).
2. In [`src/core/history.js`](../src/core/history.js): aggiungere suffisso random breve + sequenza zero-padded (`ev_${now}_${String(eventSeq).padStart(4, '0')}_${rand4}`) così da eliminare sia il tie-break lessicografico sia qualsiasi collisione cross-reload.
3. In [`src/core/timer.js`](../src/core/timer.js): aggiungere suffisso random breve a `state.id` (`t_${now}_${rand4}`).
4. Aggiungere i 4 test mancanti in [`tests/history.test.js`](../tests/history.test.js) e rigenerare `dist/missione_yago_standalone.html`.

Rimango fermo in attesa della tua decisione (se applicare il commit correttivo oppure procedere direttamente con push/Fase 5).
