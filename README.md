# WarCouncil v0.8.2

Gestione desktop dei roster per i raid di WoW Forever (Electron).

## Nuove funzioni v0.5.0

- **Modifica nome** in Membri gilda: il pulsante apre una finestra di modifica. Il nome viene aggiornato in membri, disponibilità, roster, presenze e storico senza perdere i punteggi. I nomi duplicati o vuoti non sono ammessi.
- **Main Spec / Off Spec**: al nuovo membro o modificando uno esistente puoi specificare un secondo ruolo (oppure Nessuna). La Off Spec non può coincidere con il ruolo principale.
- **Composizione intelligente**: prima si cercano Tank e Healer di ruolo principale, rispettando i titolari. Solo in caso di carenza il software utilizza i personaggi con Off Spec Tank o Healer. Nessun personaggio viene selezionato due volte; l'assegnazione Off Spec è indicata sul roster e nello storico.
- **Modifica manuale**: puoi spostare un giocatore in Off Spec fra i Tank o gli Healer, oppure riportarlo nelle riserve, finché il roster non è confermato. La Off Spec DPS rimane informativa e non viene utilizzata automaticamente per completare il ruolo DPS.
- Il salvataggio locale conserva la stessa chiave `warcouncil-rosters-v1` delle versioni precedenti: i vecchi membri senza Off Spec vengono importati con `Nessuna`.


## Rimozione membri (v0.4.1)

- **Membri gilda → Rimuovi** elimina il personaggio dall'anagrafica dopo conferma esplicita, togliendolo da disponibilità e bozze non confermate. I raid conclusi, le presenze storiche e la composizione originaria per ruolo sono mantenuti.
- Se il giocatore figura in un raid **confermato ma non concluso**, la cancellazione è bloccata: riapri prima quel roster.
- **Gestione raid → − Rimuovi** sposta soltanto il personaggio tra le riserve del raid selezionato. **+ Aggiungi** permette di reinserirlo, rispettando la capienza del ruolo. Il giocatore rimane in gilda.

## Navigazione a tre schermate (v0.4.0)

La sidebar apre ora **tre pagine distinte**, senza cambiare la posizione del salvataggio locale:

- **Gestione raid** — data, formato 10/20/40, disponibilità, roster per ruolo, riserve, conferma e presenze effettive. Non mostra più l'anagrafica nella stessa pagina.
- **Membri della gilda** — ricerca, filtri, aggiunta, ruolo, titolari fissi, punti e classifica di priorità dei DPS.
- **Storico** — date, formato, stato dei raid, composizione, partecipanti e presenze effettive; il pulsante **Apri roster** torna alla gestione raid sulla data scelta.

La barra laterale evidenzia sempre la pagina aperta. I dati della v0.3.0 continuano a essere disponibili senza migrazioni (`warcouncil-rosters-v1`).

## Interfaccia Raid Leader

La versione 0.3.0 aveva introdotto un nuovo layout dark fantasy con barra laterale, configurazione del raid, pannelli distinti per Tank/Healer/DPS, ricerca e filtro dei membri, schede Disponibilità e Punteggi, storico dei raid. Il menu predefinito di Electron è disabilitato.

Per creare il roster: apri **Gestione raid**, scegli data e formato, entra nella scheda **Disponibilità**, spunta i personaggi presenti e seleziona **Genera roster**. Dal pannello **Roster raid** puoi spostare manualmente i giocatori tra selezionati e riserve, senza superare i posti del loro ruolo. Conferma il gruppo solo quando la composizione è completa. A raid terminato registra le presenze nella sezione dedicata e concludi la serata per aggiornare i punteggi.

Le schermate **Membri gilda** e **Storico** sono ora pagine autonome accessibili dalla sidebar.

## Funzionamento

1. Registra ogni personaggio e assegnagli un ruolo: **Tank**, **Healer** o **DPS**. Le classi non incidono sulla selezione.
2. Indica quali Tank e Healer sono **titolari fissi**. Fra i titolari, il campo *Precedenza* stabilisce chi entra se i posti sono inferiori al numero dei titolari; le riserve entrano soltanto quando mancano titolari disponibili.
3. Il giorno prima del raid, scegli la data, il formato (10/20/40) e marca i personaggi disponibili.
4. Fai generare il roster. I DPS vengono selezionati per punteggio decrescente; a parità, precede chi ha meno partecipazioni effettive registrate e poi l'ordine alfabetico.
5. Modifica manualmente i partecipanti disponibili prima di confermare. Non puoi confermare un roster incompleto o che non rispetta la composizione richiesta.
6. Dopo il raid, spunta chi ha **effettivamente partecipato**, comprese eventuali riserve. Concludi il raid per applicare la rotazione ai DPS una sola volta.

## Composizione dei raid

| Formato | Tank | Healer | DPS |
| --- | ---: | ---: | ---: |
| 10 | 2 | 2 | 6 |
| 20 | 2 | 4 | 14 |
| 40 | Configurabile | Configurabile | Configurabile |

Il raid da 40 richiede una composizione esplicita, perché non è stata ancora concordata. La somma dei ruoli deve essere 40.

## Punteggi dei DPS

- DPS disponibile ma lasciato fuori dal roster proposto e confermato: **+1 punto** alla conclusione del raid.
- DPS che ha effettivamente partecipato: **−1 punto**.
- DPS non disponibile o confermato ma non presente: nessuna variazione automatica.
- Punteggi mantenuti nell'intervallo **0–999**; valori iniziali pari a 0 e modificabili dagli Officer.
- Tank e Healer fissi **non** partecipano alla rotazione a punti.

Senza configurazione cloud, WarCouncil continua a salvare i roster in `localStorage`. Dalla v0.6.0 è disponibile la sincronizzazione opzionale con Supabase. Non esiste ancora importazione da Discord.

## Requisiti e avvio

Node.js 22+ e npm:

```sh
npm install
npm start
```

Test e sintassi:

```sh
npm test
npm run check
```

## Note di migrazione

I membri già registrati nella versione precedente vengono importati come **DPS**, perché non avevano un ruolo registrato: controlla e correggi i Tank e gli Healer prima di generare nuovi roster. I dati precedenti rimangono nel `localStorage` dell'applicazione.

## Supabase — un unico archivio di roster (v0.6.2)

WarCouncil gestisce **una gilda già esistente in World of Warcraft Forever**. Non crea alcuna gilda nel gioco, e non permette più di creare o selezionare nuove gilde dal client. Il database WarCouncil contiene un solo archivio condiviso per membri, Main Spec, Off Spec, disponibilità, roster, punteggi e storico.

### Prima connessione
1. Il progetto Supabase WarCouncil è predisposto e i dati di connessione pubblici sono già compilati nel client.
2. Il responsabile deve disporre di un account in Supabase → Authentication → Users. Un account già presente è stato associato come titolare dell'archivio durante la migrazione.
3. Dalla sidebar apri **Supabase / Officer** e accedi con email e password. L'app trova l'unico archivio autorizzato senza chiedere un nome gilda.
4. Scegli **Importa dati locali** per trasferire esplicitamente i roster esistenti, oppure **Usa dati cloud** per partire dall'archivio remoto. Nessun dato locale viene importato in automatico.
5. Gli altri Officer devono prima avere un account Supabase Auth. Il responsabile li autorizza dall'app inserendo l'email. Tutti usano lo stesso archivio.

### Sicurezza e sincronizzazione
- Accesso tramite Supabase Auth, autorizzazioni per account salvate nel database e Row Level Security su tutte le tabelle.
- Scrittura tramite RPC condizionata alla revisione corrente, per impedire sovrascritture concorrenti; gli aggiornamenti degli altri Officer vengono controllati periodicamente.
- Le credenziali di login non vengono salvate dall'app. Solo URL e publishable key sono conservate localmente. **Non usare mai service_role o secret key nel client.**
- I vecchi dati `localStorage` vengono mantenuti e l'importazione è esplicita, con conferma se esistono già dati cloud.
- Il database usa internamente la tabella legacy `warcouncil_guilds` come identificatore dell'unico archivio, ma non offre più la RPC `warcouncil_create_guild` e impedisce la presenza di più archivi.

### Migrazioni
La migrazione iniziale è `supabase/migrations/20261220000000_warcouncil.sql`. La migrazione successiva, `supabase/migrations/20261220161500_warcouncil_single_workspace.sql`, crea un archivio singolo collegato all'unico account Auth già presente e rimuove la possibilità di crearne altri. Sul progetto WarCouncil entrambe le migrazioni sono già applicate.

## Importazione calendario Guilds of WoW (v0.8.0 beta)

**Non serve nessun addon in gioco** per leggere gli eventi e gli RSVP che i membri hanno già registrato sul sito Guilds of WoW. Questa integrazione legge le API ufficiali GoW, non il calendario interno di WoW.

1. Sul sito Guilds of WoW, apri la gestione delle API e genera una **API Key standard**. Non serve la Management API Key per gli eventi futuri.
2. Avvia WarCouncil; nella pagina Gestione raid, inserisci la chiave nel campo **API Key GoW** e clicca **Collega API**. La chiave viene cifrata localmente tramite il sistema operativo e non viene inviata a Supabase o caricata sul repository.
3. Accedi all'archivio Supabase e scegli **Usa dati cloud** per partire da zero.
4. Clicca **Sincronizza ora** oppure lascia WarCouncil aperto: il controllo automatico avviene ogni 15 minuti. Una lettura include la lista eventi e fino a quattro dettagli, per rispettare il limite minimo di 6 richieste/minuto previsto dai piani Guilds of WoW.

API utilizzate (Bearer token):
- `https://api.guildsofwow.com/event/list`
- `https://api.guildsofwow.com/event/detail/{refId}`

La sincronizzazione crea/aggiorna bozze di raid non confermate e registra le disponibilità dei personaggi (1 = Attending; 2 = Tentative, non disponibile; 3 = Declined, non disponibile). I membri nuovi diventano **DPS provvisori**, da correggere una volta in Membri. I roster confermati o conclusi non vengono mai sovrascritti. La chiave GoW resta sul PC che esegue il client.

**Limiti:** l'API di Guilds of WoW richiede una chiave e gli eventi devono esistere già nel calendario del sito. Non importa eventi presenti esclusivamente nel calendario interno di WoW se non sono sincronizzati con Guilds of WoW. L'API documenta endpoint e tipi di presenza, ma non pubblica qui un esempio completo del payload JSON; la v0.8.0 è pertanto in beta e la mappatura va verificata sulla prima risposta autenticata. In caso di struttura non riconosciuta l'app segnala l'errore e non modifica i roster.

L'integrazione precedente tramite `WarCouncilCalendar` non è più attiva nell'app. I vecchi file addon restano nel repository a solo scopo storico e non vanno installati per questa funzionalità.

### Gestione limiti API GoW (v0.8.1)

Guilds of WoW applica rate limit per tier (6 richieste/minuto per Tier 1, 30 per Tier 2, 60 per Tier 3 ecc.). La connessione usa soltanto HTTP GET, richieste eventi scaglionate di 12 secondi, e un blocco temporaneo dopo HTTP 429 che rispetta `Retry-After` oppure imposta un minimo di 90 secondi. Le risposte 429 non modificano l'archivio roster; l'app mostra un messaggio leggibile senza rilanciare immediatamente richieste. Se altri programmi condividono la stessa quota API, la limitazione può comunque ripresentarsi.

## Ripartire da zero: eliminazione dei dati locali (v0.8.2)

Il pannello laterale ha un pulsante **Azzera dati locali**. Per motivi di sicurezza il reset è **esplicito**, non avviene automaticamente aggiornando l'app: anche altri Officer potrebbero conservare dati propri. Chiudi la modalità cloud (se attiva), clicca il pulsante e conferma l'eliminazione. La schermata Membri si svuota immediatamente.

Vengono eliminati solo `warcouncil-rosters-v1`, le cache cloud `warcouncil-cloud-cache-*`, le bozze `warcouncil-cloud-pending-*` e i backup locali `warcouncil-backup-*`. Il programma riscrive il solo salvataggio locale come `{\"members\":[],\"raids\":{}}`. Non viene toccato il database remoto, né la configurazione Supabase `warcouncil-cloud-config-v1`, né la API key Guilds of WoW cifrata nel sistema operativo.

Sul progetto Supabase WarCouncil, al momento dell'intervento, l'archivio remoto risultava già vuoto (0 membri, 0 raid). Dopo aver svuotato il locale, accedi a Supabase e seleziona **Usa dati cloud**; non selezionare **Importa dati locali**. Un successivo aggiornamento GoW potrebbe aggiungere nuovamente i personaggi presenti negli eventi futuri: si tratta di una nuova importazione, non di vecchi dati locali.
