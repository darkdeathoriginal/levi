// Draws the film frame by frame in Chrome and joins it with the sound: node video/first/render.mjs [out.mp4]
// node video/first/render.mjs --stills <folder> 1.5 3.2 ...   saves single pictures instead.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './cues.js';
import { sound } from './sound.mjs';

const here = import.meta.dirname;
const { chromium } = createRequire(path.join(here, '../../apps/web/package.json'))('playwright-core');
const FPS = 60;
const args = process.argv.slice(2);

const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] });
async function open() {
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error));
  await page.goto(`${pathToFileURL(path.join(here, 'index.html'))}#render`);
  await page.evaluate(async () => {
    await ready;
    globalThis.shot = async (t, options) => {
      const [out, buffer] = (globalThis.canvases ??= [0, 1].map(() => new OffscreenCanvas(FILM.W, FILM.H)));
      FILM.expose((globalThis.pen ??= out.getContext('2d')), buffer, t, options);
      const bytes = new Uint8Array(await (await out.convertToBlob({ type: 'image/png' })).arrayBuffer());
      return bytes.toBase64 ? bytes.toBase64() : btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''));
    };
  });
  return (t, options) => page.evaluate(([t, options]) => shot(t, options), [t, options]).then((b) => Buffer.from(b, 'base64'));
}
async function run(command, argv) {
  const child = spawn(command, argv, { stdio: ['ignore', 'ignore', 'inherit'] });
  const [code] = await once(child, 'exit');
  if (code) throw new Error(`${command} stopped with code ${code}`);
}

if (args[0] === '--stills') {
  const [, folder, ...times] = args;
  await mkdir(folder, { recursive: true });
  const shoot = await open();
  for (const t of times) await writeFile(path.join(folder, `${Number(t).toFixed(2).padStart(5, '0')}.png`), await shoot(Number(t), { moments: 8 }));
} else {
  const out = path.resolve(args[0] ?? path.join(here, 'levi.mp4'));
  const work = await mkdtemp(path.join(tmpdir(), 'levi-film-'));
  try {
    const frames = Math.round(CUES.length * FPS);
    let next = 0;
    let done = 0;
    await Promise.all(
      Array.from({ length: Math.max(2, Math.floor(availableParallelism() / 2)) }, async () => {
        const shoot = await open();
        while (next < frames) {
          const i = next++;
          await writeFile(path.join(work, `${String(i).padStart(5, '0')}.png`), await shoot(i / FPS, { moments: 16 }));
          if (++done % 300 === 0) console.log(`${done} of ${frames} frames`);
        }
      }),
    );
    await writeFile(path.join(work, 'sound.wav'), sound());
    await run('ffmpeg', [
      '-y', '-v', 'error',
      '-framerate', String(FPS), '-i', path.join(work, '%05d.png'), '-i', path.join(work, 'sound.wav'),
      '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-tune', 'animation',
      '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
      '-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out,
    ]);
    console.log(out);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
await browser.close();
