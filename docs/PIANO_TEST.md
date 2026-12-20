# Piano dei Test – Missione Yago

**Obiettivo:** garantire l'affidabilità di missioni, ricompense, saldo minuti, timer, Jolly, storico, migrazione e backup con test automatici ripetibili a **zero dipendenze esterne** e verifiche manuali mirate su Android e offline.

---

## 1. Strategia di testing

### 1.1 Livelli di test
1. **Test unitari (automatici, Node.js `node:test` + `node:assert/strict`):**
   - Eseguibili localmente e in CI con `node --test tests/*.test.js` senza installare pacchetti esterni.
   - Coprono tutti i moduli puri in `src/core/` e `src/data/` tramite dipendenze iniettabili:
     - `FakeClock` (controllo deterministico di `Date.now()` e cambi giorno/settimana/mezzanotte);
     - `MemoryStorage` (simulazione di `localStorage`, `QuotaExceededError`, `SecurityError`, JSON corrotto);
     - `FakePlatform` (verifica chiamate a Wake Lock acquire/release, audio/vibrazione, bridge Android).
2. **Test di integrazione logica (automatici):**
   - Flussi end-to-end sui moduli combinati: es. migrazione da dati v1 -> completamento missioni -> avvio timer -> chiusura e riapertura -> consultazione storico -> export/import backup.
3. **Test manuali su dispositivo / browser (checklist QA):**
   - Verifica UI touch, Wake Lock reale, comportamento in standby/background su Android Chrome e futura Android WebView, modalità aereo (100% offline).

### 1.2 Criterio di accettazione per ogni commit (Fase 3–6)
- Tutti i test automatici devono passare (`0` fallimenti).
- Ogni bug confermato in [`AUDIT_INIZIALE.md`](AUDIT_INIZIALE.md) deve avere almeno un test di regressione dedicato che falliva sul comportamento precedente e passa sul nuovo.
- La baseline [`missione_yago.html`](../missione_yago.html) deve restare invariata.

---

## 2. Matrice dei casi di test automatici

### 2.1 Sblocco delle ricompense (`tests/rewards.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **REW-01** | Feriale con missione completa | Giorno Lun–Ven; attività prerequisito (secondo Decisione D1) tutte completate | `isMissionComplete = true`; quota Switch = `settings.sw` (default 60 min); testo coerente con `settings.sw` |
| **REW-02** | Feriale con missione incompleta | Giorno Lun–Ven; almeno una attività prerequisito non completata | `isMissionComplete = false`; quota Switch = `settings.red` (default 30 min) |
| **REW-03** | Sabato completo vs incompleto | Giorno Sab (`dayIndex = 5`); prerequisiti sabato completati / non completati | Quota = `settings.sw` se completo, `settings.red` se incompleto |
| **REW-04** | Domenica con stelle parziali | 12 stelle su 20 (es. 15 minuti guadagnati) | Quota domenica = `15` min; etichetta mostra `15` min |
| **REW-05** | Domenica con tutte le 20 stelle | Tutte le 4 stelle accese su tutti i 5 giorni feriali | `allStars = true`; quota domenica = `settings.all` (es. 60 min o valore personalizzato dall'adulto) |
| **REW-06** | Domenica con 0 stelle | Nessuna stella accesa lun–ven | Quota domenica = `0` min; pulsante Switch disabilitato |
| **REW-07** | Parametri personalizzati Adulti | `settings.sw = 45`, `settings.all = 90` | I testi UI mostrano `45 min` e `90 min`, mai valori hardcoded `"1 ora"` |

### 2.2 Limiti dei minuti disponibili (`tests/minutes.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **MIN-01** | Blocco riavvio dopo completamento | Quota 60 min; sessione completata (3600 s usati) | `remainingSeconds = 0`; impossibile avviare una nuova sessione Switch |
| **MIN-02** | Interruzione parziale | Quota 60 min; sessione fermata dopo 20 min (1200 s) | `usedSeconds = 1200`, `remainingSeconds = 2400` (40 min); il nuovo avvio parte da 40 min, non da 60 |
| **MIN-03** | Passaggio da ridotta a completa | Quota iniziale `red = 30` min; gioca 30 min; poi completa la missione (`sw = 60` min) | `earnedMinutes = 60`, `usedSeconds = 1800`, `remainingSeconds = 1800` (30 min residui; totale giornaliero mai > 60) |
| **MIN-04** | Passaggio da completa a incompleta (deselezione) | Gioca 40 min con `sw = 60`; poi toglie una spunta (`red = 30`) | `remainingSeconds = 0` (mai negativo!) |
| **MIN-05** | Rettifica da Area Adulti | Adulto ripristina/azzera i minuti usati del giorno | `usedSeconds = 0`, `remainingSeconds = earnedMinutes * 60` |

### 2.3 Avvio, pausa, interruzione e completamento del timer (`tests/timer.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **TMR-01** | Avvio timer attività (es. Blocco Giochi 10 min) | `clock = T0`; avvio timer 600 s | Stato `running`, `endAt = T0 + 600_000`, persistito in storage, Wake Lock richiesto |
| **TMR-02** | Avviso 5 minuti su Switch | Timer Switch 60 min; `clock` avanza a `T0 + 55 min` | Evento `warn` emesso una sola volta (`warned = true`); non si ripete ai tick successivi |
| **TMR-03** | Nessun avviso 5 min se durata <= 5 min | Timer Switch 5 min (`300 s`) | `warn` non scatta all'avvio; scatta solo fine timer |
| **TMR-04** | Pausa e ripresa | Timer 600 s avviato a `T0`; pausa a `T0 + 120 s`; ripresa a `T0 + 300 s` | In pausa: `pausedRemainingMs = 480_000`, Wake Lock rilasciato; alla ripresa: `endAt = (T0 + 300 s) + 480 s`, Wake Lock riacquisito |
| **TMR-05** | Interruzione confermata (Stop) | Timer Switch 60 min fermato a `T0 + 15 min` | `activeTimer` rimosso; `900 s` scalati dal saldo minuti; Wake Lock rilasciato |
| **TMR-06** | Completamento naturale + "Fatto ✔" | `clock >= endAt` | Stato `finished`; alert fine emesso; Wake Lock rilasciato; click su "Fatto ✔" marca `dn[activityId] = true` e chiude |
| **TMR-07** | Divisione per zero protetta | Tentativo di avvio con durata `0` o negativa | Rifiutato in modo sicuro senza `NaN` né crash |

### 2.4 Riapertura dell'applicazione durante un timer (`tests/timer-resume.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **RES-01** | Riapertura con timer ancora in corso | Timer Switch 60 min avviato a `T0`; app chiusa; riaperta a `T0 + 25 min` | Modale timer ripristinata automaticamente con `35:00` residui; Wake Lock riacquisito |
| **RES-02** | Riapertura con timer scaduto mentre chiusa | Timer Switch 60 min avviato a `T0`; app riaperta a `T0 + 70 min` | Timer in stato `finished` (`0:00`), `3600 s` contabilizzati nel saldo (non `4200 s`!), messaggio finale e pulsante "Fatto ✔" mostrati |
| **RES-03** | Riapertura durante finestra di avviso (< 5 min) | Timer Switch 60 min avviato a `T0`; app riaperta a `T0 + 57 min` | Riprende da `3:00` e mostra subito il messaggio di avviso 5 minuti (`warned = true`) |
| **RES-04** | Riapertura con timer in pausa | Timer messo in pausa con `12:00` residui; app chiusa e riaperta dopo 1 ora | Riprende in stato `paused` con ancora esattamente `12:00` residui |
| **RES-05** | Cambio visibilità (`visibilitychange`) | Tab va in background (`hidden`) e poi torna `visible` con timer `running` | Wake Lock riacquisito e countdown riallineato a `endAt - Date.now()` |

### 2.5 Cambio giorno e cambio settimana (`tests/week-rollover.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **WK-01** | Calcolo chiave settimana ISO | Date di lunedì, mercoledì, domenica (inclusi mesi/giorni a 1 cifra) | Restituisce sempre `YYYY-MM-DD` zero-padded del lunedì corrispondente |
| **WK-02** | Cambio anno / mese | Domenica `2026-01-04` -> Lunedì `2026-01-05`; Mercoledì `2025-12-31` | Chiavi corrette (`2025-12-29` e `2026-01-05`) senza errori di fuso locale |
| **WK-03** | Cambio settimana a mezzanotte con app aperta | App aperta domenica 23:59; `clock` passa a lunedì 00:01; utente spunta un'attività | Crea e scrive nella nuova settimana senza corrompere la settimana appena conclusa |
| **WK-04** | Timer avviato domenica sera e completato dopo mezzanotte | Timer avviato domenica (`weekKey = W1, dayIndex = 6`) e chiuso lunedì (`W2, dayIndex = 0`) | Il completamento/minuti vengono attribuiti a `(W1, dayIndex = 6)` memorizzati nel timer, non a lunedì |

### 2.6 Assegnazione, utilizzo e annullamento Jolly (`tests/jolly.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **JOL-01** | Utilizzo regolare di un Jolly | `jn = 2`, `j = 0`; avvio e fruizione pausa Jolly | `j` diventa `1`; resta 1 gettone disponibile |
| **JOL-02** | Tap accidentale / annullamento immediato | `jn = 2`, `j = 0`; utente annulla entro la finestra di grazia (secondo Decisione D3) | `j` rimane `0`; nessun gettone perso |
| **JOL-03** | Esaurimento gettoni giornalieri | `jn = 2`, `j = 2` | Tentativo di usare un terzo Jolly bloccato; pulsante disabilitato |
| **JOL-04** | Ripristino Jolly da Area Adulti | `j = 2`; adulto restituisce 1 gettone | `j = 1` (mai < 0) |
| **JOL-05** | Riduzione `jn` da Area Adulti | `j = 2`; adulto abbassa `jn` a `1` | Nessun crash UI; gettoni disponibili mostrati come `0`, pulsante disabilitato |

### 2.7 Area Adulti, PIN e validazione input (`tests/adult-validation.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **VAL-01** | Valori non validi | `NaN`, `""`, `-5`, `1.5`, `99999`, `jp = 0` | Rifiutati con errore chiaro; impostazioni salvate restano integre |
| **VAL-02** | Incoerenza `red > sw` | `sw = 30`, `red = 45` | Rifiutato con messaggio esplicativo (`ridotta` non può superare `completa`) |
| **VAL-03** | Creazione PIN con conferma errata | PIN `1234`, conferma `1235` | Rifiutato; PIN non salvato |
| **VAL-04** | Annullamento "Cambia PIN" (regressione BUG-08) | PIN esistente `1234`; adulto avvia "Cambia PIN" e preme "Annulla" | Il vecchio PIN `1234` rimane attivo e invariato |
| **VAL-05** | Verifica PIN con hash+salt | PIN `1234` salvato come hash | Verifica corretta per `1234`, rifiuto per `0000`; nessuna stringa `"1234"` in chiaro in storage |

### 2.8 Storico (`tests/history.test.js` – implementato in Fase 4)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **HIS-01** | Registrazione eventi, data/ora e ordinamento cronologico | Eventi in giorni e orari diversi (`16:30`, `17:45`, giorno successivo `09:05`) | Giorni ordinati dal più recente al meno recente; eventi ordinati per timestamp decrescente con ora `HH:MM` e data italiana leggibile |
| **HIS-02** | Assenza di duplicazioni | Due chiamate `record()` con stesso `dedupeKey` | Seconda chiamata restituisce `duplicate: true`; salvato un solo evento |
| **HIS-03** | Persistenza chiusura/riapertura | Nuova istanza `createHistoryLogger` sullo stesso storage | Eventi precedenti caricati integralmente |
| **HIS-04** | Compatibilità dati preesistenti (v1 migrati) | Migrazione `ys` + `yw2026-4-6` senza `yago_history` | Zero eventi passati inventati; riepilogo settimanale calcolato correttamente |
| **HIS-05** | Azzeramento settimana corrente | Reset settimana corrente con eventi già registrati | Storico precedente preservato + evento `ADULT_RESET_WEEK` aggiunto |
| **HIS-06** | Dati corrotti o incompleti | JSON rotto in `yago_history` e array con voci incomplete | Dato corrotto conservato intatto e segnalato; voci incomplete filtrate con `skippedCount` |
| **HIS-07** | Accesso esclusivo da Area Adulti | Render vista principale bambino (`mainView.js`), `index.html` e `historyView.js` | Zero riferimenti allo storico fuori dall'Area Adulti; gestione corretta di storico vuoto e corrotto |

### 2.9 Backup, ripristino, migrazione e resilienza storage (`tests/backup-migration.test.js`)
| ID | Scenario | Input / Precondizioni | Risultato atteso |
|---|---|---|---|
| **MIG-01** | Migrazione da prototipo v1 (`ys` + `ywYYYY-M-D`) | `localStorage` contiene `ys` con PIN `1234` e `yw2026-4-6` con spunte/stelle/Jolly | Crea schema v2 (`yago_meta`, `yago_settings`, `yago_week_2026-04-06`); tutti i progressi preservati; chiavi legacy non cancellate |
| **MIG-02** | Migrazione con dati v1 sporchi (`NaN`/`null` in `ys`) | `ys = {"sw": null, "jp": 0, "jn": 2}` | Valori corrotti sanitizzati con i default sicuri senza crash |
| **MIG-03** | Idempotenza migrazione | App avviata una seconda volta dopo migrazione | Non sovrascrive né duplica i dati v2 |
| **BKP-01** | Export -> Import round-trip | Esporta stato completo, pulisce storage, importa JSON | Stato ripristinato identico (impostazioni, tutte le settimane, stelle, minuti, Jolly) |
| **BKP-02** | Import file corrotto o non valido | JSON malformato, schema sconosciuto, campi mancanti o negativi | Import rifiutato con errore leggibile; dati esistenti completamente intatti |
| **STO-01** | `QuotaExceededError` in scrittura | `MemoryStorage` lancia `QuotaExceededError` | Restituisce `{ ok: false, errorCode: 'QUOTA_EXCEEDED' }`; nessun crash; UI avvisa l'utente |
| **STO-02** | JSON corrotto in lettura | Valore `"{broken"` in `yago_week_...` | Restituisce `{ ok: false, errorCode: 'CORRUPTED_JSON' }`; non sovrascrive silenziosamente la chiave |

---

## 3. Checklist di test manuali (Android Browser, WebView e Offline)

Da eseguire prima di considerare completata la Fase 6:

1. **Funzionamento 100% offline:**
   - Attivare modalità aereo su dispositivo Android -> aprire l'app -> verificare zero errori in console e funzionamento completo di missioni, timer, audio beep, vibrazione e Area Adulti.
2. **Standby e background su Android Chrome:**
   - Avviare timer Switch da 2 minuti -> mettere il telefono in standby per 45 secondi -> riaccendere: verificare che il residuo sia esatto (`~1:15`) e che il Wake Lock si riattivi.
   - Avviare timer da 1 minuto -> chiudere completamente la scheda del browser -> riaprire dopo 90 secondi: verificare stato `finished` e saldo minuti aggiornato correttamente.
3. **Wake Lock:**
   - Verificare che durante il timer lo schermo non si spenga; verificare che dopo `Stop`, `Pausa` o `Chiudi` il Wake Lock venga rilasciato.
4. **Usabilità mobile / touch:**
   - Verificare su schermo smartphone piccolo (360×640) assenza di overflow orizzontale, safe-area rispettata, facilità di tap su spunte e stelle.
5. **Backup su Android:**
   - Esportare il file JSON -> modificare un dato -> reimportare il file -> verificare ripristino esatto.
6. **Predisposizione Android WebView (se disponibile emulatore/wrapper):**
   - Verificare caricamento tramite `WebViewAssetLoader`, persistenza `localStorage` tra riavvii dell'app e invocazione del contratto opzionale `window.YagoNative`.
