# Pinblr

A portable local reference and sketchbook organizer built with Tauri v2, React, TypeScript, Vite, and Rust.

## Features

- **Boards & Sketchbooks**: Organize references into boards and nested sub-boards, with dedicated Sketchbook mode and Private boards/pins.
- **Masonry & Reference Views**: Browse pins in a masonry grid, inspect items in a full-screen reference viewer, or pop out a floating reference window while working.
- **Tagging, Search & Color Filtering**: Tag pins, search across your library, and filter by dominant colors.
- **Multi-Format Media Support**:
  - Images (`png`, `jpg`/`jpeg`, `webp`, `gif`, `bmp`)
  - Vector graphics (`svg`)
  - Documents (`pdf`)
  - Video (`mp4`, `webm` with HTTP range seeking)
  - Art files (e.g. `psd`)
- **Portable Local Storage**: Stores metadata in local SQLite alongside a portable filesystem media directory—no cloud account required.

## Installation
- Windows executables are in [Releases](https://github.com/devwithdave/pinblr/releases)

## Tech Stack

- **Desktop / Backend**: [Tauri v2](https://v2.tauri.app/), Rust (`rusqlite`, `image`, `psd`, `arboard`, `zip`, `sha2`)
- **Frontend**: React 18, TypeScript, Vite, `pdfjs-dist`, `lucide-react`

## Prerequisites

- [Node.js](https://nodejs.org/) (v18+)
- [Rust toolchain](https://www.rust-lang.org/tools/install) and [Tauri v2 system prerequisites](https://v2.tauri.app/start/prerequisites/)

## Getting Started

Install frontend dependencies:

```bash
npm install
```

Run in development mode:

```bash
npm run tauri dev
```

Build the production application:

```bash
npm run tauri build
```

## Project Structure

```text
src/                  # React + TypeScript frontend
  components/         # UI components (Sidebar, MasonryGrid, ReferenceViewer, FloatingReference, SketchbookView)
  styles/             # Theme and styling
  api.ts              # Tauri command bindings
  pdfThumb.ts         # PDF thumbnail generation
  types.ts            # Shared TypeScript types
src-tauri/            # Rust backend & Tauri configuration
  src/
    commands.rs       # Tauri IPC commands
    db.rs             # SQLite database layer
    media.rs          # Media processing & thumbnailing
    storage.rs        # Portable local storage management
    lib.rs            # App setup & custom media protocol handler
```
