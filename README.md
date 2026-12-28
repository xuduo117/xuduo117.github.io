# Duo Xu's homepage

Every push to `main` rebuilds and publishes the site. You can edit these files directly on github.com.

| To change | Edit |
| --- | --- |
| Publications | `data/publications.yml` |
| News | `data/news.yml` |
| Bio, research highlights, positions, contact | `data/site.yml` |
| CV | replace `static/files/duo-xu-cv.pdf`, keeping the name (LaTeX source in `cv/`, local only) |
| Photo | replace `static/img/portrait.jpg` |
| Layout and styling | `templates/index.html`, `static/style.css` |

## Adding a paper

```
python3 add_paper.py                       # list ORCID papers missing from the site
python3 add_paper.py 10.3847/1538-4357/... # add by DOI
python3 add_paper.py 2506.08065            # add by arXiv number
```

Check the new entry, then commit and push.

## Unpublished work

Highlights in `data/unreleased.yml`, with files in `static/unreleased/`, show up in local builds only.
Git ignores both. Move them to `data/site.yml` and `static/` to publish.

## Preview

```
pip install pyyaml jinja2
python3 build.py && open _site/index.html
```
