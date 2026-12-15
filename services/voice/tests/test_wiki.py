import pytest

from app.config import settings
from app.wiki import WikiMatcher

PAGES = [
    ("fenr", "Fenrowie (Fenr, wilczy lud, wilkołacy). Lud wilków z gór Varkhenu, strzegą przełęczy jak stado."),
    ("grzezawce", "Grzęzawce (Grzęzawiec, błotniki z Vaskarru). Stwory z gorących mokradeł, wciągają ludzi pod maź."),
    ("nareth", "Nareth (port Nareth, wolne miasto). Wolne miasto portowe rządzone przez Radę Dziewięciu Kotwic."),
    ("aldervan", "Aldervan (stolica Valdary). Stolica królestwa, siedziba dworu i Żelaznej Korony."),
]

needs_models = pytest.mark.skipif(not WikiMatcher(settings.wiki_models_dir).available, reason="wiki models not exported (scripts/export_wiki_models.py)")


def test_without_models_nothing_is_found(client, tmp_path):
    matcher = WikiMatcher(tmp_path / "none")
    assert not matcher.available
    assert matcher.match(PAGES, ["Coś chwyta ludzi za nogi na mokradłach."], 2) == []
    r = client.post("/wiki/match", json={"pages": [{"id": i, "text": t} for i, t in PAGES], "lines": ["Coś na mokradłach."], "limit": 2})
    assert r.status_code == 200
    assert r.json()["pages"] == []
    assert client.get("/health").json()["wiki"] == {"available": False, "loaded": False}


def test_wiki_match_validates_the_request(client):
    assert client.post("/wiki/match", json={"pages": [{"id": "", "text": "x"}], "lines": ["a"]}).status_code == 422
    assert client.post("/wiki/match", json={"pages": [], "lines": ["a"] * 13}).status_code == 422


@needs_models
def test_finds_the_page_a_line_means_without_naming_it():
    matcher = WikiMatcher(settings.wiki_models_dir)
    found = matcher.match(PAGES, ["Mówią, że na południowych mokradłach coś chwyta ludzi za nogi i wciąga pod gorącą maź."], 2)
    assert found[0]["id"] == "grzezawce"
    # A line about nothing in the world finds nothing, and the newest line comes first.
    assert matcher.match(PAGES, ["Słońce zachodzi, a gdzieś w oddali szczeka pies."], 2) == []
    both = matcher.match(PAGES, ["Coś chwyta ludzi za nogi na gorących mokradłach.", "Czy ten wilczy lud z gór nas przepuści przez przełęcz?"], 2)
    assert both[0]["id"] == "fenr"
    assert matcher.match(PAGES, ["Tak."], 2) == []
