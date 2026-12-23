# Skill Alexa Cantinero (it-IT)

Chiedi ad Alexa quale bottiglia aprire, aggiungi una bottiglia o segna «aperta»:
l'endpoint è il Worker Cloudflare di Cantinero, `POST /api/alexa`.

Esempi: «Alexa, apri Cantinero» · «che bottiglia apro stasera» · «cosa apro con
la tagliata» · «aggiungi Barolo 2019» · «aggiungi due bottiglie di Barolo 2019 cantina Fontanafredda» · «ho aperto il Moscato» · «aperta la Ribolla».

## Configurazione (una volta sola)

1. **Cloudflare** → Worker `cantinero` → Settings → Variables and Secrets, aggiungi:
   - `SUPABASE_URL` = `https://yvkseplpxeckzyvvurtw.supabase.co` (variabile)
   - `SUPABASE_SERVICE_ROLE_KEY` = service role key da Supabase → Settings → API (**Secret**, mai nel repo)
   - `ALEXA_OWNER_EMAIL` = email del proprietario della cantina (variabile)
   - `ALEXA_SKILL_ID` = ID skill Amazon `amzn1.ask.skill.…` (variabile, dopo il passo 2)
2. **Amazon Developer Console** (developer.amazon.com/alexa) → Create Skill →
   nome «Cantinero», locale Italiano (IT), modello Custom, hosting **Provision your own**.
3. **Interaction Model**: incolla `interactionModels/custom/it-IT.json` in
   Build → JSON Editor, poi **Save Model** e **Build Model**.
4. **Endpoint**: Build → Endpoint → HTTPS →
   `https://cantinero.nicospito.workers.dev/api/alexa`, certificato
   «My development endpoint is a sub-domain of a domain that has a wildcard certificate».
5. Copia lo **Skill ID** (Build → Endpoint o la dashboard) in `ALEXA_SKILL_ID` su Cloudflare.
6. **Test**: scheda Test della console (o Echo con lo stesso account Amazon):
   «Alexa, apri Cantinero», poi le frasi sopra.

## Limiti v1 (dichiarati)

- **Owner singolo**: la skill agisce sulla cantina di `ALEXA_OWNER_EMAIL`;
  niente account linking multiutente. Skill privata/in sviluppo, non pubblicata.
- La service role key bypassa RLS: vive solo come Secret Cloudflare; la
  verifica `ALEXA_SKILL_ID` + timestamp Alexa è la barriera dell'endpoint.
  Non condividere l'endpoint come API pubblica.
- «Aggiungi» crea una scheda minima (quantità 1): tipologia, finestra e foto
  si completano in app. «Aperta» decrementa la quantità ed elimina la riga a zero.
- Il nome bottiglia è riconosciuto con match fuzzy su nome/produttore/
  denominazione/vitigni: «aperta la Ribolla» trova Ribolla Gialla.
