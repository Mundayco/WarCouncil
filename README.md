# WarCouncil

WarCouncil è un gestionale desktop per organizzare i roster dei raid di WoW Forever.

## Flusso previsto

1. Mantieni un elenco dei membri della gilda.
2. Registra la sera prima chi è disponibile per il raid.
3. Genera una proposta di roster selezionando tra i membri disponibili secondo le priorità stabilite dalla gilda.
4. Rivedi la proposta, modifica manualmente i partecipanti e conferma il roster.

I dati vengono salvati sul computer. Puoi preparare un roster per ogni data. La proposta ordina i presenti per priorità decrescente e, a parità, per nome. Puoi togliere o aggiungere membri disponibili prima della conferma, entro il numero di posti impostato.

## Avvio locale

Con Node.js 22 o successivo e npm, esegui dalla cartella del progetto:

```sh
npm ci
npm start
```

Esegui `npm run check` per controllare la sintassi del processo principale e del preload.

## Struttura

- `src/main.cjs` crea la finestra e carica l’interfaccia locale.
- `src/preload.cjs` è il punto di estensione per eventuali API esposte all’interfaccia tramite `contextBridge`.
- `src/index.html` e `src/styles.css` definiscono la schermata iniziale.

La finestra usa `contextIsolation: true`, `nodeIntegration: false` e `sandbox: true`. La schermata carica solo risorse locali, con una Content Security Policy restrittiva e con navigazione e nuove finestre bloccate.
