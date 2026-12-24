import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const version = (process.env.SING_BOX_VERSION || '1.11.15').trim();
const arch = (process.env.SING_BOX_ARCH || '').trim();
const ext = (process.env.SING_BOX_EXT || '').trim();

if (!arch || !['zip', 'tar.gz'].includes(ext)) {
  throw new Error(`Invalid SING_BOX_ARCH="${arch}" or SING_BOX_EXT="${ext}"`);
}

const pkgName = `sing-box-${version}-${arch}`;
const url = `https://github.com/SagerNet/sing-box/releases/download/v${version}/${pkgName}.${ext}`;
const binName = ext === 'zip' ? 'sing-box.exe' : 'sing-box';
const destDir = path.resolve(process.cwd(), 'src-tauri', 'resources');
const destBin = path.join(destDir, binName);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relaybox-singbox-'));
const archivePath = path.join(tmpDir, `singbox.${ext}`);

/**
 * Pure Node.js ZIP single-file extractor (uses Central Directory + node:zlib).
 * Zero dependency on unzip, PowerShell, or PSModulePath.
 */
function extractFileFromZip(zipBuf, targetFileName) {
  // Locate End of Central Directory (EOCD) signature: 0x06054b50
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuf.length - 65557);
  for (let i = zipBuf.length - 22; i >= minOffset; i--) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory not found');
  }

  const totalEntries = zipBuf.readUInt16LE(eocdOffset + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdOffset + 16);
  const normalizedTarget = targetFileName.replace(/\\/g, '/').toLowerCase();

  let pos = cdOffset;
  const foundNames = [];
  for (let i = 0; i < totalEntries; i++) {
    if (zipBuf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error(`Invalid ZIP central directory entry at offset ${pos}`);
    }
    const method = zipBuf.readUInt16LE(pos + 10);
    const compressedSize = zipBuf.readUInt32LE(pos + 20);
    const uncompressedSize = zipBuf.readUInt32LE(pos + 24);
    const nameLen = zipBuf.readUInt16LE(pos + 28);
    const extraLen = zipBuf.readUInt16LE(pos + 30);
    const commentLen = zipBuf.readUInt16LE(pos + 32);
    const localHeaderOffset = zipBuf.readUInt32LE(pos + 42);
    const entryName = zipBuf
      .subarray(pos + 46, pos + 46 + nameLen)
      .toString('utf8')
      .replace(/\\/g, '/');
    foundNames.push(entryName);

    const lower = entryName.toLowerCase();
    if (lower === normalizedTarget || lower.endsWith(`/${normalizedTarget}`)) {
      if (zipBuf.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error(`Invalid ZIP local file header at offset ${localHeaderOffset}`);
      }
      const lhNameLen = zipBuf.readUInt16LE(localHeaderOffset + 26);
      const lhExtraLen = zipBuf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + lhNameLen + lhExtraLen;
      const compressedData = zipBuf.subarray(dataStart, dataStart + compressedSize);

      let outBuf;
      if (method === 0) {
        outBuf = Buffer.from(compressedData);
      } else if (method === 8) {
        outBuf = zlib.inflateRawSync(compressedData);
      } else {
        throw new Error(`Unsupported ZIP compression method ${method} for ${entryName}`);
      }

      if (outBuf.length !== uncompressedSize) {
        throw new Error(
          `ZIP size mismatch for ${entryName}: expected ${uncompressedSize}, got ${outBuf.length}`,
        );
      }
      return { entryName, buffer: outBuf };
    }

    pos += 46 + nameLen + extraLen + commentLen;
  }

  throw new Error(`"${targetFileName}" not found in ZIP. Entries: ${foundNames.join(', ')}`);
}

async function downloadWithRetry(targetUrl, outPath, attempts = 5) {
  let lastError;
  for (let i = 1; i <= attempts; i++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 180_000);
    try {
      console.log(`[attempt ${i}/${attempts}] Downloading ${targetUrl}`);
      const res = await fetch(targetUrl, {
        redirect: 'follow',
        signal: controller.signal,
        headers: { 'User-Agent': 'RelayBox-CI/0.1' },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 1_000_000) {
        throw new Error(`Downloaded archive unexpectedly small (${buf.length} bytes)`);
      }
      fs.writeFileSync(outPath, buf);
      console.log(`Downloaded ${(buf.length / 1024 / 1024).toFixed(2)} MB`);
      return buf;
    } catch (err) {
      lastError = err;
      console.warn(`Download attempt ${i} failed: ${err instanceof Error ? err.message : err}`);
      if (i < attempts) {
        await new Promise((r) => setTimeout(r, 5000 * i));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

try {
  const archiveBuf = await downloadWithRetry(url, archivePath);
  fs.mkdirSync(destDir, { recursive: true });

  if (ext === 'zip') {
    const { entryName, buffer } = extractFileFromZip(archiveBuf, binName);
    if (buffer.length < 2 || buffer[0] !== 0x4d || buffer[1] !== 0x5a) {
      throw new Error(`Extracted ${entryName} is not a valid Windows PE executable`);
    }
    fs.writeFileSync(destBin, buffer);
    console.log(`Extracted ${entryName} -> ${destBin} (${(buffer.length / 1024 / 1024).toFixed(2)} MB)`);
  } else {
    execFileSync('tar', ['-xzf', archivePath, '-C', tmpDir], { stdio: 'inherit' });
    const sourceBin = path.join(tmpDir, pkgName, binName);
    if (!fs.existsSync(sourceBin)) {
      throw new Error(`Extracted binary not found at ${sourceBin}`);
    }
    fs.copyFileSync(sourceBin, destBin);
    fs.chmodSync(destBin, 0o755);
    const stat = fs.statSync(destBin);
    console.log(`Bundled ${destBin} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
  }

  // Also bundle official CN binary rule sets so bypass-cn works offline with zero 403 startup errors
  const ruleSets = [
    {
      file: 'geosite-cn.srs',
      urls: [
        'https://cdn.jsdelivr.net/gh/SagerNet/sing-geosite@rule-set/geosite-cn.srs',
        'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-cn.srs',
      ],
    },
    {
      file: 'geoip-cn.srs',
      urls: [
        'https://cdn.jsdelivr.net/gh/SagerNet/sing-geoip@rule-set/geoip-cn.srs',
        'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-cn.srs',
      ],
    },
  ];
  for (const rs of ruleSets) {
    const outPath = path.join(destDir, rs.file);
    let ok = false;
    for (const rsUrl of rs.urls) {
      try {
        console.log(`Downloading rule-set ${rs.file} from ${rsUrl}`);
        const res = await fetch(rsUrl, {
          redirect: 'follow',
          headers: { 'User-Agent': 'RelayBox-CI/0.1' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        if (buf.length < 10_000) throw new Error(`Unexpectedly small file (${buf.length} bytes)`);
        fs.writeFileSync(outPath, buf);
        console.log(`Bundled ${outPath} (${(buf.length / 1024).toFixed(1)} KB)`);
        ok = true;
        break;
      } catch (err) {
        console.warn(`Rule-set fetch failed (${rsUrl}): ${err instanceof Error ? err.message : err}`);
      }
    }
    if (!ok) {
      console.warn(`Could not pre-bundle ${rs.file}; runtime will fall back to remote CDN mirror.`);
    }
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
