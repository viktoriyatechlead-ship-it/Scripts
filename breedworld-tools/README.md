# BreedWorld Tools

Scripts for OCR processing and importing dog pedigree data.

## Scripts

### vision-ocr-v2.js
OCR pedigree screenshots via Google Cloud Vision API (DOCUMENT_TEXT_DETECTION).
Extracts dog info + pedigree tree (3 generations) from ZooPortal screenshots.

```bash
node vision-ocr-v2.js
# Input: screenshots/all/*.png
# Output: screenshots/pedigrees_vision_06.csv (semicolon-separated)
```

### import-vision.ts
3-phase import into PostgreSQL database:
1. Create/update main dogs (name, sex, date, color, reg number, kennel)
2. Create ancestor dogs that don't exist yet
3. Link parents at 3 levels (sire/dam → grandparents → great-grandparents)

```bash
DATABASE_URL="postgresql://..." npx tsx import-vision.ts path/to/csv
```

### cleanup-false-links.ts
Remove false parent links. If CSV says "Отец не указан" for an ancestor, clears sireId/damId in DB.

```bash
DATABASE_URL="postgresql://..." npx tsx cleanup-false-links.ts path/to/csv
```

### fix-dirty-names.ts
Clean up dog names polluted by OCR (removes RKF numbers, color descriptions, "метрика" from names).

```bash
DATABASE_URL="postgresql://..." npx tsx fix-dirty-names.ts
```
