import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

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
      return;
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

function extractArchive(file, outDir, archiveExt) {
  if (archiveExt === 'zip') {
    if (process.platform === 'win32') {
      const safeFile = file.replace(/'/g, "''");
      const safeOut = outDir.replace(/'/g, "''");
      execFileSync(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          `Expand-Archive -LiteralPath '${safeFile}' -DestinationPath '${safeOut}' -Force`,
        ],
        { stdio: 'inherit' },
      );
      return;
    }
    execFileSync('unzip', ['-q', file, '-d', outDir], { stdio: 'inherit' });
    return;
  }

  execFileSync('tar', ['-xzf', file, '-C', outDir], { stdio: 'inherit' });
}

try {
  await downloadWithRetry(url, archivePath);
  extractArchive(archivePath, tmpDir, ext);

  const sourceBin = path.join(tmpDir, pkgName, binName);
  if (!fs.existsSync(sourceBin)) {
    throw new Error(`Extracted binary not found at ${sourceBin}`);
  }

  fs.mkdirSync(destDir, { recursive: true });
  fs.copyFileSync(sourceBin, destBin);
  if (process.platform !== 'win32') {
    fs.chmodSync(destBin, 0o755);
  }

  const stat = fs.statSync(destBin);
  console.log(`Bundled ${destBin} (${(stat.size / 1024 / 1024).toFixed(2)} MB)`);
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
