# WarCouncil v0.13.0

Gestionale desktop (Electron) dei roster raid per una gilda di WoW Forever: disponibilità, composizione per ruolo, rotazione dei DPS a punti, presenze e storico. Gli eventi e gli RSVP arrivano da **Guilds of WoW**, e il roster si può condividere fra gli Officer tramite **Supabase**.

## Avvio

Servono Node.js 22+ e npm.

```sh
npm install
npm start        # avvia l'app
npm test         # test automatici (node:test)
npm run check    # controllo sintassi di tutti i sorgenti
```

## Come si usa

### Gestione raid
1. **Prossimi raid** elenca i raid futuri (importati da GoW o creati a mano) e quelli confermati ma non ancora conclusi. Clicca un raid per aprirlo, oppure scegli una data nel campo **Data del raid**.
2. Scegli il **formato** (10/20/40). Per il raid da 40 la composizione va indicata a mano e la somma deve essere 40. Per gli eventi GoW il formato si ricava dal titolo (es. "Onyxia 40"); in mancanza vale 20.
3. Nella scheda **Disponibilità** spunta chi c'è. Gli eventi GoW la compilano in automatico: è disponibile solo chi ha risposto «Attending», mentre chi ha risposto «Tentative» compare con il badge FORSE.
4. **Genera roster**: prima i Tank e gli Healer di main spec (i titolari fissi prima, in ordine di precedenza), poi le Off Spec solo se mancano; i DPS vengono scelti uno alla volta per punti decrescenti; a parità di punti entra prima la classe meno presente nel roster (contando anche Tank e Healer già scelti), poi chi ha raidato meno di recente (chi non ha mai raidato per primo), poi chi ha meno presenze totali, poi il nome. Le riserve DPS e la classifica «Priorità DPS» seguono lo stesso ordine, senza il criterio di classe, e mostrano la data dell'ultimo raid. Con **+ Aggiungi** e **− Rimuovi** puoi correggere la proposta rispettando i posti di ogni ruolo.
5. **Conferma roster** quando la composizione è valida. Dopo il raid spunta le **presenze effettive** e **concludi il raid**: i punti DPS vengono aggiornati una sola volta.

| Formato | Tank | Healer | DPS |
| --- | ---: | ---: | ---: |
| 10 | 2 | 2 | 6 |
| 20 | 2 | 4 | 14 |
| 40 | a scelta | a scelta | a scelta |

### Punteggi DPS
- DPS disponibile ma escluso dal roster confermato: **+1**.
- DPS che ha effettivamente partecipato: **−1**.
- Nessuna variazione automatica per chi non era disponibile o per chi era confermato ma assente. I punti restano fra 0 e 999.
- Tank e Healer titolari non partecipano alla rotazione: per loro il numero indica la precedenza fra titolari.

### Membri gilda
Aggiungi i personaggi con Main Spec, Off Spec facoltativa (diversa dalla Main) e titolarità. **Modifica** rinomina il personaggio ovunque, storico compreso; il vecchio nome viene ricordato come alias, così GoW continua a riconoscerlo. **Rimuovi** lo elimina dalla gilda ma conserva i raid conclusi; se è in un raid confermato e non concluso, prima va riaperto quel roster. I personaggi creati da GoW hanno il badge **DA VERIFICARE**: correggi il ruolo, oppure clicca il badge per confermare quello attuale. Il filtro «Da verificare (GoW)» li elenca tutti.

### Storico
Elenca tutti i raid (bozze, confermati e conclusi) con roster, presenze effettive e variazioni dei punti. **Apri roster** riporta al raid.

## Guilds of WoW

Dalla sidebar apri **Guilds of WoW**, incolla una **API Key standard** e scegli **Collega API**. La chiave viene cifrata dal sistema operativo (`safeStorage`) sul PC e non arriva mai a Supabase né al repository.

- La sincronizzazione parte all'avvio e poi ogni 15 minuti; puoi anche usare **Sincronizza ora** (al massimo una volta al minuto).
- Il **roster della gilda** viene letto alla prima sincronizzazione e poi al massimo una volta all'ora (una sola richiesta). I personaggi di livello 60 vengono aggiunti con il ruolo della spec attiva su GoW (Tank, Healer, altrimenti DPS). I membri già verificati non vengono toccati; quelli «Da verificare» prendono il ruolo indicato da GoW. Chi lascia la gilda non viene rimosso in automatico.
- Ogni ciclo legge la lista eventi e fino a 4 dettagli, con 12 s fra una richiesta e l'altra, per rispettare il limite di 6 richieste al minuto del tier più basso. Dopo un HTTP 429 l'app aspetta quanto indicato da `Retry-After`, e comunque almeno 90 s.
- Gli orari con fuso (UTC) vengono convertiti nella data locale: un raid alle 00:30 italiane non finisce nel giorno prima.
- Nomi con maiuscole diverse o con il realm (`Nome-Realm`) vengono associati al personaggio esistente.
- I raid confermati o conclusi non vengono mai modificati. Se più eventi cadono nella stessa data, vengono ignorati. Una bozza resta valida se cambia solo un RSVP che non tocca i disponibili.
- L'importazione avviene solo con l'archivio Supabase collegato. Se due Officer importano nello stesso momento, chi arriva secondo ricarica il cloud e ripete l'importazione da solo, senza conflitti da risolvere a mano.

API usate (Bearer token): `GET https://api.guildsofwow.com/roster/list`, `GET https://api.guildsofwow.com/event/list` e `GET https://api.guildsofwow.com/event/detail/{refId}`.

## Supabase (Officer)

Un unico archivio condiviso (snapshot JSON con revisione) protetto da Supabase Auth e Row Level Security. Il progetto WarCouncil è già preconfigurato nel client; le impostazioni tecniche sono nella sezione a scomparsa della finestra **Supabase**.

1. L'account Officer va creato in Supabase → Authentication → Users. Il responsabile autorizza gli altri Officer dall'app, indicando la loro email.
2. Supabase è l'unico archivio: non esiste una modalità locale. Accedi una volta dalla sidebar → **Supabase**; l'app ricorda l'accesso e a ogni avvio si ricollega da sola. Se la sessione scade (o premi **Esci**) la finestra di accesso si apre all'avvio.
3. Le modifiche si salvano da sole. Ogni salvataggio controlla la revisione (RPC `warcouncil_save_snapshot`), quindi le modifiche concorrenti non si sovrascrivono: in caso di conflitto su modifiche manuali usa **Rileggi cloud**, e la tua copia finisce in un backup locale.
4. Le modifiche non ancora inviate (connessione assente, app chiusa) restano sul PC e vengono reinviate al prossimo accesso. Se nel frattempo un altro Officer ha salvato, finiscono in un backup locale e si usa la versione cloud.
5. Nel client vanno solo URL e publishable key, **mai** la `service_role` o la secret key. La password non viene salvata: si conserva solo il refresh token di Supabase, cifrato con `safeStorage` in `supabase-session.json` nella cartella dati dell'app.

Migrazioni in `supabase/migrations/` (già applicate al progetto WarCouncil). La seconda presuppone un solo utente Auth esistente: su un progetto nuovo crea prima l'account del responsabile.

## Struttura del codice

| File | Ruolo |
| --- | --- |
| `src/main.cjs`, `src/preload.cjs` | Processo principale Electron (sandbox, navigazione bloccata) e bridge IPC |
| `src/gow-bridge.cjs`, `src/gow-api.cjs` | Client Guilds of WoW nel processo principale: chiave cifrata, rate limit, parsing |
| `src/selection.js` | Motore di selezione puro: assegnazione Tank/Healer con min-cost flow, DPS a punti, validazione, punteggi |
| `src/calendar-import.js` | Merge puro degli eventi GoW nell'archivio |
| `src/member-management.js` | Rinomina (con alias) e rimozione dei membri, rispettando lo storico |
| `src/cloud-api.js`, `src/cloud-ui.js` | Client REST Supabase e sincronizzazione con concorrenza ottimistica |
| `src/roster.js` | Stato, persistenza e rendering delle tre viste |
| `src/gow-ui.js` | Finestra GoW e importazione |
| `src/session-store.cjs` | Accesso Supabase ricordato (token cifrato con `safeStorage`) |
| `test/` | Test `node:test`: logica pura e coerenza fra HTML e script |

## Novità v0.13.0

- **Algoritmo DPS:** i punti restano il primo criterio; a parità di punti entra la classe meno presente nel roster (contando anche Tank e Healer), poi chi ha raidato meno di recente (chi non ha mai raidato per primo). Riserve DPS e classifica seguono lo stesso ordine; la classifica mostra raid totali e data dell'ultimo raid.

## Novità v0.12.0

- **Tema Orda:** nuova grafica in nero caldo, cuoio, bronzo e rosso Orda; angoli squadrati e superfici piatte, titoli in Palatino, icone disegnate al posto dei simboli Unicode.
- **Card per classe:** le card dei giocatori (roster, disponibilità, presenze, membri) sono colorate con i colori di classe ufficiali Blizzard; il colore inviato da GoW si usa solo per classi sconosciute. Classe e colore arrivano dal roster GoW.

## Novità v0.11.0

- **Solo Supabase:** rimossi la modalità locale, «Importa dati locali», «Ripristina bozza locale» e «Azzera dati locali». Dopo l'accesso l'archivio cloud si apre subito.
- **Accesso ricordato:** non serve più ricollegarsi a ogni avvio; il refresh token viene salvato cifrato e la sessione si riprende da sola.
- **Item level:** l'ilvl medio equipaggiato letto da Guilds of WoW compare accanto al nome nella pagina Membri e nel roster del raid; si aggiorna a ogni lettura del roster, anche per i membri già verificati.

## Novità v0.10.0

- **Roster da Guilds of WoW:** tutti i personaggi di livello 60 della gilda vengono importati da `GET /roster/list` con il ruolo della spec attiva (una richiesta, al massimo una volta all'ora). I membri già verificati restano invariati; quelli «Da verificare» prendono il ruolo GoW.

## Novità v0.9.0

- **Correzioni GoW:** nomi con maiuscole diverse o con il realm non creano più doppioni e non vengono persi dai disponibili; la data degli eventi in UTC viene convertita nell'ora locale; il limite di iscritti per evento è uniforme (300); una bozza non viene azzerata se gli RSVP cambiano senza toccare i disponibili; il formato del raid viene ricavato dal titolo.
- **Correzioni roster:** con le Off Spec, «+ Aggiungi» conta i posti per ruolo assegnato; visitare una data non crea più raid vuoti nell'archivio; le presenze mostrano il ruolo effettivamente ricoperto.
- **Sincronizzazione:** i conflitti causati solo da importazioni automatiche si risolvono da soli; lo stato della connessione è sempre visibile nella sidebar.
- **Interfaccia:** nuova barra «Prossimi raid», header compatto, finestre separate per GoW e Supabase, notifiche non bloccanti al posto degli alert, membri «Da verificare», «Seleziona tutti» nella scheda Disponibilità, storico con evento, orario e variazioni dei punti, CSS riscritto da zero.
- **Pulizia:** rimossi l'addon `WarCouncilCalendar` e il vecchio bridge SavedVariables, non più usati. `npm run check` controlla tutti i sorgenti in automatico.
