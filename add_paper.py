#!/usr/bin/env python3
"""Keep data/publications.yml current.

  python3 add_paper.py                 list ORCID papers missing from the site
  python3 add_paper.py 10.3847/...     add a paper by DOI
  python3 add_paper.py 2506.08065      add a paper by arXiv number
"""
import json
import re
import sys
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

import yaml

ORCID = "0000-0001-6216-8931"
PUBS = Path(__file__).parent / "data" / "publications.yml"


def get(url):
    req = urllib.request.Request(url, headers={"Accept": "application/json, application/atom+xml"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


def norm(title):
    return re.sub(r"\W+", "", title.lower())


def clean(text):
    return " ".join(re.sub(r"<[^>]+>", "", text).split())


def initials(family, given):
    family = re.sub(r"\s*[\u4e00-\u9fff]+", "", family) or family  # drop appended Chinese characters
    return f"{family}, {given[0]}." if given else family


def from_arxiv(num):
    ns = {"a": "http://www.w3.org/2005/Atom"}
    e = ET.fromstring(get(f"https://export.arxiv.org/api/query?id_list={num}")).find("a:entry", ns)
    if e is None or e.find("a:published", ns) is None:
        raise SystemExit(f"arXiv has no paper {num}")
    names = [a.findtext("a:name", "", ns).rsplit(" ", 1) for a in e.findall("a:author", ns)]
    return {"year": int(e.findtext("a:published", "", ns)[:4]), "title": clean(e.findtext("a:title", "", ns)),
            "authors": ", ".join(initials(n[-1], n[0] if len(n) > 1 else "") for n in names),
            "venue": "arXiv preprint", "arxiv": num}


def from_doi(doi):
    m = json.loads(get("https://api.crossref.org/works/" + urllib.parse.quote(doi)))["message"]
    journal = clean((m.get("container-title") or [m.get("publisher", "")])[0])
    short = {"The Astrophysical Journal": "ApJ", "The Astrophysical Journal Supplement Series": "ApJS",
             "The Astrophysical Journal Letters": "ApJL", "Astronomy & Astrophysics": "A&A",
             "Monthly Notices of the Royal Astronomical Society": "MNRAS"}
    parts = [short.get(journal, journal), m.get("volume"), m.get("article-number") or m.get("page")]
    return {"year": m["issued"]["date-parts"][0][0], "title": clean(m["title"][0]),
            "authors": ", ".join(initials(a.get("family") or a.get("name", ""), a.get("given")) for a in m["author"]),
            "venue": ", ".join(p for p in parts if p), "doi": doi}


def main():
    pubs = yaml.safe_load(PUBS.read_text(encoding="utf-8"))
    ids = {str(p[k]).lower() for p in pubs for k in ("doi", "arxiv") if p.get(k)}
    titles = {norm(p["title"]): p for p in pubs}

    if len(sys.argv) == 1:
        found = 0
        for g in json.loads(get(f"https://pub.orcid.org/v3.0/{ORCID}/works"))["group"]:
            title = g["work-summary"][0]["title"]["title"]["value"]
            ext = [e["external-id-value"] for e in g["external-ids"]["external-id"]
                   if e["external-id-type"] in ("doi", "arxiv")]
            if norm(title) in titles or any(x.lower() in ids for x in ext):
                continue
            found += 1
            print(f"- {title}\n  python3 add_paper.py {ext[0] if ext else '<doi>'}")
        print(f"{found} ORCID paper(s) not on the site")
        return

    arg = re.sub(r"^(https?://(dx\.)?doi\.org/|https?://arxiv\.org/(abs|pdf)/|doi:|arxiv:)", "", sys.argv[1], flags=re.I)
    arg = re.sub(r"^10\.48550/arxiv\.", "", arg, flags=re.I)
    arxiv = re.fullmatch(r"(\d{4}\.\d{4,5})(v\d+)?", arg)
    if (arxiv[1] if arxiv else arg).lower() in ids:
        raise SystemExit("Already on the site.")
    paper = from_arxiv(arxiv[1]) if arxiv else from_doi(arg)
    if norm(paper["title"]) in titles:
        raise SystemExit("A paper with this title is already listed. Edit that entry in data/publications.yml:\n"
                         + "\n".join(f"  {k}: {v}" for k, v in paper.items()))
    lines = [f"  {k}: {json.dumps(v, ensure_ascii=False)}" for k, v in paper.items()]
    lines[0] = "- " + lines[0][2:]
    entry = "\n".join(lines) + "\n\n"
    text = PUBS.read_text(encoding="utf-8")
    at = text.index("- year:")
    PUBS.write_text(text[:at] + entry + text[at:], encoding="utf-8")
    print("Added to data/publications.yml. Check it, and add ml, code or note lines if useful:\n\n" + entry)


if __name__ == "__main__":
    main()
