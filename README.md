# Whimp

**Live site:** https://hanataha.github.io/Whimp/

Whimp is one catch-all website for spontaneous one-off pages ("whims"), so a new idea doesn't need a brand-new repository. It is a zero-build static site: plain HTML, CSS, vanilla JavaScript and one JSON catalog.

## What's inside

- **Interactive hub** with live instant search (`/` on desktop), a category dock with counts, tag filters, sorting (Pinned first, Newest, Oldest, A–Z) and three view modes (cards, compact list, visual shelf).
- **Floating menu orb** (thumb-friendly on iPhone, `⌘K` / `Ctrl+K` on desktop) with quick search, category jumps, **Surprise me**, favorites, recently visited and a theme switcher.
- **Preview stage**: tapping a whim opens it in a drawer with favorite, copy link and open-fullscreen buttons. Share links use `#whim=<slug>`.
- **Three themes**: Midnight Ink, Lotus Dusk and Warm Paper (remembered on the device).

### Starter whims

| Whim | Folder |
| --- | --- |
| Lotus Pond Ripples | `items/lotus-pond/` |
| Kanji Radical Families · 部首の庭 | `items/kanji-families/` |
| How Whimp Works | `items/whimp-guide/` |

## Add a new whim (2 steps)

1. Create the page at `items/<slug>/index.html` (for example `items/moon-garden/index.html`).
2. Add one object to the `whims` list in `data/whims.json`:

```json
{
  "slug": "moon-garden",
  "title": "Moon Garden",
  "subtitle": "A tiny garden that only blooms at night.",
  "category": "Play",
  "tags": ["moon", "garden", "calm"],
  "date": "2026-12-27",
  "pinned": false,
  "emoji": "🌙",
  "accent": "#c9b6ff",
  "path": "items/moon-garden/"
}
```

Then commit and push to `main`. GitHub Pages republishes the site automatically.

Only `slug` and `title` are required; `path` defaults to `items/<slug>/`.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000/
```
