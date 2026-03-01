import sharp from 'sharp';
import fs from 'fs';
import path from 'path';

const PUBLIC = './public';

// --- 1. Create WebP preview versions of sample images (for hero display) ---
const sampleImages = [
    'sample-white.png',
    'sample-black.png',
    'sample-result.png',
    'sample-white-2.png',
    'sample-black-2.png',
    'sample-result-2.png',
];

for (const file of sampleImages) {
    const inputPath = path.join(PUBLIC, file);
    const outputName = file.replace('.png', '-preview.webp');
    const outputPath = path.join(PUBLIC, outputName);

    if (!fs.existsSync(inputPath)) {
        console.log(`⏭ Skipping ${file} (not found)`);
        continue;
    }

    const metadata = await sharp(inputPath).metadata();
    const maxDim = 800; // Preview size - enough for hero display

    let resizeOpts = {};
    if (metadata.width > maxDim || metadata.height > maxDim) {
        resizeOpts = {
            width: metadata.width > metadata.height ? maxDim : undefined,
            height: metadata.height >= metadata.width ? maxDim : undefined,
            fit: 'inside',
            withoutEnlargement: true,
        };
    }

    await sharp(inputPath)
        .resize(resizeOpts.width ? resizeOpts : undefined)
        .webp({ quality: 80, effort: 6 })
        .toFile(outputPath);

    const origSize = fs.statSync(inputPath).size;
    const newSize = fs.statSync(outputPath).size;
    console.log(`✅ ${file} → ${outputName}: ${(origSize / 1024 / 1024).toFixed(1)}MB → ${(newSize / 1024).toFixed(0)}KB (${((1 - newSize / origSize) * 100).toFixed(0)}% smaller)`);
}

// --- 2. Compress the logo ---
const logoInput = path.join(PUBLIC, 'alpharemover logo.png');
const logoOutput = path.join(PUBLIC, 'alpharemover-logo-opt.webp');

if (fs.existsSync(logoInput)) {
    await sharp(logoInput)
        .resize({ width: 200, height: 200, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85, effort: 6 })
        .toFile(logoOutput);

    const origSize = fs.statSync(logoInput).size;
    const newSize = fs.statSync(logoOutput).size;
    console.log(`✅ Logo: ${(origSize / 1024 / 1024).toFixed(1)}MB → ${(newSize / 1024).toFixed(0)}KB (${((1 - newSize / origSize) * 100).toFixed(0)}% smaller)`);
}

// --- 3. Create optimized Footer Logo (WebP) ---
const footerLogoInput = path.join(PUBLIC, 'extracted-alpha-logo.png');
const footerLogoOutput = path.join(PUBLIC, 'extracted-alpha-logo-opt.webp');

if (fs.existsSync(footerLogoInput)) {
    await sharp(footerLogoInput)
        .resize({ width: 512, height: 512, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 85, effort: 6 })
        .toFile(footerLogoOutput);

    const origSize = fs.statSync(footerLogoInput).size;
    const newSize = fs.statSync(footerLogoOutput).size;
    console.log(`✅ Footer Logo: ${(origSize / 1024 / 1024).toFixed(1)}MB → ${(newSize / 1024).toFixed(0)}KB (${((1 - newSize / origSize) * 100).toFixed(0)}% smaller)`);
}

// --- 4. Create OG Preview Image (1200x630 for social media sharing) ---
const ogInput = path.join(PUBLIC, 'sample-comparison.png');
const ogOutput = path.join(PUBLIC, 'og-preview.webp');

if (fs.existsSync(ogInput)) {
    await sharp(ogInput)
        .resize({ width: 1200, height: 630, fit: 'cover' })
        .webp({ quality: 85, effort: 6 })
        .toFile(ogOutput);

    const origSize = fs.statSync(ogInput).size;
    const newSize = fs.statSync(ogOutput).size;
    console.log(`✅ OG Preview: ${(origSize / 1024).toFixed(0)}KB → ${(newSize / 1024).toFixed(0)}KB (${((1 - newSize / origSize) * 100).toFixed(0)}% smaller)`);
}

console.log('\n🎉 Done! Preview images, logos, and OG image optimized.');
