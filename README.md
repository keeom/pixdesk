# KeeFrame

![Node](https://img.shields.io/badge/node-20%2B-339933?style=flat-square&logo=node.js&logoColor=white)
![React](https://img.shields.io/badge/react-19-61dafb?style=flat-square&logo=react&logoColor=black)
![Docker](https://img.shields.io/badge/docker-ready-2496ed?style=flat-square&logo=docker&logoColor=white)
![License](https://img.shields.io/badge/license-GPL--3.0-blue?style=flat-square)

> Part of an open-source toolkit for **streamers, video editors, and content creators** — built to simplify workflows, automate repetitive tasks, and make content creation easier.

**KeeFrame** is a local web app for creator media tasks: create short videos and thumbnails (16:9 or 9:16) in one Canva-style editor, with text, elements, music and background removal. Files stay on your computer. It can also run as a private website with accounts: see [Accounts](#accounts).

**Powered by [KeeOm](https://github.com/keeom).**

## Template credit

The dashboard UI is based on **Mosaic Lite** by [Cruip](https://cruip.com/).

- Template repository: [https://github.com/cruip/tailwind-dashboard-template](https://github.com/cruip/tailwind-dashboard-template)
- Mosaic Lite is released under the GPL. KeeFrame inherits that license for the derived UI.

Please keep this attribution when you fork or redistribute KeeFrame.

## Features

- **Projects**: the home page lists your work with a thumbnail. Everything is saved automatically in the browser (IndexedDB), media included, so clearing the browser data deletes it
- **Video**: page timeline with clips, images and blank pages, trimming, music layer, and MP4 export
- **Thumbnail**: the same editor for a single image, exported as PNG or JPG
- **Copy and paste**: paste images from other apps (Ctrl/Cmd+V); copy or duplicate (Ctrl/Cmd+D) images, text, elements and whole pages, also from the right-click menu
- **Select several items**: draw a rectangle on or around the page, Shift+click or Ctrl/Cmd+A, then move, resize, copy or delete them together
- **Timeline**: pages with a preview, and a bar for each item to change when it shows. Items that follow one another share a row
- **Undo and redo** (Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z): the last 100 steps, until the project is closed
- **Guides**: moving something lines it up with the page and the other items. Hold Ctrl/Cmd to move freely
- **Page background**: a color or an image, filling the page or shown whole
- **Download**: MP4, PNG (optionally with a transparent background) or JPG, of all pages or only some. Several images come in a ZIP
- **Remove background** from any image placed on a page, and restore it later. Runs in the browser with `@imgly/background-removal` (no API key; the first use downloads the model, about 100 MB)
- **Text**: ready-made styles, 16 fonts, color, gradient, outline, shadow, background, spacing, and timing on the page
- **Elements**: searchable shapes, blobs, icons, flags, logos and emoji (Spanish or English), bundled for offline use — see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)
- **Clipdesk handoff**: import downloaded clips into the video editor (`CLIPDESK_URL`, default `http://127.0.0.1:8765`)
- **Accounts** (optional): invite-only sign-in with social networks through `leviatan-auth`
- Docker-ready

## Requirements

- **Node.js 20+**, or
- **Docker**

## Quick start (local)

```bash
cd keeframe
npm install
npm run dev
```

- UI: [http://127.0.0.1:5173](http://127.0.0.1:5173)
- API: [http://127.0.0.1:8787](http://127.0.0.1:8787)

### Clipdesk → KeeFrame

1. Run Clipdesk (`./web` → :8765) and KeeFrame (`npm run dev`)
2. Download a video in Clipdesk
3. Click **Abrir en KeeFrame** (or, in a KeeFrame video project, **Media → Your Clipdesk downloads**)

Optional: `CLIPDESK_URL=http://127.0.0.1:8765` for the KeeFrame server, `KEEAKSHA_URL=http://127.0.0.1:5173` for Clipdesk.

### Accounts

Without configuration KeeFrame runs in **local mode**: one person, no sign-in, and the server only listens on your computer.

Set `KEEAKSHA_AUTH_SECRET` to require an account. Then everyone needs an invite, each person sees only their own projects and videos, Clipdesk is turned off, and exports have limits.

| Variable | Default | Meaning |
|---|---|---|
| `KEEAKSHA_AUTH_SECRET` | none | Same value as in `leviatan-auth` |
| `LEVIATAN_AUTH_URL` | `http://127.0.0.1:8790` | Address of `leviatan-auth`. HTTPS in production |
| `KEEAKSHA_URL` | `http://127.0.0.1:5173` | Public address of this app. HTTPS in production |
| `TRUST_PROXY` | `false` | `true` only behind your own reverse proxy |
| `EXPORT_CONCURRENCY` | `1` | Videos made at the same time |
| `MAX_EXPORT_BYTES` | 1 GB | Files of one export, with accounts |
| `MAX_EXPORT_SECONDS` | `1800` | Length of one video, with accounts |

To try it, start `leviatan-auth` (`docker compose up` in its folder) and run:

```bash
KEEAKSHA_AUTH_SECRET=local-only-secret npm run dev
```

With accounts, exporting a video uploads its files to the server. They are deleted when the export ends, and the video after 24 hours. Projects stay in the browser of each person.

Server tests: `npm test -w server`.

## Quick start (Docker)

```bash
docker compose up --build -d
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Exports land in `./exports`.

```bash
docker compose logs -f
docker compose down
```

## Project layout

```text
keeframe/
├── web/       # React + Vite UI (Mosaic Lite)
├── server/    # Fastify API: accounts, exports with sharp and ffmpeg
├── exports/   # saved images (gitignored)
└── README.md
```

## License

GPL-3.0-or-later (required by Mosaic Lite derivative use). See the [Cruip template terms](https://github.com/cruip/tailwind-dashboard-template).
