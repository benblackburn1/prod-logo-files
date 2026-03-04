#!/usr/bin/env node

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const sharp = require('sharp');

// ── Config ──────────────────────────────────────────────────────────────────

const BASE_DIR = __dirname;
const OUTPUT_DIR = path.join(BASE_DIR, 'Brand_Files', 'EPS', 'Files');
const PNG_WIDTH = 1930;
const JPG_QUALITY = 90;

const GS = '/opt/homebrew/bin/gs';
const PDF2SVG = '/opt/homebrew/bin/pdf2svg';

const COLORS = {
  Black:        '#000000',
  Earth:        '#D8D4CA',
  Cream:        '#EEEBE4',
  'Emit Green': '#CFFF41',
  White:        '#FFFFFF',
};

// Skip JPG for these colors (invisible on white background)
const SKIP_JPG = new Set(['White', 'Cream']);

const SOURCES = [
  { type: 'Logotype', prefix: 'logotype', epsFile: 'logotype_black.eps' },
  { type: 'Mark',     prefix: 'mark',     epsFile: 'mark_black.eps' },
];

// ── Helpers ─────────────────────────────────────────────────────────────────

function colorSlug(colorName) {
  return colorName.toLowerCase().replace(/\s+/g, '_');
}

function hexToRgbPercent(hex) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${((r / 255) * 100).toFixed(6)}%, ${((g / 255) * 100).toFixed(6)}%, ${((b / 255) * 100).toFixed(6)}%)`;
}

function mkdirp(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function log(msg) {
  console.log(`  → ${msg}`);
}

// ── Step 1: EPS → SVG via Ghostscript + pdf2svg ─────────────────────────────

function convertEpsToSvg(epsPath) {
  const tmpPdf = path.join('/tmp', `brand_${path.basename(epsPath, '.eps')}.pdf`);
  const tmpSvg = path.join('/tmp', `brand_${path.basename(epsPath, '.eps')}.svg`);

  console.log(`\nConverting ${path.basename(epsPath)} → SVG`);

  execSync(`"${GS}" -dNOPAUSE -dBATCH -dEPSCrop -sDEVICE=pdfwrite -sOutputFile="${tmpPdf}" "${epsPath}"`, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  log('EPS → PDF done');

  execSync(`"${PDF2SVG}" "${tmpPdf}" "${tmpSvg}"`, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  log('PDF → SVG done');

  const svg = fs.readFileSync(tmpSvg, 'utf-8');

  // Clean up temp files
  try { fs.unlinkSync(tmpPdf); } catch {}
  try { fs.unlinkSync(tmpSvg); } catch {}

  return svg;
}

// ── Step 2: Color swap ──────────────────────────────────────────────────────

function swapColor(svgContent, targetHex) {
  // The source SVGs use rgb(x%, y%, z%) format for near-black fills.
  // Replace ALL rgb(...%) fill values with the target color.
  // Also handle any hex formats just in case.

  let result = svgContent;

  // Replace rgb percentage fills: fill="rgb(x%, y%, z%)"
  result = result.replace(/fill="rgb\([^"]*%[^"]*\)"/g, `fill="${targetHex}"`);

  // Replace rgb percentage in fill-opacity context — remove fill-opacity since we use solid colors
  // Actually, keep fill-opacity as-is, just swap the color

  // Replace hex fills if any exist
  result = result.replace(/fill="#000000"/g, `fill="${targetHex}"`);
  result = result.replace(/fill="#000"/g, `fill="${targetHex}"`);

  // Handle style attribute fills
  result = result.replace(/fill:\s*#000000/g, `fill: ${targetHex}`);
  result = result.replace(/fill:\s*#000(?![0-9a-fA-F])/g, `fill: ${targetHex}`);
  result = result.replace(/fill:\s*rgb\([^)]*%[^)]*\)/g, `fill: ${targetHex}`);

  return result;
}

const RSVG = '/opt/homebrew/bin/rsvg-convert';

// ── Step 3: Generate files ──────────────────────────────────────────────────

async function generatePng(svgPath, outPath) {
  // Use rsvg-convert for high-quality rasterization, then sharp for final resize
  const tmpPng = outPath + '.tmp.png';
  execSync(`"${RSVG}" -f png -w ${PNG_WIDTH} -o "${tmpPng}" "${svgPath}"`, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  // Sharp ensures transparent background and proper PNG optimization
  await sharp(tmpPng)
    .png()
    .toFile(outPath);
  try { fs.unlinkSync(tmpPng); } catch {}
}

async function generateJpg(svgPath, outPath) {
  const tmpPng = outPath + '.tmp.png';
  execSync(`"${RSVG}" -f png -w ${PNG_WIDTH} -o "${tmpPng}" "${svgPath}"`, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  await sharp(tmpPng)
    .flatten({ background: { r: 255, g: 255, b: 255 } })
    .jpeg({ quality: JPG_QUALITY })
    .toFile(outPath);
  try { fs.unlinkSync(tmpPng); } catch {}
}

function generatePdf(svgPath, outPath) {
  execSync(`"${RSVG}" -f pdf -o "${outPath}" "${svgPath}"`, {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  console.log('╔══════════════════════════════════════════╗');
  console.log('║   Brand File Generator                   ║');
  console.log('╚══════════════════════════════════════════╝');

  // Check dependencies
  try {
    execSync(`"${GS}" --version`, { stdio: 'pipe' });
    execSync(`which "${PDF2SVG}"`, { stdio: 'pipe' });
  } catch (e) {
    console.error('Missing dependencies: ghostscript and/or pdf2svg');
    console.error('Install with: brew install ghostscript pdf2svg');
    process.exit(1);
  }

  // Clean output directory
  if (fs.existsSync(OUTPUT_DIR)) {
    fs.rmSync(OUTPUT_DIR, { recursive: true });
  }

  // Convert EPS sources to SVG
  const svgSources = {};
  for (const src of SOURCES) {
    const epsPath = path.join(BASE_DIR, src.epsFile);
    if (!fs.existsSync(epsPath)) {
      console.error(`Source file not found: ${epsPath}`);
      process.exit(1);
    }
    svgSources[src.prefix] = convertEpsToSvg(epsPath);
  }

  // Copy EPS originals
  const epsDir = path.join(OUTPUT_DIR, 'EPS');
  mkdirp(epsDir);
  for (const src of SOURCES) {
    const srcPath = path.join(BASE_DIR, src.epsFile);
    const dstPath = path.join(epsDir, src.epsFile);
    fs.copyFileSync(srcPath, dstPath);
    log(`Copied ${src.epsFile} → EPS/`);
  }

  // Generate all variants
  for (const [colorName, hex] of Object.entries(COLORS)) {
    console.log(`\n── ${colorName} (${hex}) ──`);

    for (const src of SOURCES) {
      const slug = colorSlug(colorName);
      const baseName = `${src.prefix}_${slug}`;
      const dir = path.join(OUTPUT_DIR, colorName, src.type);
      mkdirp(dir);

      // SVG
      const svgContent = swapColor(svgSources[src.prefix], hex);
      const svgPath = path.join(dir, `${baseName}.svg`);
      fs.writeFileSync(svgPath, svgContent);
      log(`${baseName}.svg`);

      // PDF
      try {
        const pdfPath = path.join(dir, `${baseName}.pdf`);
        await generatePdf(svgPath, pdfPath);
        log(`${baseName}.pdf`);
      } catch (e) {
        console.warn(`  ⚠ PDF failed for ${baseName}: ${e.message}`);
      }

      // PNG
      const pngPath = path.join(dir, `${baseName}.png`);
      await generatePng(svgPath, pngPath);
      log(`${baseName}.png`);

      // JPG (skip for white/cream)
      if (!SKIP_JPG.has(colorName)) {
        const jpgPath = path.join(dir, `${baseName}.jpg`);
        await generateJpg(svgPath, jpgPath);
        log(`${baseName}.jpg`);
      }
    }
  }

  console.log('\n✓ Brand files generated in Brand_Files/');

  // Summary
  let fileCount = 0;
  function countFiles(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) countFiles(path.join(dir, entry.name));
      else fileCount++;
    }
  }
  countFiles(OUTPUT_DIR);
  console.log(`  Total files: ${fileCount}`);
}

main().catch(err => {
  console.error('Fatal error:', err);
  process.exit(1);
});
