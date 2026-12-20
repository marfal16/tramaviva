"""Quale funzione risponde quando più rotte corrispondono allo stesso indirizzo.

FastAPI usa la prima rotta registrata che corrisponde. La cancellazione generica
DELETE /api/admin/{collection}/{doc_id} (routes/eliminazioni.py) deve restare dopo alcune rotte e prima
di altre: questo test fissa il comportamento del sito com'era quando server.py era un file unico.
"""
import pytest
from starlette.routing import Match

import server


def _chi_risponde(method, path):
    scope = {"type": "http", "path": path, "method": method, "root_path": ""}
    for r in server.app.routes:
        if r.matches(scope)[0] == Match.FULL:
            return r.endpoint.__name__
    return None


@pytest.mark.parametrize("path, funzione", [
    # queste hanno la precedenza sulla cancellazione generica
    ("/api/admin/donations/x", "delete_donation"),
    ("/api/admin/event-ideas/x", "delete_event_idea"),
    ("/api/admin/projects/x", "admin_delete_project"),
    ("/api/admin/missions/x", "admin_delete_mission"),
    ("/api/admin/game-reviews/x", "admin_delete_game_review"),
    ("/api/admin/boardgames/x", "admin_delete_local_boardgame"),
    ("/api/admin/movies/x", "admin_delete_movie"),
    ("/api/admin/sentieri/x", "admin_delete_sentiero"),
    # qui risponde la cancellazione generica (le funzioni specifiche, registrate dopo, non vengono usate)
    ("/api/admin/event-signups/x", "admin_delete"),
    ("/api/admin/books/x", "admin_delete"),
    ("/api/admin/reviews/x", "admin_delete"),
    ("/api/admin/proposals/x", "admin_delete"),
    ("/api/admin/films/x", "admin_delete"),
    ("/api/admin/film-proposals/x", "admin_delete"),
    ("/api/admin/film-reviews/x", "admin_delete"),
    ("/api/admin/calendar-events/x", "admin_delete"),
])
def test_cancellazioni_admin_rispondono_come_prima(path, funzione):
    assert _chi_risponde("DELETE", path) == funzione
