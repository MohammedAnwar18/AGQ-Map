/* يولّد أيقونةَ التطبيق (ICO متعدّد المقاسات) من شعار المحرّك — يُشغَّل بـsharp من backend */
const fs = require('fs');
const path = require('path');
const sharp = require(path.join(__dirname, '..', '..', 'backend', 'node_modules', 'sharp'));

const svg = fs.readFileSync(path.join(__dirname, '..', '..', 'client', 'public', 'palnovaa-engine-icon.svg'));
const sizes = [16, 24, 32, 48, 64, 128, 256];
(async () => {
    const pngs = await Promise.all(sizes.map((s) => sharp(svg, { density: 384 }).resize(s, s).png().toBuffer()));
    const head = Buffer.alloc(6); head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(sizes.length, 4);
    const dir = Buffer.alloc(16 * sizes.length);
    let off = 6 + dir.length;
    pngs.forEach((p, i) => {
        const s = sizes[i], o = i * 16;
        dir.writeUInt8(s >= 256 ? 0 : s, o); dir.writeUInt8(s >= 256 ? 0 : s, o + 1);
        dir.writeUInt8(0, o + 2); dir.writeUInt8(0, o + 3);
        dir.writeUInt16LE(1, o + 4); dir.writeUInt16LE(32, o + 6);
        dir.writeUInt32LE(p.length, o + 8); dir.writeUInt32LE(off, o + 12);
        off += p.length;
    });
    const ico = Buffer.concat([head, dir, ...pngs]);
    for (const out of [path.join(__dirname, '..', 'build', 'icon.ico'), path.join(__dirname, '..', 'src', 'assets', 'icon.ico')]) {
        fs.mkdirSync(path.dirname(out), { recursive: true }); fs.writeFileSync(out, ico);
    }
    await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(__dirname, '..', 'build', 'icon.png'));
    console.log(`✓ icon.ico (${sizes.join(', ')}) ${(ico.length / 1024).toFixed(0)}KB`);
})();
