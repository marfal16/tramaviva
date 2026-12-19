"""Richiesta di tesseramento online (modulo d'iscrizione con PDF)."""
from fastapi import APIRouter, HTTPException, Depends
from pdf_service import PDFService
from email_service import EmailService
from schemas import Registration, RegistrationCreate
from core import db, logger, verify_recaptcha

router = APIRouter(prefix="/api")


@router.post("/registrations/create", dependencies=[Depends(verify_recaptcha("membership_register"))])
async def create_registration(payload: RegistrationCreate):
    if payload.consenso_privacy is not True or payload.consenso_dati is not True:
        raise HTTPException(status_code=400, detail="Per procedere devi accettare l'informativa sulla privacy e il trattamento dei dati.")
    try:
        registration_data = payload.model_dump()
        
        # FISSAATO: Ora richiamiamo correttamente il PDFService compilando il file
        pdf_base64 = PDFService.generate_pdf_from_registration(registration_data)
        
        registration = Registration(
            **registration_data,
            pdf_base64=pdf_base64,
            status="pending"
        )
        
        doc = registration.model_dump()
        doc["created_at"] = doc["created_at"].isoformat()
        result = await db.registrations.insert_one(doc)
        logger.info(f"Registrazione creata con successo con PDF: {registration.id}")

        try:
            email_svc = EmailService()
            await email_svc.send_registration_confirmation(
                email=registration.email,
                first_name=registration.first_name,
                registration_id=registration.id,
            )
        except Exception as e:
            logger.warning(f"Email conferma iscrizione non inviata: {e}")

        try:
            email_svc = EmailService()
            await email_svc.send_admin_notification(
                subject="Nuova richiesta iscrizione",
                info={
                    "Nome": f"{registration.first_name} {registration.last_name}",
                    "Email": registration.email,
                    "Telefono": registration.phone or "—",
                    "Pagamento": registration.metodo_pagamento or "—",
                },
            )
        except Exception as e:
            logger.warning(f"Notifica admin iscrizione non inviata: {e}")

        return {
            "registration_id": registration.id,
            "status": "pending",
            "message": "Iscrizione salvata. Procedi al pagamento."
        }
    except Exception as e:
        logger.error(f"Errore nella creazione della registrazione: {e}")
        raise HTTPException(status_code=400, detail=str(e))
