# Clinical Casebook — extracted assets

Source PDF (not deployed to the site):

https://launchpad.lipoderma.com/wp-content/uploads/2026/04/LD-03-Rev-01-Clinical-Casebook.pdf

## Folder layout

| Path | Contents |
|------|----------|
| `raw/` | Original downloaded PDF |
| `extracted/pages/` | Full-page PNG previews (`page-01.png` … `page-17.png`) at **6×** resolution — use these to see layout/context |
| `extracted/embedded/` | All 151 raw embedded images from the PDF (legacy; these look rough — see note below) |
| `extracted/clinical-photos/` | **96 photo crops** from high-DPI page renders — **use these for review** |
| `extract-clinical-photos.py` | Re-run extraction if the PDF updates |
| `manifest.json` | Index with page numbers, dimensions, file paths, and text snippets per page |

## Quick start

1. Skim `extracted/pages/` to understand each spread.
2. Open matching files in `extracted/clinical-photos/` (named `page-XX--rYcZ--WxH.png`).
3. Use `manifest.json` → `clinical_photos_hires` to cross-reference page text with crops.

## Extraction quality

The first pass used `extract_image()` on embedded PDF blobs. Those images carry a halftone/mask artifact and look **weirdly rough/grainy** when viewed on their own.

**Fix:** re-extract by rendering each page at 6×, detecting photo rows from the left page margin (dark photo bands vs white text), splitting each row into three columns, and trimming empty gray padding inside each cell.

Re-run anytime:

```bash
python3 extract-clinical-photos.py
```

## Notes

- Page 1 is the cover — no clinical photo crops.
- Pages 2–17 follow the same layout: two rows of three photos with case text between.
- Page 4 has six 822×1096 portraits (22-year-old acne case) — good before/after grid to pair manually.
- **Nothing here is wired into `gallery.json` or the live site yet.**
