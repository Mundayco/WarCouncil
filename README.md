# WarCouncil

Gestione desktop dei roster per i raid di WoW Forever (Electron).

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

Le preferenze e i roster sono salvati in `localStorage` sul computer. Non esiste ancora sincronizzazione, backup automatico o importazione da Discord.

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
