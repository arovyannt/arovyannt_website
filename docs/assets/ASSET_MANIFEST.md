# Asset Manifest

Last updated: Milestone 04 (29 December 2026)

> Authoritative source assets reside outside the repository at `/Users/shashankgupta/Downloads/@Arovyannt_Pvt_Ltd/Arovyannt/AntiGravity_assets`.
> Do **not** modify, crop, recolour, regenerate, or overwrite original artwork. Revalidate SHA-256 checksums before final production launch.

## Authoritative Raw Artwork & References

| Asset                                       | Directory               | Format / Dimensions             |  Aspect |     Bytes | Alpha / Color               | SHA-256                                                            | Status                                                                                              |
| ------------------------------------------- | ----------------------- | ------------------------------- | ------: | --------: | --------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `Arovyannt_Banner_Branding_transparent.png` | `02_Branding/`          | PNG `2986×1280`                 | 2.333:1 | 4,049,650 | RGBA (8-bit)                | `6f172d609b2132b2267a08442506b17fd295a66c3310aed23da7ce2b8cdc3cfd` | Clean; `caBX` chunk present. Not used directly inside Hero V4.                                      |
| `Arovyannt_Logo_Symbol_transparent.png`     | `02_Branding/`          | PNG `2048×2048`                 | 1.000:1 |   371,137 | Indexed (`type 3`) + `tRNS` | `f2c1c7984a80e65990246fdd65e7e330d21306c17e3f7d20b2e2c4091dcc990a` | **Watermark still present (E2).** Integrated per Q1; replace later without architectural change.    |
| `Arovyannt_NameOnly_transparent.png`        | `02_Branding/`          | PNG `2400×300`                  | 8.000:1 |   526,104 | RGBA (8-bit)                | `a717068baafc519cdc6ec37ffe5d0accfcf21ddf0871fc7fc8d941c09d76e6cd` | **Updated 27 Dec 2026.** Clean standalone wordmark with custom V–Y; `caBX` removed.                 |
| `Arovyannt_Glowing_Logo.png`                | `02_Branding/`          | PNG `1904×1645`                 | 1.157:1 | 3,919,295 | RGBA (alpha)                | `63c843dc99e4f8a1f2131ccfea201f53042e22b34ab63a5205f09796cc6cea80` | **Updated & trimmed 29 Dec 2026.** Authoritative static glowing emblem for Admin (`04-S03`).        |
| `arovyannt-master-hero-v4.html`             | `03_Hero/`              | HTML (6 lines, nested `srcdoc`) |       — |   968,389 | 3 unique alpha WebP embeds  | `f8ae9f56402e60c8a2eb5c70287ee07399b4cd62086707566186f8285681f478` | Frozen reference. Untouched.                                                                        |
| `01_Rajeev_Gupta.png`                       | `04_Design_References/` | PNG `692×596`                   | 1.161:1 |   288,422 | RGBA (8-bit)                | `9d4b2358cb53e9565664cc602a8c944b280425a38db94249a2dff1d10eaf533c` | Clean cutout; reserved for M08.                                                                     |
| `02_Shashank_Gupta.png`                     | `04_Design_References/` | PNG `800×800`                   | 1.000:1 |   682,913 | RGBA (8-bit)                | `8afce96bdb230f080e128662aab256c53fb6398752b04735edd9a10e992f3c47` | **Updated 27 Dec 2026 — watermark removed.** Clean cutout; reserved for M08.                        |
| `03_Aditi_Das.png`                          | `04_Design_References/` | PNG `608×594`                   | 1.024:1 |   416,760 | RGBA (8-bit)                | `c59298b0ace8b19a8c586241c7836ae2cadc8de1ddf236d6d7d399487201f07a` | Clean cutout; reserved for M08.                                                                     |
| `trio_final.png`                            | `04_Design_References/` | PNG `2688×1512`                 | 1.778:1 | 6,073,256 | RGBA (8-bit)                | `214df2c5af7be7988a60cb13d7ae3e3a08f7ee1646770bc406c51c8951510087` | **Faint corner speck remains (E2).** Integrated per Q1; replace later without architectural change. |

## Production WebP Derivatives (`apps/web/public/images/`)

Generated via `/opt/homebrew/bin/cwebp` without altering raw source PNGs:

| Output File                               | Source                                  | Dimensions          |   Bytes | Quality / PSNR                                 |
| ----------------------------------------- | --------------------------------------- | ------------------- | ------: | ---------------------------------------------- |
| `brand/arovyannt-symbol.webp`             | `Arovyannt_Logo_Symbol_transparent.png` | `640×640` (alpha)   |  47,218 | `-q 90 -alpha_q 95` (50.67 dB)                 |
| `brand/arovyannt-wordmark.webp`           | `Arovyannt_NameOnly_transparent.png`    | `1440×180` (alpha)  |  45,096 | `-q 92 -alpha_q 95` (50.57 dB)                 |
| `brand/arovyannt-wordmark-alabaster.webp` | `Arovyannt_NameOnly_transparent.png`    | `1440×180` (alpha)  |  35,482 | Lossless ARGB; `#F6F5F0` mono, alpha preserved |
| `hero/directors-trio.webp`                | `trio_final.png`                        | `1920×1080` (alpha) | 289,492 | `-q 88 -alpha_q 95` (47.74 dB)                 |

## Admin WebP Derivatives (`apps/admin/public/images/`)

| Output File                         | Source                       | Dimensions        |  Bytes | Quality / PSNR                                                                |
| ----------------------------------- | ---------------------------- | ----------------- | -----: | ----------------------------------------------------------------------------- |
| `brand/arovyannt-glowing-logo.webp` | `Arovyannt_Glowing_Logo.png` | `296×256` (alpha) | 40,266 | `-q 95 -alpha_q 100` (46.80 dB / lossless alpha 99.0 dB); SHA-256 `397db9f9…` |

## Version-Controlled Local Font Assets (`packages/ui/fonts/`)

Authoritative Google Fonts TTF binaries copied directly (SIL Open Font License 1.1 preserved):

- `philosopher/`: `Philosopher-Regular.ttf` (`400 normal`, 110,628 B), `Philosopher-Italic.ttf` (`400 italic`, 116,940 B), `Philosopher-Bold.ttf` (`700 normal`, 109,220 B), `Philosopher-BoldItalic.ttf` (`700 italic`, 117,284 B), `OFL.txt`.
- `manrope/`: `Manrope-VariableFont_wght.ttf` (`wght: 200..800`, normal only, 164,596 B), `OFL.txt`, `README.txt`. No italic variant exists or is declared.
