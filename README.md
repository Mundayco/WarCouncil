# WarCouncil v0.6.1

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

## Supabase (v0.6.0) — sincronizzazione tra Officer

La v0.6.0 aggiunge la sincronizzazione cloud **opzionale**. WarCouncil resta utilizzabile offline senza login. In modalità cloud conserva i campi esistenti: membri, Main Spec, Off Spec, titolari, priorità DPS, disponibilità, roster e storico.

### Prima configurazione (una sola volta per progetto Supabase)

1. Crea un progetto Supabase (si consiglia un progetto separato) dalla [dashboard Supabase](https://supabase.com/dashboard).
2. Apri **SQL Editor**, copia e avvia tutto il file `supabase/migrations/20261220000000_warcouncil.sql` (crea le tabelle, i criteri RLS e le funzioni RPC).
3. Vai in **Authentication → Users** e crea l'utente proprietario con email e password, confermandone l'indirizzo se richiesto. Per gli altri Officer crea prima i rispettivi utenti Auth.
4. In **Project Settings → API Keys** (oppure nel pannello **Connect** del progetto), recupera la **Project URL** e la **publishable key** (`sb_publishable_...`) o la vecchia `anon` key. **Non utilizzare mai una service_role o secret key nell'app Electron.**
5. Avvia WarCouncil; dalla sidebar fai clic su **Supabase / Officer**. Inserisci URL e chiave pubblica, salva e accedi.
6. Se sei il primo Officer, crea la gilda e selezionala. Se la tua installazione ha già membri e raid locali, premi **Importa dati locali**; altrimenti scegli **Usa dati cloud**. La migrazione **non** parte automaticamente.
7. Per autorizzare altri Officer, crea i loro utenti in Authentication → Users, poi dall'account proprietario usa **Autorizza Officer** con la loro email. Gli Officer entrano con le proprie credenziali e selezionano la stessa gilda.

### Funzionamento e sicurezza

- La password e i token di sessione rimangono in memoria e non vengono salvati su disco. Gli Officer devono effettuare il login a ogni nuovo avvio. In locale si salvano solo URL e **chiave pubblica** del progetto.
- Il database applica **Row Level Security**: ogni Officer autenticato può vedere solamente le gilde alle quali è stato autorizzato. Scritture consentite solo tramite le RPC protette. Nessun segreto di amministrazione è presente nel codice.
- La modifica del roster viene sincronizzata automaticamente dopo un breve intervallo; le modifiche degli altri Officer vengono ricontrollate ogni 12 secondi. È **polling**, non Supabase Realtime WebSocket.
- Ogni salvataggio cloud include la revisione precedentemente letta: se un altro Officer ha modificato gli stessi dati, la scrittura viene rifiutata. L'app mostra un **conflitto**, conserva la copia locale e richiede un intervento esplicito, senza sovrascrivere i dati condivisi.
- La chiave di salvataggio locale originale `warcouncil-rosters-v1` resta invariata. Le copie di ogni gilda cloud sono separate per ID. Le modifiche in sospeso hanno una cache locale separata, recuperabile dalla finestra Supabase.
- Una connessione Internet è necessaria per sincronizzare. Se Supabase non è configurato o non raggiungibile, WarCouncil continua a funzionare con la propria copia locale; gli aggiornamenti non ancora inviati restano segnalati.

### Limiti noti

- L'integrazione richiede l'esecuzione **manuale** della migration SQL sul progetto scelto. Aggiungere solo il codice su GitHub non installa il database remoto.
- Più Officer che modificano contemporaneamente la stessa gilda possono generare conflitti. Per ora il recupero è manuale e non esiste un sistema automatico di merge delle modifiche.
- L'accesso rimane attivo soltanto durante la sessione dell'app. Non esiste un sistema di self-registration: gli utenti vengono creati nella dashboard Supabase, dall'amministratore del progetto.

### Progetto della gilda predisposto (20/12/2026)

Il progetto Supabase WarCouncil (`https://dqdiswzstbfjvsfbqqrg.supabase.co`) è stato creato ed è operativo. Lo schema iniziale, le policy RLS e le funzioni RPC sono state applicate e verificate tramite la migrazione remota `warcouncil_initial_schema`. La URL e una **publishable key** (pubblica, non amministrativa) sono precompilate nel client; la configurazione può essere cambiata dalla finestra Supabase.

**Per completare il primo accesso:** crea un account in Supabase → Authentication → Users, accedi da WarCouncil e crea la gilda; puoi quindi importare esplicitamente i dati dal salvataggio locale. Non sono stati creati utenti o importati roster automaticamente, per evitare di inventare credenziali o sovrascrivere dati.
