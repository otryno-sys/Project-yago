# Fase 4 – Storico Attività ed Eventi

**Branch:** `feature/storico-fase-4` (derivato da `consolidamento/audit-e-architettura` @ `1bc24a9`)  
**Accesso:** esclusivamente dall'**Area Adulti** protetta da PIN (`🔒 Adulti` → `📜 Storico attività`).  
**Principio guida:** strumento sereno e descrittivo per gli adulti, assente dalla schermata principale del bambino.

---

## 1. Struttura dati

Lo storico eventi è salvato localmente in `localStorage` sotto la chiave dedicata `yago_history` (`STORAGE_KEYS.HISTORY`), separata dai dati settimanali (`yago_week_YYYY-MM-DD`):

```json
{
  "version": 1,
  "events": [
    {
      "id": "ev_1775490300000_1",
      "type": "SWITCH_USED",
      "timestamp": 1775490300000,
      "isoDate": "2026-04-06",
      "weekKey": "2026-04-06",
      "dayIndex": 0,
      "summary": "Switch usata: 30 min (totale giorno: 30 min)",
      "meta": {
        "deltaSeconds": 1800,
        "totalUsedSeconds": 1800
      },
      "dedupeKey": "switch:t_1775488500000:1800"
    }
  ]
}
```

### Campi di ogni evento
- `id`: identificativo univoco (`ev_<timestamp>_<sequenza>`).
- `type`: tipo di evento appartenente a `HISTORY_EVENT_TYPES`.
- `timestamp`: epoch in millisecondi (ora locale del dispositivo al momento dell'evento).
- `isoDate`: data locale `YYYY-MM-DD`, usata per il raggruppamento cronologico per giorno.
- `weekKey`: settimana di riferimento `YYYY-MM-DD` (può essere `null` se non applicabile).
- `dayIndex`: giorno di riferimento `0..6` (`0 = Lunedì ... 6 = Domenica`), per chiarezza anche quando un'azione riguarda un tab diverso da oggi.
- `summary`: descrizione leggibile in italiano pronta per la consultazione.
- `meta`: dati minimi strutturati utili alla ricostruzione.
- `dedupeKey` *(opzionale)*: chiave di deduplicazione per eventi originati da timer/commit.

---

## 2. Eventi effettivamente registrati

Tutti gli eventi sono registrati in modo centralizzato tramite `createHistoryLogger` ([`src/core/history.js`](../src/core/history.js)) integrato in [`src/main.js`](../src/main.js), senza alterare alcuna regola di missioni, ricompense, timer o Jolly:

| Tipo evento | Quando viene registrato | Dati essenziali |
|---|---|---|
| `ACTIVITY_COMPLETED` | Spunta manuale su un'attività o completamento tramite timer (`Fatto ✔`, solo se non già spuntata) | `activityId`, `source` (`manual` / `timer`) |
| `ACTIVITY_UNCHECKED` | Rimozione spunta da un'attività | `activityId` |
| `STAR_EARNED` | Accensione di una stella serale (+2 o +1 min extra) | `starIndex`, `minutesDelta` |
| `STAR_REMOVED` | Rimozione di una stella serale | `starIndex`, `minutesDelta` |
| `SWITCH_USED` | Contabilizzazione secondi Switch (fine timer o Stop confermato, deduplicato per sessione) | `deltaSeconds`, `totalUsedSeconds` |
| `JOLLY_USED` | Consumo effettivo di un Jolly dopo la finestra di grazia di 10 s (deduplicato per sessione) | `usedCount`, `totalAllowed` |
| `JOLLY_CANCELLED` | Annullamento del Jolly entro la finestra di grazia di 10 s | `{}` |
| `ADULT_RESTORE_JOLLY` | Restituzione di 1 Jolly dall'Area Adulti | `usedAfter` |
| `ADULT_RESET_DAY_SWITCH` | Azzeramento minuti Switch del giorno dall'Area Adulti | `previousUsedSeconds` |
| `ADULT_RESET_WEEK` | Azzeramento della settimana corrente dall'Area Adulti | `weekKey` |
| `ADULT_SETTINGS_UPDATED` | Salvataggio di parametri numerici modificati nell'Area Adulti (non registra mai il PIN) | `sw`, `red`, `all`, `jp`, `jn` |

In aggiunta alla cronologia eventi, la vista Storico mostra un **riepilogo settimanale** calcolato in sola lettura dalle chiavi `yago_week_YYYY-MM-DD` esistenti (missioni completate, stelle raccolte, Switch usata, Jolly usati), senza mai inventare eventi puntuali per giorni passati.

---

## 3. Persistenza, protezione e resilienza

- **100% locale e offline:** nessun servizio cloud, nessuna chiamata di rete.
- **Azzeramento settimana non distruttivo:** l'operazione *Azzera la settimana corrente* azzera solo `yago_week_<corrente>`, **non cancella mai `yago_history`** e registra invece l'evento `ADULT_RESET_WEEK`.
- **Limite di sicurezza memoria:** lo storico conserva gli ultimi `1000` eventi (`MAX_HISTORY_EVENTS`) ordinati dal più recente al meno recente, prevenendo saturazioni di `localStorage`.
- **Gestione dati corrotti o incompleti:**
  - Se `yago_history` contiene JSON corrotto o schema non valido, `loadHistory()` segnala `corrupted: true`, mostra un avviso chiaro nella vista Storico e **non sovrascrive** il dato sorgente.
  - Se l'array `events` contiene singole voci incomplete o con tipo sconosciuto, vengono ignorate in sicurezza (`skippedCount`) preservando tutti gli eventi validi.
- **Accesso protetto:** nessun pulsante, link o pannello storico esiste in `index.html` o `src/ui/mainView.js`; lo storico è raggiungibile solo dopo aver superato il PIN dell'Area Adulti (`src/ui/adultView.js` → `src/ui/historyView.js`).

---

## 4. Compatibilità e migrazione dati preesistenti

- Gli utenti che hanno già dati v2 (senza `yago_history`) o dati migrati da v1 (`ys` + `ywYYYY-M-D`) continuano a funzionare senza alcuna migrazione distruttiva:
  - una chiave `yago_history` assente viene interpretata come storico vuoto (`[]`);
  - nessun evento passato fittizio viene inventato;
  - le settimane già salvate o migrate compaiono automaticamente nella sezione *Riepilogo settimane*.

---

## 5. Limiti conosciuti

1. **Eventi anteriori alla Fase 4:** per le giornate usate prima dell'introduzione della Fase 4 sono disponibili i riepiloghi settimanali (dalle settimane salvate/migrate), ma non i singoli timestamp orari degli eventi passati.
2. **Soglia massima di 1000 eventi:** oltre i 1000 eventi registrati, i più vecchi vengono scartati automaticamente (la Fase 5 – Backup JSON consentirà di esportare e conservare archivi completi).
3. **Orologio del dispositivo:** data e ora di ogni evento dipendono dall'orologio locale del dispositivo.
4. **Pulizia cache browser:** finché non viene implementata la Fase 5 (Backup), la cancellazione manuale dei dati del sito dal browser rimuove anche `yago_history`.

---

## 6. Risultati dei test

- **Suite automatica (`npm test`):** **40/40 superati, 0 falliti** (33 test preesistenti + 7 nuovi test in [`tests/history.test.js`](../tests/history.test.js): `HIS-01` ÷ `HIS-07`).
- **Build single-file (`npm run build:single`):** rigenerata e verificata (`dist/missione_yago_standalone.html`).
- **Integrità baseline [`missione_yago.html`](../missione_yago.html):** verificata identica byte-per-byte.
