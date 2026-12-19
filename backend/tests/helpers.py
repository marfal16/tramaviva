"""Dati di prova e piccole utilità condivise dai test."""
import asyncio


def run(coro):
    """Esegue una funzione async del database finto da un test normale."""
    return asyncio.new_event_loop().run_until_complete(coro)


def signup_payload(event, **overrides):
    data = {
        "event_id": event["id"],
        "event_title": event["title"],
        "name": "Mario Rossi",
        "email": "mario@example.com",
        "phone": "3331234567",
        "num_persone": 1,
        "ospiti": [],
        "privacy_accepted": True,
    }
    data.update(overrides)
    return data


def registration_payload(**overrides):
    data = {
        "first_name": "Giulia",
        "last_name": "Bianchi",
        "email": "giulia@example.com",
        "phone": "3330000000",
        "data_nascita": "1990-05-01",
        "luogo_nascita": "Milano",
        "codice_fiscale": "BNCGLI90E41F205X",
        "documento_tipo": "Carta d'identità",
        "documento_numero": "CA00000AA",
        "indirizzo": "Via Roma 1",
        "comune": "Milano",
        "provincia": "MI",
        "cap": "20100",
        "cellulare": "3330000000",
        "consenso_comunicazioni": True,
        "consenso_pubblico": False,
        "consenso_telefono": False,
        "consenso_chat": False,
        "consenso_privacy": True,
        "consenso_dati": True,
        "dichiarazione_accettata": True,
        "metodo_pagamento": "sumup",
    }
    data.update(overrides)
    return data
