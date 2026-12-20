# Audit Iniziale – Missione Yago

**Baseline analizzata:** [`missione_yago.html`](../missione_yago.html) (126 righe, 12.137 byte, single-file HTML/CSS/JS)  
**Stato baseline:** preservata integralmente senza modifiche.  
**Principio guida:** mantenere la semplicità d'uso per bambino e adulti, correggendo i difetti reali senza trasformare l'app in un sistema rigido di controllo.

---

## 1. Descrizione delle funzionalità esistenti

L'applicazione attuale è una web app completamente offline, racchiusa in un unico file HTML senza dipendenze esterne. Di seguito il comportamento effettivamente implementato nel codice.

### 1.1 Missioni e organizzazione settimanale
- **Navigazione giornaliera** (righe 54, 60, 83): 7 tab (`LUN`, `MAR`, `MER`, `GIO`, `VEN`, `SAB`, `DOM`) con selezione iniziale sul giorno corrente calcolato come `(new Date().getDay() + 6) % 7` (lunedì = 0, domenica = 6).
- **Piano attività (`PLAN`, righe 61–76)**:
  - **Lunedì–Venerdì (`WD`, 9 attività)**:
    1. `mat` – *MATTINO*: "Mi lavo, mi vesto, faccio colazione"
    2. `pom` – *POMERIGGIO*: "Merenda e 15 minuti di relax libero (no schermi)"
    3. `tor` – *APPENA TORNO*: "Controllo di avere lo zaino e la merenda"
    4. `blo` – *BLOCCO GIOCHI*: "Timer 10 minuti. Metto a posto i giochi sul pavimento" (`tm: 600` s)
    5. `pre` – *PREPARAZIONE*: "Timer 5 minuti. Preparo lo zaino" (`tm: 300` s)
    6. `ric` – *RICOMPENSA!*: "1 ora di SWITCH" (`sw: 1`)
    7. `avv` – *AVVISO*: "Salvo e spengo al suono"
    8. `se1` – *SERA*: "Doccia/pigiama, cena, lavare i denti"
    9. `se2` – *SERA*: "Momento calmo e nanna"
  - **Sabato (8 attività)**: sostituisce `pom` con *POMERIGGIO COMPITI* (`POMC`) e `tor` con *POMERIGGIO SCOUT* (`POMS`); omette `pre` (*PREPARAZIONE*).
  - **Domenica (8 attività)**: sostituisce `tor` con *ORGANIZZO DOMANI* (`ORG`) e `ric` con *RICOMPENSA!* (`RICD`, "Conto i minuti guadagnati per la Switch e ci gioco"); omette `pre` (*PREPARAZIONE*).
- **Completamento attività** (riga 96): ogni attività ha un pulsante circolare `✓` che inverte liberamente `d.dn[id]` (`true`/`false`) e salva subito in `localStorage`. Le attività con timer (`blo`, `pre`, `ric`) possono essere spuntate sia manualmente sia cliccando `Fatto ✔` al termine del timer.

### 1.2 Ricompense e stelle
- **Condizione `mis`** (riga 84): verifica se tutte le attività che precedono `r.sw` nel piano del giorno corrente risultano completate (`d.dn[r.id]` truthy).
- **Durata Switch (`du`, riga 89)**:
  - Lunedì–Sabato (`cur < 6`): `mis ? S.sw : S.red` (default: 60 min se missione completa, 30 min se incompleta).
  - Domenica (`cur == 6`): `all ? S.all : T.m`, dove `all` è vero se `T.n == 20` (default: 60 min se tutte le 20 stelle sono accese, altrimenti i minuti guadagnati `T.m`).
- **Bonus della sera / Stelle** (righe 77, 79, 93–94):
  - Visibili solo dal lunedì al venerdì (`cur < 5`).
  - 4 stelle al giorno con pesi `PTS = [2, 1, 1, 1]` (max 5 min/giorno; max 20 stelle = 25 min extra su 5 giorni):
    - *Spengo la Switch senza litigare* (+2)
    - *Mattina e scuola senza parolacce* (+1)
    - *Pomeriggio e sera senza parolacce* (+1)
    - *Non chiedo tempo in più per la Switch* (+1)
  - Card riepilogativa settimanale visibile tutti i giorni con conteggio `T.n / 20 stelle: T.m / 25 minuti extra`.

### 1.3 Gettoni Jolly
- **Configurazione** (riga 57): `S.jn` gettoni al giorno (default `2`), durata pausa `S.jp` minuti (default `5`).
- **Visualizzazione e consumo** (righe 92, 100): mostra `S.jn` pallini (pieni per i residui, vuoti per gli usati). Al tap su `Uso un Jolly`, incrementa subito `d.j++`, salva, ri-renderizza e avvia il timer `Pausa Jolly` di `S.jp * 60` secondi. Il pulsante si disabilita quando `d.j >= S.jn`.

### 1.4 Timer, avvisi audio/vibrazione e Wake Lock
- **Avvio e tick** (righe 101–113): modale a schermo intero (`#ov`) con countdown `MM:SS`, barra di avanzamento e pulsante `Stop`. Il tempo residuo è calcolato come `Math.ceil((TE - Date.now()) / 1000)` ogni 250 ms.
- **Avviso intermedio Switch** (righe 99, 110): per la Switch è impostato `warn: 300` (5 minuti); quando `r <= 300` (se durata iniziale > 300 s), emette 2 beep, vibra e mostra `"Mancano 5 minuti: salvo la partita!"`.
- **Fine timer** (riga 111): emette 4 beep (5 per la Switch), vibra, mostra il messaggio finale e i pulsanti `Fatto ✔` (se `TO.done` è definito) e `Chiudi`.
- **Audio/Vibrazione** (riga 102): Web Audio API (`OscillatorNode` a 880 Hz) con fallback silenzioso e `navigator.vibrate([300, 150, 300])`.
- **Wake Lock** (riga 107): chiama `navigator.wakeLock.request('screen')` all'avvio del timer.

### 1.5 Area Adulti e PIN
- **Accesso** (righe 116–119): pulsante `🔒 Adulti` in header. Se `S.pin` è vuoto chiede di creare un PIN di 4 cifre (`^\d{4}$`); altrimenti richiede il PIN salvato.
- **Parametri configurabili** (righe 120–121): `sw`, `red`, `all`, `jp`, `jn`. Salvataggio immediato su evento `onchange`.
- **Operazioni** (righe 121–122):
  - *Azzera la settimana*: richiede un secondo tap sullo stesso pulsante (`Tocca ancora per confermare`) e sovrascrive `W` con `blank()`.
  - *Cambia PIN*: azzera `S.pin = ''`, salva e riapre la modale di creazione PIN.

### 1.6 Persistenza e compatibilità
- **Storage** (righe 55–60): usa `localStorage` con chiave `'ys'` per le impostazioni e `'ywYYYY-M-D'` (lunedì della settimana corrente) per i dati settimanali. Le chiavi delle settimane precedenti restano in `localStorage` ma non sono consultabili da UI.
- **Compatibilità** (righe 3–9): layout responsive (`max-width: 640px`), `viewport-fit=cover` e `env(safe-area-inset-*)`, nessuna risorsa di rete esterna.

---

## 2. Verifica puntuale dei problemi segnalati e Bug Confermati

Tutti i punti seguenti sono stati verificati direttamente sul codice sorgente di [`missione_yago.html`](../missione_yago.html).

| ID | Area | Stato | Evidenza nel codice | Descrizione del difetto |
|---|---|---|---|---|
| **BUG-01** | Missioni / Ricompense | **Confermato** | Righe 78, 84, 89 | **Discrepanza tra testo e regola di sblocco Switch.** Dal lunedì al venerdì l'intestazione (`HD[0]`, riga 78) recita *"completo i giochi e preparo lo zaino per sbloccare 1 ora di Switch!"*, ma la logica (`mis`, riga 84) controlla **tutte** le 5 attività prima di `RIC` (`mat`, `pom`, `tor`, `blo`, `pre`). Inoltre la domenica (`cur == 6`, riga 89) `mis` non viene usata affatto: la Switch è avviabile anche senza completare `ORG` o `BLO`, pur recitando `HD[2]` *"organizzo domani e gioco con i miei minuti!"*. |
| **BUG-02** | Ricompense / Testi | **Confermato** | Righe 67, 94 | **Testi hardcoded incoerenti con i parametri Adulti.** `RIC.x` mostra sempre `"1 ora di SWITCH"` (riga 67) e la card stelle mostra sempre `"1 ora in più!"` e `"/ 25 minuti extra"` (riga 94), anche se l'adulto modifica `S.sw` o `S.all` nell'Area Adulti. |
| **BUG-03** | Ricompense | **Confermato** | Righe 89–90, 99 | **Possibilità di riavviare la ricompensa Switch infinite volte.** Il pulsante `▶ Switch` è disabilitato solo se `du <= 0`. Anche dopo aver completato la sessione (`d.dn['ric'] === true`) o dopo aver premuto `Stop`, il pulsante resta attivo e riparte sempre dalla durata piena `du`. |
| **BUG-04** | Saldo minuti | **Confermato** | Righe 58, 89–90 | **Assenza di un saldo affidabile dei minuti.** Non esistono campi per minuti guadagnati, consumati e residui. Se il bambino gioca 30 min con missione incompleta (`S.red`) e poi spunta le attività mancanti, ottiene altri 60 min pieni (`S.sw`, 90 min totali). Se interrompe una sessione a metà, il tempo già usato non viene scalato. |
| **BUG-05** | Timer | **Confermato** | Righe 101–113 | **Timer non persistente alla chiusura/ricarica.** Stato (`TI`, `TE`, `TO`, `WK`) solo in RAM. Chiudendo la pagina, aggiornando o subendo il kill del tab da Android, il timer attivo va completamente perso senza salvare il tempo trascorso né il completamento. |
| **BUG-06** | Timer / Wake Lock | **Confermato** | Righe 107, 113 | **Gestione incompleta del Wake Lock.** Il `WakeLockSentinel` restituito da `navigator.wakeLock.request('screen')` non viene salvato né rilasciato in `stop()` o a fine timer (consumo batteria continuo). Manca inoltre il listener `visibilitychange` per riacquisire il lock quando l'app torna in primo piano. |
| **BUG-07** | Jolly | **Confermato** | Riga 100 | **Jolly consumato prima dell'effettiva fruizione e non annullabile.** `d.j++` e `sv(K, W)` vengono eseguiti al tap iniziale prima del timer. Un tap accidentale seguito da `Stop` brucia definitivamente il gettone; non esiste alcun annullamento né ripristino singolo (solo l'azzeramento dell'intera settimana). |
| **BUG-08** | Area Adulti / PIN | **Confermato** | Riga 121 | **"Cambia PIN" rimuove subito la protezione prima della conferma.** Cliccando *Cambia PIN* viene eseguito `S.pin=''; sv('ys', S); adult()`. Se l'adulto preme *Annulla* nella modale successiva, il PIN resta cancellato e l'Area Adulti rimane priva di protezione. |
| **BUG-09** | Area Adulti / Input | **Confermato** | Righe 109, 120 | **Validazione input insufficiente con possibili stati corrotti.** `Math.max(0, +this.value)` non blocca: valori decimali (`1.5`), valori enormi (es. `jn = 50000` blocca il DOM creando 50.000 `<i>`), `NaN` (che diventa `null` in JSON e sovrascrive i default in `Object.assign`), `red > sw` (ridotta maggiore della piena), o `jp = 0` (che causa divisione `0/0 = NaN` nella barra di avanzamento a riga 109). |
| **BUG-10** | Timer / Background | **Confermato** | Righe 102–111 | **Inaffidabilità del timer e degli allarmi in background/standby.** Con schermo spento o app in background, `setInterval` viene sospeso/throttlato da Android/Chrome: l'avviso dei 5 minuti può essere saltato (se al risveglio `r <= 0`) e il suono finale via Web Audio API non viene emesso in background o con `AudioContext` sospeso. |
| **BUG-11** | Storico | **Confermato** | Righe 59, 80–95 | **Mancanza di storico consultabile.** Le settimane passate restano come chiavi `ywYYYY-M-D` (date non zero-padded, non ordinabili alfabeticamente) senza alcuna interfaccia di consultazione né dati su minuti usati/residui o riepiloghi settimanali. |
| **BUG-12** | Dati / Backup | **Confermato** | Righe 55–56 | **Mancanza di backup/ripristino e gestione silenziosa errori storage.** Nessun export/import JSON. In `ld()` (riga 55) un JSON corrotto restituisce `null` e al successivo salvataggio sovrascrive i progressi con una settimana vuota; in `sv()` (riga 56) `QuotaExceededError` o `SecurityError` sono ignorati silenziosamente. |

---

## 3. Problemi potenziali e limiti rilevati

Oltre ai bug confermati, l'analisi ha evidenziato criticità latenti:

1. **Cambio giorno / cambio settimana con app lasciata aperta** (righe 60, 81, 96–100, 112):
   - `cur` viene calcolato una sola volta all'avvio: se la pagina resta aperta al cambio di giornata, continua a mostrare il giorno precedente.
   - `wkey()` viene ricontrollata solo dentro `render()`, non prima di scrivere in `tg()`, `ss()`, `jl()` o `fin()`: un tap dopo la mezzanotte di domenica può salvare dati nella settimana vecchia (`K` stantio).
2. **Assenza di pausa/conferma Stop sul timer** (righe 105, 113):
   - Esiste solo il pulsante `Stop` immediato senza conferma: un tocco involontario del bambino durante la Switch o il riordino interrompe bruscamente la sessione.
3. **Ordine delle attività pomeridiane feriali** (riga 75):
   - In `WD`, `POM` (*Merenda e 15 minuti di relax*) precede `TOR` (*APPENA TORNO – Controllo di avere lo zaino e la merenda*). Da verificare con la famiglia se l'ordine è intenzionale o invertito.
4. **Riuso di ID generici tra giorni diversi** (righe 63–64, 71–73):
   - `POMC` riusa id `'pom'`; `POMS` e `ORG` riusano id `'tor'`. Funziona nel prototipo attuale ma complica uno storico leggibile se in futuro cambia il piano settimanale (meglio salvare o mappare ID semantici distinti mantenendo retrocompatibilità).
5. **PIN senza conferma in creazione e senza recupero** (righe 117–119):
   - Creando il PIN con un errore di battitura non c'è campo "Conferma PIN" né procedura documentata di recupero per l'adulto (se non svuotare `localStorage` perdendo i dati).
6. **Accessibilità e usabilità touch** (righe 36, 91–93, 114–116):
   - Mancano `aria-label`, `aria-pressed`, `role="dialog"` / `aria-modal="true"` e gestione tastiera (`Enter` sul campo PIN non invia il form!).
   - Contrasto testo bianco su pillole `#4CBB6E` e `#2EC4B6` leggermente sotto la soglia WCAG AA per testo piccolo (13 px).
7. **Inline `onclick` nell'HTML generato**:
   - L'uso estensivo di `onclick="..."` impedisce in futuro l'adozione di una Content Security Policy (CSP) rigorosa e rende il codice meno testabile.

---

## 4. Rischi tecnici

### 4.1 Limiti del PIN in `localStorage`
Il PIN è memorizzato in chiaro dentro `localStorage['ys']`. È importante chiarire cosa può e non può fare una protezione lato client in un'app 100% offline:
- **Cosa protegge:** impedisce modifiche accidentali o tentativi impulsivi da parte di un bambino nell'interfaccia normale.
- **Cosa NON protegge:** chiunque abbia accesso agli strumenti sviluppatore del browser, al backup JSON o ai file del dispositivo può leggere o rimuovere il PIN.
- **Mitigazione proporzionata:** salvare un hash con salt (SHA-256 via Web Crypto API con fallback deterministico in contesti non-HTTPS), aggiungere richiesta di conferma alla creazione/cambio PIN e mantenere un tono semplice (non è un sistema bancario, è un blocco genitori familiare).

### 4.2 Esecuzione in background su Android Browser e Android WebView
- Su Android Chrome e Android WebView, quando lo schermo si spegne o l'utente passa a un'altra app (es. per rispondere a un messaggio), il sistema mette in pausa i timer JS (`setInterval`).
- **Soluzione Web pura (Fase 3):** salvare `startedAt`, `endAt`, `pausedRemainingMs` in `localStorage` + gestire `visibilitychange`/`pageshow`. Al rientro nell'app il tempo residuo è sempre esatto al secondo e non si perde mai.
- **Limite Web puro:** un'app web/WebView in background **non può garantire** l'emissione del suono di allarme esatto a schermo spento senza un servizio nativo Android (`AlarmManager` / Foreground Service / Notifiche locali). Questo limite va documentato chiaramente e gestito tramite un'interfaccia bridge opzionale per la futura app Android.

### 4.3 Apertura via `file://` vs Origin stabile (HTTPS / `WebViewAssetLoader`)
- Molte API moderne (`navigator.wakeLock`, `crypto.subtle`, ES Modules `<script type="module">`, PWA Service Worker) richiedono un **Secure Context** (`https://` o `http://localhost`) e non funzionano o vengono bloccate su `file://`.
- Inoltre, su Android, aprire un file HTML locale con `file://` può isolare o invalidare `localStorage` tra versioni diverse dell'app/browser.
- In vista della futura versione Android WebView, servire gli asset tramite `androidx.webkit.WebViewAssetLoader` (es. `https://appassets.androidplatform.net/`) garantisce origin stabile, `localStorage` persistente e Secure Context completo mantenendo il 100% di funzionamento offline.

### 4.4 Integrità e perdita dati in `localStorage`
- `localStorage` può essere svuotato dall'utente (pulizia cache/dati browser) o dal sistema operativo su dispositivi con memoria quasi piena, e ha un limite tipico di ~5 MB.
- Senza export JSON e senza gestione degli errori di lettura/scrittura, qualsiasi anomalia causa la perdita silenziosa dei progressi.

---

## 5. Priorità degli interventi

| Priorità | Interventi | Motivazione |
|---|---|---|
| **P0 – Critica** | 1. Coerenza regola di sblocco Switch e testi (BUG-01, BUG-02)<br>2. Saldo minuti affidabile e blocco riavvio infinito Switch (BUG-03, BUG-04)<br>3. Timer persistente basato su timestamp + ripresa dopo chiusura/standby (BUG-05, BUG-10)<br>4. Gestione coerente dei Jolly con conferma/annullamento (BUG-07) | Impattano direttamente la correttezza quotidiana percepita dal bambino e la fiducia nel patto educativo. |
| **P1 – Alta** | 5. Validazione rigorosa Area Adulti + fix "Cambia PIN" e conferme distruttive (BUG-08, BUG-09)<br>6. Wake Lock completo (rilascio + re-acquisizione su `visibilitychange`) (BUG-06)<br>7. Persistenza robusta con gestione errori, schema versionato e migrazione da `ys`/`yw*` (BUG-12) | Evitano corruzione dati, perdita di progressi, consumo batteria e lock-out dell'Area Adulti. |
| **P2 – Media** | 8. Storico consultabile per adulti (giorni, stelle, minuti, Jolly, riepiloghi settimanali) (BUG-11)<br>9. Backup e ripristino JSON con validazione (BUG-12)<br>10. Pausa/ripresa timer e conferma Stop; aggiornamento automatico cambio giorno/settimana | Completano la maturità applicativa nel medio periodo senza complicare l'uso del bambino. |
| **P3 – Bassa** | 11. Miglioramenti accessibilità (ARIA, invio PIN con `Enter`, contrasto)<br>12. Predisposizione bridge Android WebView (Wake Lock nativo, notifiche/allarmi in background, file export nativo) | Migliorano ergonomia e spianano la strada all'app Android dedicata. |

---

## 6. Funzionalità e qualità da preservare

Durante tutto il consolidamento **devono essere preservati**:
1. **Semplicità visiva e cognitiva per il bambino:** una sola schermata principale chiara per giorno, colori vivaci e riconoscibili per ogni giorno/attività, linguaggio positivo e incoraggiante.
2. **Struttura settimanale familiare:** giorni feriali (`LUN`–`VEN`), sabato (compiti e scout), domenica (organizzazione e Switch con i minuti guadagnati).
3. **Meccanica delle 4 stelle serali (`+2, +1, +1, +1`):** fino a 20 stelle = 25 minuti extra oppure bonus domenica completa (`S.all`).
4. **Concetto del gettone Jolly:** strumento di autoregolazione emotiva ("Se mi sento stanco o arrabbiato dico Jolly!"), non punitivo.
5. **Timer a schermo intero con progress bar, avviso 5 minuti prima della fine Switch e feedback sonoro/vibrazione.**
6. **Area Adulti separata e protetta da PIN** con i 5 parametri di configurazione (`sw`, `red`, `all`, `jp`, `jn`) e l'azzeramento settimana protetto da doppia conferma.
7. **Funzionamento 100% offline, zero account, zero cloud, zero dipendenze esterne.**
8. **Compatibilità mobile-first** (safe-area, touch target grandi `50×50px`, layout centrato `max-width: 640px`).
9. **Dati già salvati dal prototipo** (`localStorage` chiavi `ys` e `ywYYYY-M-D`), migrati automaticamente senza perdite.
