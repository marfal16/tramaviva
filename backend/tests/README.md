# Test del backend

I test controllano che le parti importanti del sito continuino a funzionare dopo ogni modifica.
Girano **tutti sul tuo computer**: non usano internet, non toccano il database vero, non mandano
email e non creano pagamenti veri su SumUp. Ci mettono una decina di secondi.

## Prima volta (una volta sola)

Da PowerShell, nella cartella `backend`:

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements-test.txt
```

## Lanciare i test

Nella cartella `backend`:

```powershell
.venv\Scripts\python -m pytest
```

Alla fine leggi l'ultima riga:
- solo `passed` (ed eventualmente `xfailed`, un bug noto: vedi sotto): tutto a posto;
- `failed`: qualcosa si è rotto. Sopra c'è il nome del test e la riga che non torna.

Per lanciare un solo file: `.venv\Scripts\python -m pytest tests\test_eventi.py`

## Che cosa controllano

| File | Cosa |
|---|---|
| `test_auth_admin.py` | Tutte le rotte `/api/admin/*` rifiutano chi non ha la password admin; registrazione e login dei soci; token scaduti o falsi; cambio e recupero password; reCAPTCHA |
| `test_eventi.py` | Elenco e dettaglio eventi; prenotazione; lista d'attesa e gruppi divisi; eventi solo soci (anche accompagnatori); conferma admin e conteggio posti; cancellazione dal link; contatti |
| `test_iscrizioni_pagamenti.py` | Iscrizione con PDF ed email; quota da 15 €; prezzo degli eventi calcolato dal server; pagato solo se SumUp conferma; webhook; donazioni con bonifico e con carta |

## Come funzionano

- `conftest.py` prepara tutto: un database finto in memoria (nuovo per ogni test) e versioni finte
  di SumUp e delle email. Le variabili d'ambiente vere vengono ignorate.
- `helpers.py` contiene i dati di prova (una prenotazione, un'iscrizione tipo).

## Bug noti

I test marcati `xfail` descrivono un bug che esiste davvero e non è ancora corretto. Quando lo si
corregge, pytest lo segnala (`XPASS`, che fa fallire la suite): a quel punto basta togliere la riga
`@pytest.mark.xfail` sopra il test.

Al momento nessuno.
