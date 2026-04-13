#!/usr/bin/env node
/**
 * OCR pedigree screenshots via Google Cloud Vision API (v2)
 * Uses DOCUMENT_TEXT_DETECTION for paragraph-level grouping
 * Better pedigree tree extraction via x-column detection
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const API_KEY = "AIzaSyCVXzjWXr2tzkxBQ20IJQc1k9w4KyoCqAM";
const SCREENSHOTS_DIR = path.join(__dirname, "..", "screenshots", "all");
const OUTPUT_FILE = path.join(__dirname, "..", "screenshots", "pedigrees_vision_06.csv");
const CONCURRENCY = 5;
const DELAY_MS = 300;

const HEADER = [
  "filename", "dogName", "sex", "dateOfBirth", "color", "tattoo",
  "regNumber", "kennel", "breeder", "owner", "sire", "dam",
  "grandSireS", "grandDamS", "grandSireD", "grandDamD",
  "ggSireSS", "ggDamSS", "ggSireSD", "ggDamSD",
  "ggSireDS", "ggDamDS", "ggSireDD", "ggDamDD"
];

function callVisionAPI(imageBase64) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({
      requests: [{
        image: { content: imageBase64 },
        features: [
          { type: "DOCUMENT_TEXT_DETECTION" },
          { type: "TEXT_DETECTION", maxResults: 1 },
        ],
      }],
    });
    const options = {
      hostname: "vision.googleapis.com",
      path: `/v1/images:annotate?key=${API_KEY}`,
      method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) },
    };
    const req = https.request(options, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => {
        try {
          const json = JSON.parse(data);
          if (json.error) return reject(new Error(json.error.message));
          resolve(json);
        } catch (e) { reject(e); }
      });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

const NOISE_RE = /ПРОИСХОЖДЕНИЕ|ПОТОМКИ|СИБЛИНГИ|КАРЬЕРА|ОТЗЫВЫ|СТАНДБ|СТБЮБЫ|ЗАВОДЧИК|ВЛАДЕЛЕЦ|РЕКЛАМА|ТАРИФЫ|ВОЗМОЖНОСТИ|АКАДЕМИЯ|РЕСУРСЫ|ПИТОМНИКИ|КОНТАКТЫ|ОБЪЯВЛЕНИЯ|ПОМЁТЫ|ПОМЕТЫ|ПРОДАЖА|ПРЕИМУЩЕСТВА|МЕРОПРИЯТИЯ|ЖИВОТНЫЕ|ПРОФИЛЬ|СУДЬЯМ|СПЕЦИАЛИСТ|КАРТОТЕКА|ВСЕ ЖИВОТНЫЕ|ПОДБОР ПАР|НА ПРОДАЖУ|ДЛЯ ВЯЗОК|ЧЕМПИОНАТ|МАРАФОН|КУБОК|ОСОБЫЙ СТАТУС|СПЕЦРИНГИ|ERID|БИВЕР ТЕРЬЕР|PORTALZOO|ZOO|ПОРТАЛ|ВЫБЕРИТЕ РЕГИОН|ЧТЕНИЯ ДЛЯ|ПОКОЛЕНИЯ|РОДОСЛОВНОЙ|КАРТОЧКА|ЖИВОТНОГО|БАЗЫ РОДОСЛОВНЫХ|ПЛЕМЕННАЯ|ПОРОДНЫЕ|ОПИСАНИЕ|СТАНДАРТ|ЗАПИСИ|УЧАСТНИК|ПЛЕМЕННИКА|КЛУБАМ|ЩЕНКИ|ПРАВИЛА|КОНТАКТЫ|ОРГАНИЗАТОР|ВИДЕОКУРС|ТЕХПОДДЕРЖК|КОНФИДЕНЦИАЛЬН|ДОКУМЕНТАЦ|КАРТА САЙТА|РЕКОМЕНДАТ|ТЕХНОЛОГИИ|НА САЙТЕ|ПАРТНЁРЫ|ПАРТНЕРЫ/i;

function isNoise(text) {
  if (!text || text.length < 3) return true;
  if (NOISE_RE.test(text)) return true;
  // Pure numbers, dates, reg numbers
  if (/^\d[\d\s\.\-\/]+$/.test(text.trim())) return true;
  // Registration number patterns
  if (/^(RKF|РКФ|PKF|ПКФ|LOF|LOE|CMKU|FBR)\s/i.test(text.trim())) return true;
  return false;
}

function isDogName(text) {
  if (!text || text.length < 3) return false;
  if (isNoise(text)) return false;
  // Should have mostly uppercase letters
  const clean = text.replace(/[^A-ZА-ЯЁa-zа-яё]/g, "");
  if (clean.length < 3) return false;
  const upper = (text.match(/[A-ZА-ЯЁ]/g) || []).length;
  return upper / clean.length > 0.4;
}

function cleanName(text) {
  if (!text) return "";
  let name = text
    .replace(/[«»""]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-:,]+|[\s\-:,]+$/g, "")
    // Remove reg numbers
    .replace(/\b(РКФ|RKF|ПКФ|PKF|LOF|LOE|CMKU|FBR|OTG|KRY|MRD|LUU|VIP)\s*[\d\s\/\-R]*\d/gi, "")
    // Remove dates
    .replace(/\b\d{2}\.\d{2}\.\d{4}\b/g, "")
    // Remove color descriptions (but NOT as part of dog names like "WHITE VOM")
    .replace(/\bчерн\S{0,10}/gi, "").replace(/\bбело\S{0,10}/gi, "").replace(/\bбел\.\S{0,10}/gi, "")
    .replace(/\bрыж\S{0,10}/gi, "").replace(/\bголуб\S{0,10}/gi, "").replace(/\bшокол\S{0,10}/gi, "")
    .replace(/\bчерно\S{0,10}/gi, "").replace(/\bтрехцв\S{0,10}/gi, "")
    .replace(/\bчер\s*-\s*(бел|рыж|зол)\S{0,10}/gi, "")
    .replace(/\bblack\s*-?\s*red\s*-?\s*white\b/gi, "").replace(/\bblue\s*gold\s*with\s*white\b/gi, "")
    // Remove sex
    .replace(/\b(сука|кобель)\b/gi, "")
    // Remove "not specified"
    .replace(/\b(Мать|Отец)\s+(не\s+)?указан[аы]?\b/gi, "")
    // Remove CH titles prefix
    .replace(/^(CH\.\w+\s*,?\s*)+/i, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  // If mixed Latin+Cyrillic, keep Latin (real name) and drop Cyrillic (translation)
  const hasLatin = /[A-Za-z]{3,}/.test(name);
  const hasCyrillic = /[А-Яа-яЁё]{3,}/.test(name);
  if (hasLatin && hasCyrillic) {
    // Find where Cyrillic block starts
    const parts = name.split(/\s+/);
    const latinParts = [];
    for (const p of parts) {
      if (/^[A-Za-z\-\'\.\`\d]+$/.test(p)) latinParts.push(p);
      else if (latinParts.length > 0 && /[А-Яа-яЁё]/.test(p)) break; // cyrillic starts
      else latinParts.push(p);
    }
    if (latinParts.length >= 2) name = latinParts.join(" ");
  }

  // Final cleanup
  name = name.replace(/^[\s\-,]+|[\s\-,]+$/g, "").trim();
  return name;
}

function extractFromFullText(fullText) {
  const lines = fullText.split("\n").map(l => l.trim()).filter(Boolean);
  const result = { sex: "", dateOfBirth: "", color: "", tattoo: "", regNumber: "", kennel: "", breeder: "", owner: "" };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lower = line.toLowerCase();
    const next = lines[i + 1] || "";
    const next2 = lines[i + 2] || "";

    // Sex
    if (!result.sex && /^пол/i.test(lower)) {
      const ctx = (line + " " + next + " " + next2).toLowerCase();
      if (ctx.includes("кобель")) result.sex = "Кобель";
      else if (ctx.includes("сука")) result.sex = "Сука";
    }

    // Date of birth
    if (!result.dateOfBirth && /дата\s*рождения/i.test(line + " " + next)) {
      const m = (line + " " + next + " " + next2).match(/(\d{2}\.\d{2}\.\d{4})/);
      if (m) result.dateOfBirth = m[1];
    }

    // Color
    if (!result.color && /^окрас/i.test(lower)) {
      for (let j = i; j < Math.min(i + 3, lines.length); j++) {
        const val = lines[j].replace(/^окрас[:\s]*/i, "").trim();
        if (val && val.length > 2 && !/^(пол|дата|бивер|порода|клеймо|идентиф)/i.test(val)) {
          result.color = val;
          break;
        }
      }
    }

    // Tattoo
    if (!result.tattoo && /клеймо/i.test(lower)) {
      const val = line.replace(/.*?клеймо[:\s]*/i, "").trim();
      const candidate = val.length > 2 ? val : next;
      if (candidate && candidate.length > 2 && candidate.length < 30 && !isNoise(candidate) &&
          !/^(идентиф|порода|пол|дата|окрас|спецринг)/i.test(candidate)) {
        result.tattoo = candidate;
      }
    }

    // Reg number
    if (!result.regNumber) {
      const m = line.match(/((?:RKF|РКФ|PKF|ПКФ|LOF|LOE|CMKU|FBR|OTG|KRY|MRD|LUU|VIP|DOG|ШЖ|LJ|KZP|XHW|IWA|FND)\s*[\w\d\s\-\/]{2,20})/i);
      if (m) result.regNumber = m[1].trim();
    }

    // Breeder
    if (!result.breeder && /^заводчик/i.test(lower)) {
      const val = line.replace(/^заводчик[:\s]*/i, "").trim();
      const candidate = val.length > 2 ? val : next;
      if (candidate && candidate.length > 2 && !isNoise(candidate)) result.breeder = candidate;
    }

    // Owner
    if (!result.owner && /^владелец/i.test(lower)) {
      const val = line.replace(/^владелец[:\s]*/i, "").trim();
      const candidate = val.length > 2 ? val : next;
      if (candidate && candidate.length > 2 && !isNoise(candidate)) result.owner = candidate;
    }

    // Kennel (питомник)
    if (!result.kennel && /питомник/i.test(lower)) {
      const val = line.replace(/.*?питомник[:\s]*/i, "").trim();
      const candidate = val.length > 2 ? val : next;
      if (candidate && candidate.length > 2 && !isNoise(candidate)) result.kennel = candidate;
    }
  }

  return result;
}

function extractPedigree(response) {
  const page = response.responses[0].fullTextAnnotation?.pages?.[0];
  if (!page) return {};

  // Get all paragraphs with bounding boxes
  const paragraphs = [];
  for (const block of page.blocks) {
    for (const para of block.paragraphs) {
      const verts = para.boundingBox?.vertices;
      if (!verts) continue;
      const x = verts[0].x || 0;
      const y = verts[0].y || 0;
      const x2 = verts[2].x || 0;

      let text = "";
      for (const word of para.words) {
        const w = word.symbols.map(s => s.text).join("");
        text += (text ? " " : "") + w;
      }

      paragraphs.push({ x, y, x2, text: text.trim() });
    }
  }

  // Find pedigree area: after "ПРОИСХОЖДЕНИЕ" tab, skip header and sidebar
  // Keep "не указан" entries as placeholders to preserve slot positions
  const pedigreeParas = paragraphs.filter(p =>
    p.y > 500 && p.y < 1100 && p.x > 250
  ).filter(p => {
    const t = p.text.toUpperCase();
    // Keep dog names AND "не указан" placeholders, filter out menu/footer noise
    if (/НЕ УКАЗАН/i.test(p.text)) return true; // keep as placeholder
    if (isNoise(p.text)) return false;
    return true;
  });

  if (pedigreeParas.length === 0) return {};

  // Determine column boundaries from x-coordinates of NON-placeholder entries
  const realParas = pedigreeParas.filter(p => !/не указан/i.test(p.text));
  const xMids = realParas.map(p => (p.x + p.x2) / 2).sort((a, b) => a - b);

  // Find gaps > 100px between x positions
  const gaps = [];
  for (let i = 1; i < xMids.length; i++) {
    if (xMids[i] - xMids[i - 1] > 100) {
      gaps.push({ pos: (xMids[i] + xMids[i - 1]) / 2, size: xMids[i] - xMids[i - 1] });
    }
  }
  gaps.sort((a, b) => b.size - a.size); // biggest gaps first

  // Assign columns (up to 3)
  let colBoundaries = [];
  if (gaps.length >= 2) {
    colBoundaries = [gaps[0].pos, gaps[1].pos].sort((a, b) => a - b);
  } else if (gaps.length === 1) {
    colBoundaries = [gaps[0].pos];
  }

  // Classify ALL paragraphs (including placeholders) into columns
  const columns = [[], [], []]; // parents, grandparents, great-grandparents
  for (const p of pedigreeParas) {
    const mid = (p.x + p.x2) / 2;
    if (colBoundaries.length >= 2) {
      if (mid < colBoundaries[0]) columns[0].push(p);
      else if (mid < colBoundaries[1]) columns[1].push(p);
      else columns[2].push(p);
    } else if (colBoundaries.length === 1) {
      if (mid < colBoundaries[0]) columns[0].push(p);
      else columns[1].push(p);
    } else {
      columns[0].push(p);
    }
  }

  // Sort each column by y
  for (const col of columns) col.sort((a, b) => a.y - b.y);

  // Convert to names, keeping empty slots for "не указан"
  const toSlots = (entries) => entries
    .filter(e => isDogName(e.text) || /не указан/i.test(e.text))
    .map(e => /не указан/i.test(e.text) ? "" : cleanName(e.text));

  const parents = toSlots(columns[0]).filter(n => n.length > 1);
  const grandparents = toSlots(columns[1]).filter(n => n.length > 1);
  // For great-grandparents: keep empty slots to preserve positions!
  const greatGrandparentsRaw = toSlots(columns[2]);
  // Map: slot index → name (empty string = не указан)
  const greatGrandparents = greatGrandparentsRaw;

  const result = {};
  if (parents[0]) result.sire = parents[0];
  if (parents[1]) result.dam = parents[1];

  if (grandparents[0]) result.grandSireS = grandparents[0];
  if (grandparents[1]) result.grandDamS = grandparents[1];
  if (grandparents[2]) result.grandSireD = grandparents[2];
  if (grandparents[3]) result.grandDamD = grandparents[3];

  // Great-grandparents use raw slots (including empty for "не указан")
  const gg = greatGrandparents;
  if (gg[0]) result.ggSireSS = gg[0];
  if (gg[1]) result.ggDamSS = gg[1];
  if (gg[2]) result.ggSireSD = gg[2];
  if (gg[3]) result.ggDamSD = gg[3];
  if (gg[4]) result.ggSireDS = gg[4];
  if (gg[5]) result.ggDamDS = gg[5];
  if (gg[6]) result.ggSireDD = gg[6];
  if (greatGrandparents[7]) result.ggDamDD = greatGrandparents[7];

  return result;
}

async function processFile(filename) {
  const filePath = path.join(SCREENSHOTS_DIR, filename);
  const imageBuffer = fs.readFileSync(filePath);
  const base64 = imageBuffer.toString("base64");

  const response = await callVisionAPI(base64);
  const fullText = response.responses[0].textAnnotations?.[0]?.description || "";
  const headerFields = extractFromFullText(fullText);
  const pedigreeFields = extractPedigree(response);
  const dogName = filename.replace(/\.png$/i, "").trim();

  return {
    filename,
    dogName,
    ...headerFields,
    ...pedigreeFields,
  };
}

function escTsv(val) {
  if (!val) return "";
  return val.replace(/[\t\n\r;]/g, " ").trim();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function main() {
  const files = fs.readdirSync(SCREENSHOTS_DIR)
    .filter(f => f.toLowerCase().endsWith(".png"))
    .sort();

  console.log(`Found ${files.length} screenshots`);
  fs.writeFileSync(OUTPUT_FILE, HEADER.join(";") + "\n");

  let done = 0, errors = 0;

  for (let i = 0; i < files.length; i += CONCURRENCY) {
    const batch = files.slice(i, i + CONCURRENCY);
    const results = await Promise.allSettled(batch.map(f => processFile(f)));

    for (const r of results) {
      if (r.status === "fulfilled" && r.value) {
        const row = HEADER.map(h => escTsv(r.value[h] || ""));
        fs.appendFileSync(OUTPUT_FILE, row.join(";") + "\n");
        done++;
      } else {
        errors++;
        console.error("Error:", r.reason?.message || r.reason);
      }
    }

    if (done % 50 === 0 || i + CONCURRENCY >= files.length) {
      console.log(`Progress: ${done}/${files.length} done, ${errors} errors`);
    }
    await sleep(DELAY_MS);
  }

  console.log(`\nDone! ${done} processed, ${errors} errors`);
  console.log(`Output: ${OUTPUT_FILE}`);
}

main().catch(console.error);
