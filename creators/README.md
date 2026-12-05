# Gratilo Creators Image Staging Directory

This directory is the organized local staging area for creator photos before uploading them through the **Gratilo Admin Console → Creators → Photos** workflow.

> **Important:** This folder is for local image preparation and organization only. It is **not** a database or production image host. Every image served in production must be uploaded through the Gratilo Admin Console so it is persisted in **Supabase Storage** (`creator-images` bucket) and linked to the creator record in PostgreSQL.

## Folder Structure

There are **21** creator folders arranged alphabetically:

- `Alexa/images/`
- `Amber/images/`
- `Angela/images/`
- `Angelina/images/`
- `Angelina Thai/images/`
- `Ashley/images/`
- `Camilla/images/`
- `Daisy Smith/images/`
- `Daniela Voz/images/`
- `Hailey/images/`
- `Haley Monroe/images/`
- `Jasmine/images/`
- `Lara/images/`
- `Leia/images/`
- `Monica/images/`
- `Noki/images/`
- `NYX/images/`
- `Sierra/images/`
- `Silver Siren/images/`
- `Sophia/images/`
- `Sophie/images/`

*(Note: `Hailey` and `Haley Monroe` are intentionally kept separate.)*

## How to Add Images

1. Open the creator's folder (for example, `creators/Alexa/images/`).
2. Place **1 main profile picture** and **2–3 additional gallery pictures** (maximum **5 images total** per creator in Gratilo).
3. Follow this naming convention:
   - `profile.webp` (or `.jpg` / `.png`) — main profile photo
   - `gallery-01.webp` (or `.jpg` / `.png`) — first gallery photo
   - `gallery-02.webp` — second gallery photo
   - `gallery-03.webp` — third gallery photo
4. **Supported formats:** JPEG (`.jpg`, `.jpeg`), PNG (`.png`), and WebP (`.webp`).
5. **File size:** Keep each file under **5 MB** (recommended: optimized WebP/JPEG at 1200–1600 px on the longest side, while keeping a master backup of your original unedited photos elsewhere so optimization never destroys source assets).

## Already Organized Assets

- `Sierra/images/profile.jpg` (copied from `src/assets/images/sierra_primary_1795304830092.jpg`, original preserved)
- `Sierra/images/gallery-01.jpg` (copied from `src/assets/images/sierra_gallery_2_1795304829126.jpg`, original preserved)

> Existing demonstration assets for `Sarah` and `Amara` remain untouched in `src/assets/images/` until historical payment review / creator migration is complete.
