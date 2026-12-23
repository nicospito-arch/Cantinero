# Cantinero — la tua cantina personale

Webapp per gestire la cantina di Nicolò: bottiglie, finestre di consumo e apogeo,
degustazioni guidate stile AIS, abbinamenti cibo-vino, wishlist e statistiche.
In italiano, mobile-first, con barra laterale su desktop. Cinque sezioni:
**Oggi** (da aprire ora), **Cantina**, **Degusta**, **Abbinamenti**, **Altro**.

Nasce dalla vecchia app Base44 «Cantina — il tuo sommelier tascabile», ricreata
correggendone i difetti: prezzi mancanti esclusi dai calcoli (niente più «+3444%»),
bottiglie e referenze sempre distinte, finestre di consumo validate, duplicati
uniti. Il seed contiene le **24 referenze / 31 bottiglie** verificate e con valore
riattualizzato il 22 dicembre 2026.

## Architettura

| Pezzo | Scelta | Perché |
|---|---|---|
| Frontend | Vite + React + TypeScript (SPA) | Semplice, veloce, nessun server da mantenere |
| Hosting | Cloudflare Workers (static assets) + Workers Builds da GitHub | Deploy automatico a ogni merge su `main`, come PALCO |
| Database/Auth | Supabase (Postgres, Auth, Storage) via `@supabase/supabase-js` | Login, Row Level Security e foto etichette già pronti |
| Codice | GitHub `nicospito-arch/Cantinero` | PR con ok esplicito prima del merge, come PALCO |

**Perché niente Hyperdrive:** Hyperdrive serve a un Worker per interrogare Postgres
direttamente con credenziali di database. Per un'app personale aggiungerebbe
complessità e aggirerebbe Auth e RLS di Supabase, che sono esattamente il modello
di sicurezza che vogliamo (ogni utente vede solo la sua cantina, gli ospiti
«cantiniere» hanno ruolo viewer/editor). Il client parla con Supabase usando la
**anon key**, che è pubblica per design: la sicurezza sta nelle policy RLS di
[`supabase/schema.sql`](supabase/schema.sql). Un'API Worker si aggiungerà solo se
servirà nascondere un segreto (es. una chiave IA): in quel caso il segreto va in
Cloudflare → Settings → Variables and Secrets, mai nel repo.

Senza variabili Supabase l'app gira in **modalità demo locale** con il seed e
salvataggio su `localStorage`: utile per provarla subito, i dati non si sincronizzano.

## Avvio locale

```bash
npm install
npm run dev        # http://localhost:5173 (demo locale senza .env.local)
npm test           # test su seed, statistiche, maturità, abbinamenti
npm run build      # build di produzione in dist/
```

Per collegare Supabase in locale: copia `.env.example` in `.env.local` e inserisci
URL e anon key del tuo progetto.

## Messa in produzione (passi per Nicolò, una volta sola)

### 1. Supabase — database e login

1. Vai su [supabase.com](https://supabase.com) → **New project** (nome: `cantinero`,
   regione EU, password database da conservare nel tuo gestore password).
2. **SQL Editor** → incolla ed esegui [`supabase/schema.sql`](supabase/schema.sql)
   (tabelle `profiles`, `cellar_guests`, `wines`, `tastings`, `wishlist`, policy RLS,
   bucket Storage `labels` per le foto etichette).
3. **Authentication → Users → Add user**: crea il tuo utente (email + password).
   In alternativa registrati dalla schermata di login dell'app dopo il deploy.
4. **SQL Editor** → esegui [`supabase/seed.sql`](supabase/seed.sql): carica le tue
   24 referenze verificate sul tuo utente. È idempotente: se la cantina ha già
   bottiglie non inserisce nulla. (Se usi un'email diversa da quella nel file,
   correggila prima.)
5. **Project Settings → API**: copia **Project URL** e **anon public key**.
   La `service_role` key non serve e non va mai messa nel frontend o nel repo.
6. Consigliato: **Authentication → Providers → Email**: disattiva «Allow new users
   to sign up» dopo aver creato il tuo account, così nessuno può registrarsi.
7. **Login con Google** (pulsante «Continua con Google»):
   - Google Cloud Console → **APIs & Services → Credentials → Create OAuth client
     ID** (tipo *Web application*). In *Authorized redirect URIs* metti la callback
     Supabase: `https://yvkseplpxeckzyvvurtw.supabase.co/auth/v1/callback`.
   - Supabase → **Authentication → Providers → Google**: abilita il provider e
     incolla Client ID e Client Secret del client OAuth appena creato.
   - Supabase → **Authentication → URL Configuration**: Site URL
     `https://cantinero.nicospito.workers.dev` e stessa URL tra le Redirect URLs
     consentite (aggiungi anche `http://localhost:5173` per lo sviluppo locale).

### 2. Cloudflare — hosting e deploy da GitHub

1. Dashboard Cloudflare → **Workers & Pages → Create → Import a repository** →
   collega GitHub e scegli **`nicospito-arch/Cantinero`**.
2. Impostazioni di build (Workers Builds):
   - **Build command:** `npm run build`
   - **Deploy command:** `npx wrangler deploy` (predefinito)
   - **Root directory:** `/`
   - Branch di produzione: `main`
3. **Settings → Variables and Secrets** (build variables): aggiungi
   - `VITE_SUPABASE_URL` = Project URL Supabase
   - `VITE_SUPABASE_ANON_KEY` = anon public key
   
   Sono variabili pubbliche incorporate nella build; eventuali segreti futuri
   (chiavi IA) vanno come **Secret**, non come variabili `VITE_*`.
4. Salva e fai partire il primo deploy. Da quel momento ogni merge su `main`
   pubblica automaticamente, come PALCO; le PR generano anteprime se attivi
   «Builds for non-production branches».

### 3. Verifica

Apri l'URL `cantinero.<tuo-account>.workers.dev`, accedi con l'utente Supabase e
controlla: 31 bottiglie / 24 referenze, valore circa 451 € sulle 29 valutate,
Albana 2008 segnalata oltre finestra, Mezzetti e Sagrantino «da verificare».

## Struttura

```
src/
  App.tsx          interfaccia (5 sezioni, scheda bottiglia, degustazione AIS)
  lib/types.ts     tipi Wine / Tasting / Wish
  lib/seed.ts      le 24 referenze verificate (demo locale)
  lib/cellar.ts    statistiche, maturità, abbinamenti locali
  lib/store.ts     accesso dati: Supabase oppure demo localStorage
  lib/supabase.ts  client Supabase da variabili VITE_*
supabase/
  schema.sql       tabelle, RLS, ospiti, Storage etichette
  seed.sql         caricamento vini verificati sul tuo utente (idempotente)
  seed-wines.json  stesso seed in JSON
wrangler.jsonc     configurazione Cloudflare Workers (static assets, SPA)
```

## Regole di lavoro

- Niente merge su `main` senza ok esplicito di Nicolò: `main` è produzione.
- Nessun segreto nel repo: solo anon key pubblica nelle variabili di build.
- Prezzi mancanti = sconosciuti, mai zero: i totali dichiarano sempre la copertura.

## Stato evolutivo AIS e Sommelier AI

Ogni bottiglia mostra ovunque il suo **stato evolutivo** con badge colore+icona:
🌱 Giovane, 🛢️ In affinamento, ✅ Pronta, ⭐ In apogeo, 🍂 Matura, 📉 In declino,
⚠️ Oltre finestra, ❔ Da definire. Lo stato deriva da annata e finestra di consumo
(apogeo = tratto centrale-alto, sovrascrivibile con `peak_from`/`peak_to`); la scheda
bottiglia disegna la **curva di maturazione** con il punto «oggi» e indica temperatura
di servizio, decantazione, calice e apertura consigliata. «Oggi» ordina per urgenza
e raggruppa per stato; «Cantina» filtra per stato e ordina per urgenza/valore/annata.

Spunti da Vivino/Oeni adattati a un'app personale senza database esterno: voto
personale per referenza, profilo di gusto dalle proprie degustazioni (aromi, tipologie,
regioni, tasso di riacquisto), abbinamenti con prima scelta del sommelier, statistiche
per stato/tipologia/regione, wishlist, valore con copertura dichiarata. Rating community richiederebbe un database esterno: non incluso.

La **degustazione Sommelier** è un percorso guidato in 5 passi (Preparazione, Vista,
Olfatto con ruota degli aromi per famiglie AIS, Gusto, Finale) con scale AIS a chip,
nessun valore preimpostato, feedback del sommelier a ogni passo e scheda narrativa
generata localmente con regole. Facoltativo: pulsante «Rifinisci con Sommelier AI»,
che chiama `POST /api/sommelier` sul Worker Cloudflare. In produzione usa
**Workers AI** tramite binding `AI` (`@cf/google/gemma-4-26b-a4b-it`), quindi
non serve alcuna chiave da trasferire. Un provider esterno OpenAI-compatibile
(`AI_API_KEY`, opz. `AI_BASE_URL`/`AI_MODEL`) o Meta (`MODEL_API_KEY`) resta
possibile tramite Secret Cloudflare e ha precedenza; senza binding e senza
secret l'API risponde 501 e resta la scheda locale completa.

A ogni passo il wizard mostra **suggerimenti contestuali locali immediati** da
tipologia, vitigni, annata e stato evolutivo: colore e descrittori AIS attesi,
aromi probabili evidenziati sulla ruota, domande guida. Al Finale: confronto
attese/osservato, evoluzione prevista, abbinamento e **voto suggerito motivato**
(l'utente decide sempre). Con Workers AI, `/api/sommelier` (`mode: tasting`)
restituisce feedback reale con scheda narrativa e gli stessi confronti.

## Manutenzione proattiva della cantina

In «Oggi» una card riassume **punteggio salute cantina** e alert; in «Altro» la
sezione **Manutenzione** elenca controlli automatici locali trasparenti, per
priorità alta/media/bassa: bottiglie oltre finestra o in declino, apogeo in
scadenza, finestre mancanti/errate (con finestra suggerita), annata/produttore
da verificare, foto mancanti, duplicati probabili, valore non aggiornato da
oltre 6 mesi, quantità zero, posizioni duplicate/mancanti, degustazioni vecchie
senza intenzione di riacquisto. Ogni alert ha azione rapida (apri scheda, trova
foto, correggi finestra, segna verificata). Il **riepilogo settimanale** è solo
in app: «Registra controllo» salva data e alert visti su questo dispositivo, la
volta dopo mostra quanti alert sono nuovi; nessuna notifica push senza un
servizio dedicato. Facoltativo: «Suggerimenti AI manutenzione» chiama
`/api/sommelier` (`mode: maintenance`) con gli alert; se Workers AI non è
disponibile restano le regole locali.

## Foto bottiglie: ricerca web e scontornamento

Dalla scheda bottiglia, **«Trova foto»** (o «Cambia foto») cerca immagini sul web
tramite il Worker (`GET /api/bottle-photo?q=…`, DuckDuckGo Images con fallback
Bing, nessuna chiave richiesta) e mostra i candidati con titolo e fonte: la foto
corretta la sceglie sempre l'utente, nulla viene salvato in automatico. La foto
scelta viene scaricata tramite proxy Worker (`/api/bottle-photo/image`, solo https
pubblici, max 8 MB) e **scontornata nel browser** con flood-fill dai bordi
(tolleranza regolabile, anteprima prima/dopo su scacchiera, crop al contenuto);
in alternativa si può salvare l'originale. Il PNG va nel bucket privato Supabase
Storage `labels` (`<owner_id>/<wine_id>.png`), `wines.label_path` viene aggiornato
e la foto si legge con signed URL; in demo mode resta come dataURL locale.

Limiti onesti: le fonti immagini gratuite possono cambiare formato o bloccare le
richieste (in quel caso l'errore è esplicito e si riprova); lo scontornamento è
pensato per sfondi chiari/quasi uniformi tipici delle foto prodotto — su sfondi
complessi o bottiglie scure su sfondo scuro può lasciare aloni o mangiare bordi,
per questo ci sono tolleranza e salvataggio originale. Verificare i diritti
d'uso delle immagini trovate: per uso personale in cantina è in genere tollerato,
non ripubblicarle.

## Collaboratori e cantine condivise

In **Altro → Collaboratori** il proprietario invita per email, anche chi non ha
ancora un account, scegliendo **viewer** (sola lettura) o **editor** (aggiunge e
modifica bottiglie, degustazioni e foto; non elimina bottiglie né gestisce
collaboratori). Nessuna email parte in automatico: l'app copia un testo invito
con il link da mandare a mano (WhatsApp, email…). Al primo accesso
dell'invitato con quella stessa email, la RPC `claim_cellar_invites()` converte
l'invito in collaborazione (`cellar_invites` → `cellar_guests`) e la cantina
condivisa compare nel selettore in alto, accanto a «Mia cantina». Dalla lista
si cambiano ruoli, si rimuovono collaboratori e si revocano inviti pendenti.
La sicurezza resta nelle policy RLS: lettura `can_read_cellar`, scrittura
`can_edit_cellar`, eliminazioni solo proprietario.

**Migrazione richiesta:** rieseguire [`supabase/schema.sql`](supabase/schema.sql)
in SQL Editor (idempotente): aggiunge `profiles.email`, tabella `cellar_invites`
con RLS, RPC `claim_cellar_invites()` e grant per `authenticated`. Senza
migrazione l'app continua a funzionare sulla propria cantina e la sezione
Collaboratori segnala la query mancante.

## Alexa: cantina a voce

Skill custom it-IT (`alexa/`, endpoint Worker `POST /api/alexa`): «Alexa, apri
Cantinero», «che bottiglia apro stasera», «cosa apro con la tagliata»,
«aggiungi Barolo 2019», «ho aperto il Moscato» (decrementa, elimina a zero).
Configurazione passo passo in `alexa/README.md`: servono Secret Cloudflare
`SUPABASE_SERVICE_ROLE_KEY`, variabili `SUPABASE_URL`, `ALEXA_OWNER_EMAIL`,
`ALEXA_SKILL_ID`. V1 privata a owner singolo, niente account linking.

## Scansione etichetta AI

In **Cantina** (o dall'header) **«📷 Scansiona etichetta»**: fotocamera
(`capture="environment"`) o galleria, anteprima, ridimensionamento client a
max 1600px JPEG. Il Worker `POST /api/scan-label` invia l'immagine a un
modello vision e restituisce JSON validato (nome, produttore, annata,
tipologia, regione, denominazione, vitigni, alcol, formato, confidenza):
campi illeggibili = `null`, mai inventati. Il form nuova bottiglia si
precompila evidenziando in giallo i campi incerti; l'utente conferma o
corregge prima di salvare. Facoltativo: la foto scansionata viene salvata
come foto bottiglia, con scontornamento opzionale.

**Configurazione IA:** nessuna chiave da impostare in produzione. Il binding
Workers AI `AI` dichiarato in `wrangler.jsonc` chiama
`@cf/google/gemma-4-26b-a4b-it` con immagine data URL e thinking disabilitato.
Solo volendo sostituirlo si possono impostare Secret Cloudflare `AI_API_KEY`
(provider OpenAI-compatibile, opz. `AI_BASE_URL`/`AI_MODEL`) oppure
`MODEL_API_KEY` (Meta Model API), che hanno precedenza sul binding.

Se binding e secret mancano, l'endpoint risponde 501 e la scansione mostra
l'errore in app; aggiunta manuale resta sempre disponibile.

## Aggiungi bottiglie con la voce

In **Cantina** (o dall'header) **«🎙️ Aggiungi con la voce»**: Web Speech API
(`SpeechRecognition`, it-IT) con trascrizione live, poi parser italiano locale
(`src/lib/voice-add.ts`, nessuna rete/IA) che estrae nome, cantina/produttore
(«cantina X», «di X»), annata, quantità anche a parole («due bottiglie»),
tipologia, denominazione nota, formato (magnum, 375 ml), prezzo («pagata 20
euro») e posizione («posto 12»), con confidenza per campo. Esempi: «Aggiungi
Barolo 2019 cantina Fontanafredda due bottiglie», «Metti in cantina Ribolla
Gialla Villa Folini 2023». L'anteprima è modificabile e niente viene salvato
finché non confermi nella scheda bottiglia; se manca il nome, l'app chiede un
chiarimento.

**Limiti browser:** il riconoscimento vocale dipende dal browser (Chrome/Edge
desktop e Android in genere sì, Safari iPhone in genere no) e richiede il
permesso microfono e una connessione per il servizio vocale del browser. Dove
non è supportato, la stessa frase si scrive o incolla nel campo testo e il
parser è identico. Anche Alexa è allineata: «aggiungi due bottiglie di Barolo
2019 cantina Fontanafredda» (slot nome/cantina/annata/quantità).

## PWA: installabile su Android e iPhone

Cantinero è una Progressive Web App: `public/manifest.webmanifest`
(nome Cantinero, `display: standalone`, tema rame `#a05c3f`, fondo avorio
`#f7f4ef`, icone 192/512 + maskable bottiglia/calce in `public/icons/`),
`apple-touch-icon` e meta `apple-mobile-web-app-*` in `index.html`,
service worker `public/sw.js`.

- **Android/Chrome**: pulsante **«Installa app»** (header o Altro → App sul
  telefono) usa `beforeinstallprompt`; in alternativa menu ⋮ → «Installa app».
- **iPhone/iPad**: solo da **Safari** — Condividi → **Aggiungi a Home** →
  Aggiungi. Il pulsante in app mostra le istruzioni passo passo.
- Se già installata (display standalone) il pulsante sparisce e in Altro
  compare «App installata».
- Service worker: shell in cache per consultazione con poca rete,
  navigazioni **network-first** (mai HTML stale con chunk inesistenti),
  asset hashati stale-while-revalidate, `/api/*` **mai** in cache.
  Una nuova versione resta in attesa: banner «Nuova versione disponibile»
  → **Aggiorna** attiva il SW e ricarica in modo controllato; un guard
  ricarica una sola volta se un chunk hashato sparisce dopo un deploy.

## Abbinamenti da foto, menù, descrizione e voce

In **Abbinamenti** il piatto può arrivare da: **descrizione** scritta,
**voce** (Web Speech API it-IT, fallback campo testo), **foto del piatto**
o **foto del menù** (fotocamera/galleria, anteprima, resize client 1600px).

Il Worker `POST /api/pairing` usa lo stesso provider della scansione
etichetta (Workers AI via binding, oppure Secret esterno facoltativo) e
analizza piatto/menù restituendo JSON validato: piatti estratti, ingredienti,
cottura, intensità/grasso/acidità/piccante/dolcezza e il **consiglio
assoluto**. Senza provider risponde 501:
descrizione e voce ricadono sull'**abbinamento locale** trasparente
(regole in `src/lib/pairing.ts`, dichiarato in app), mentre la **foto
richiede l'IA** e l'errore lo dice esplicitamente.

Il risultato mostra sempre **due consigli distinti**:

1. **Da aprire dalla tua cantina** — ranking calcolato localmente
   sull'inventario reale (solo quantità > 0): tipologia, vitigni/
   denominazione, abbinamenti annotati, stato evolutivo e urgenza
   (apogeo/declino premiati, giovane penalizzato), con motivo, servizio
   e 2 alternative. L'IA non inventa bottiglie: descrive solo il piatto.
2. **Consiglio del sommelier, il migliore in assoluto** — denominazione,
   stile, tipo di produttore, annata ideale, fascia di prezzo e motivo,
   anche se non ce l'hai; se coincide con la prima scelta di cantina,
   l'app lo segnala.

Con un menù multiplo il consiglio parte dalla portata principale e i
piatti estratti diventano chip selezionabili per ricalcolare l'abbinamento
sulle altre portate.

## Catalogo vini Cantinero

La scansione e la ricerca testuale interrogano prima il catalogo locale
`wine_catalog` in Supabase (ricerca fuzzy con `pg_trgm`), poi il web se il
catalogo non ha candidati abbastanza affidabili. Ogni bottiglia confermata
dall'utente alimenta il catalogo tramite `learn_wine_catalog`, con conteggio
delle conferme: è il meccanismo con cui Cantinero costruisce nel tempo un
database simile a Oeni, partendo dai vini realmente incontrati.

Installazione/migrazione:

1. Esegui `supabase/schema.sql` in Supabase Dashboard → SQL Editor; se la cantina esiste già, basta `supabase/catalog-schema.sql` (solo catalogo).
2. In Cantinero vai in Altro → Catalogo vini → **Importa catalogo vini**: l'app carica `public/catalog-seed.json` in Supabase a blocchi, senza incollare SQL enormi. In alternativa esegui in ordine `supabase/catalog-seed-1.sql` … `catalog-seed-4.sql` nel SQL Editor.
3. Ricarica Cantinero e prova la ricerca "i crinali primitivo di manduria":
   i candidati con badge "Catalogo" arrivano dal database locale.

Il seed iniziale contiene vini venduti in Italia da
[Open Food Facts](https://world.openfoodfacts.org/): database sotto
[Open Database License (ODbL)](https://opendatacommons.org/licenses/odbl/1-0/),
contenuti sotto Database Contents License e immagini sotto
[CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/).
Attribuzione: © Open Food Facts contributors.

Per rigenerare o allargare il seed (per esempio Francia, Spagna, Germania):

```bash
node scripts/import-openfoodfacts.mjs italy france spain germany
```

poi riesegui i file `supabase/catalog-seed-*.sql` generati. L'import è idempotente e non azzera
le conferme accumulate dagli utenti.
