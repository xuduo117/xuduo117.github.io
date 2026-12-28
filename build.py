#!/usr/bin/env python3
"""Build the site into _site/. Preview: python3 build.py && open _site/index.html"""
import re
import shutil
from datetime import date
from itertools import groupby
from pathlib import Path

import yaml
from jinja2 import Environment, FileSystemLoader, StrictUndefined
from markupsafe import Markup, escape

ROOT = Path(__file__).parent
OUT = ROOT / "_site"


def load(name):
    return yaml.safe_load((ROOT / "data" / name).read_text(encoding="utf-8"))


def bold_me(authors):
    return Markup(re.sub(r"\bXu, D\.", "<strong>Xu, D.</strong>", str(escape(authors))))


def main():
    pubs = load("publications.yml")
    for p in pubs:
        missing = {"year", "title", "authors", "venue"} - p.keys()
        if missing:
            raise SystemExit(f"Publication {p.get('title', '?')!r} is missing: {', '.join(sorted(missing))}")
        p["first"] = p["authors"].startswith("Xu, D.")
        p["url"] = (f"https://doi.org/{p['doi']}" if p.get("doi")
                    else f"https://arxiv.org/abs/{p['arxiv']}" if p.get("arxiv") else p.get("code"))
    pubs.sort(key=lambda p: -p["year"])
    years = [(y, list(g)) for y, g in groupby(pubs, key=lambda p: p["year"])]

    site = load("site.yml")
    if (ROOT / "data" / "unreleased.yml").exists():
        held = load("unreleased.yml") or []
        site["highlights"] = held + site["highlights"]
        print(f"Local preview: includes {len(held)} unreleased highlight(s) that git ignores")

    env = Environment(loader=FileSystemLoader(ROOT / "templates"), autoescape=True,
                      undefined=StrictUndefined, trim_blocks=True, lstrip_blocks=True)
    env.filters["bold_me"] = bold_me
    html = env.get_template("index.html").render(
        site=site, news=load("news.yml"), years=years, updated=date.today())

    shutil.rmtree(OUT, ignore_errors=True)
    shutil.copytree(ROOT / "static", OUT)
    (OUT / "index.html").write_text(html, encoding="utf-8")
    print(f"Built {OUT / 'index.html'} with {len(pubs)} publications")


if __name__ == "__main__":
    main()
