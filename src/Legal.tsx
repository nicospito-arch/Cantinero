// Pagine pubbliche Privacy e Termini: accessibili senza login.
// Servono anche per la pubblicazione dell'app OAuth Google (Branding).
export function legalPage(pathname: string): 'privacy' | 'termini' | null {
  const p = pathname.replace(/\/+$/, '')
  if (p === '/privacy') return 'privacy'
  if (p === '/termini') return 'termini'
  return null
}

export function LegalPage({ page }: { page: 'privacy' | 'termini' }) {
  return (
    <main className="legal">
      <p className="legal-brand"><a href="/">Cantinero</a></p>
      {page === 'privacy' ? <Privacy /> : <Termini />}
      <footer className="legal-footer">
        <a href="/privacy">Privacy</a> · <a href="/termini">Termini</a> · <a href="/">Apri Cantinero</a>
      </footer>
    </main>
  )
}

function Privacy() {
  return (
    <>
      <h1>Informativa privacy</h1>
      <p className="muted">Ultimo aggiornamento: 29 dicembre 2026</p>
      <p>
        Cantinero è un'app personale per gestire la propria cantina di vini,
        sviluppata e gestita da Nicolò Spito. Questa pagina spiega quali dati
        tratta e perché.
      </p>
      <h2>Dati dell'account</h2>
      <p>
        Per accedere puoi usare il tuo account Google oppure email e password.
        L'autenticazione è gestita da Supabase Auth: da Google riceviamo solo
        nome, indirizzo email e immagine del profilo, usati per identificare
        il tuo account e la tua cantina. Non riceviamo né conserviamo la tua
        password Google.
      </p>
      <h2>Dati della cantina</h2>
      <p>
        Le bottiglie, le degustazioni, le note, le liste dei desideri e le foto
        delle bottiglie che inserisci sono conservate su Supabase (database e
        storage) e sono visibili solo a te e alle persone che inviti
        esplicitamente come collaboratori della tua cantina.
      </p>
      <h2>Funzioni di intelligenza artificiale</h2>
      <p>
        Quando usi la scansione dell'etichetta, gli abbinamenti da foto di
        piatto o menù, il sommelier o la degustazione guidata, il testo e le
        immagini che invii vengono trasmessi a Cloudflare Workers AI per
        essere analizzati e generare la risposta. Le immagini inviate per
        l'analisi non vengono usate per addestrare modelli né cedute a terzi
        per finalità di marketing.
      </p>
      <h2>Catalogo vini</h2>
      <p>
        Cantinero include un catalogo di vini costruito da dati aperti
        (Open Food Facts). Quando confermi una bottiglia, le sue informazioni
        di base possono arricchire il catalogo condiviso, senza dati personali.
      </p>
      <h2>Cookie e archiviazione locale</h2>
      <p>
        Usiamo solo cookie tecnici e archiviazione locale del browser necessari
        per mantenere la sessione di accesso e le preferenze dell'app.
        Nessun cookie di profilazione o pubblicitario.
      </p>
      <h2>Condivisione e vendita dei dati</h2>
      <p>
        Non vendiamo i tuoi dati e non li cediamo a terzi per marketing.
        I fornitori tecnici che trattano i dati per far funzionare l'app sono
        Supabase (account, database, foto) e Cloudflare (hosting e analisi IA).
      </p>
      <h2>Cancellazione e diritti</h2>
      <p>
        Puoi chiedere in qualsiasi momento la cancellazione del tuo account e
        di tutti i dati della tua cantina scrivendo a{' '}
        <a href="mailto:nicospito@gmail.com">nicospito@gmail.com</a>.
        Provvederemo entro un tempo ragionevole e ti confermeremo l'avvenuta
        cancellazione.
      </p>
      <h2>Contatti</h2>
      <p>
        Per qualsiasi domanda su questa informativa:{' '}
        <a href="mailto:nicospito@gmail.com">nicospito@gmail.com</a>.
      </p>
    </>
  )
}

function Termini() {
  return (
    <>
      <h1>Termini di utilizzo</h1>
      <p className="muted">Ultimo aggiornamento: 29 dicembre 2026</p>
      <p>
        Cantinero è un'app personale e gratuita per gestire la propria cantina
        di vini. Usandola accetti questi termini.
      </p>
      <h2>Uso personale</h2>
      <p>
        L'app è pensata per uso personale e non commerciale. Sei responsabile
        dei dati che inserisci e delle persone che inviti come collaboratori
        della tua cantina.
      </p>
      <h2>Consigli e intelligenza artificiale</h2>
      <p>
        Le informazioni su maturazione, servizio, abbinamenti e degustazione,
        incluse quelle generate dall'intelligenza artificiale, sono indicative
        e possono contenere errori: non sostituiscono il giudizio personale né
        pareri professionali. Verifica sempre etichette, annate e valori prima
        di decisioni di acquisto o vendita.
      </p>
      <h2>Disponibilità</h2>
      <p>
        L'app è fornita «così com'è», senza garanzie di continuità o assenza di
        errori. Possiamo modificare o sospendere funzionalità in qualsiasi
        momento; in caso di chiusura del servizio daremo un preavviso
        ragionevole per esportare i dati.
      </p>
      <h2>Responsabilità</h2>
      <p>
        Nei limiti consentiti dalla legge, chi gestisce Cantinero non è
        responsabile per perdite di dati, decisioni prese sulla base dei
        consigli dell'app o uso improprio da parte degli utenti. Consigliamo
        di conservare una copia delle informazioni importanti.
      </p>
      <h2>Privacy</h2>
      <p>
        Il trattamento dei dati personali è descritto nell'
        <a href="/privacy">informativa privacy</a>.
      </p>
      <h2>Contatti</h2>
      <p>
        Per domande su questi termini:{' '}
        <a href="mailto:nicospito@gmail.com">nicospito@gmail.com</a>.
      </p>
    </>
  )
}
