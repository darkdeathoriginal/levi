// Draws the film frame by frame in Chrome and joins it with the sound: node video/render.mjs [--tall] [out.mp4]
// node video/render.mjs --stills <folder> 1.5 3.2 ...   saves single pictures instead.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './cues.js';

const here = import.meta.dirname;
const { chromium } = createRequire(path.join(here, '../apps/web/package.json'))('playwright-core');
const FPS = 60;
// Each has a browser of its own: pages of one browser would share a single thread. Half of the processor stays free.
const WORKERS = Math.max(2, Math.floor(availableParallelism() / 2));
// With --tall, it is the version for phones, such as Reels.
const tall = process.argv.includes('--tall');
const args = process.argv.slice(2).filter((a) => a !== '--tall');
const stills = args[0] === '--stills';

async function open() {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--allow-file-access-from-files'] });
  const page = await browser.newPage();
  page.on('pageerror', (error) => console.error(error));
  await page.goto(`${pathToFileURL(path.join(here, 'index.html'))}${tall ? '?tall' : ''}#render`);
  await page.evaluate(async () => {
    await ready;
    const [out, buffer] = [0, 1].map(() => new OffscreenCanvas(FILM.W, FILM.H));
    const pen = out.getContext('2d', { alpha: false });
    globalThis.shot = async (t, moments) => {
      FILM.expose(pen, buffer, t, { moments });
      const reader = new FileReader();
      reader.readAsDataURL(await out.convertToBlob({ type: 'image/png' }));
      await new Promise((done) => (reader.onload = done));
      return reader.result.slice(reader.result.indexOf(',') + 1);
    };
  });
  const shoot = async (t) => Buffer.from(await page.evaluate(([t, m]) => shot(t, m), [t, stills ? 6 : 12]), 'base64');
  return { shoot, close: () => browser.close() };
}
async function run(command, argv) {
  const [code] = await once(spawn(command, argv, { stdio: ['ignore', 'ignore', 'inherit'] }), 'exit');
  if (code) throw new Error(`${command} stopped with code ${code}`);
}
/** Gives every job to the next worker that is free. */
async function each(jobs, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, jobs.length) }, async () => {
      const { shoot, close } = await open();
      while (next < jobs.length) await work(shoot, jobs[next++]);
      await close();
    }),
  );
}

if (stills) {
  const [, folder, ...times] = args;
  await mkdir(folder, { recursive: true });
  await each(times.map(Number), async (shoot, t) => writeFile(path.join(folder, `${t.toFixed(2).padStart(5, '0')}.png`), await shoot(t)));
} else {
  const out = path.resolve(args[0] ?? path.join(here, tall ? 'levi-reels.mp4' : 'levi.mp4'));
  const work = await mkdtemp(path.join(tmpdir(), 'levi-film-'));
  try {
    // The sound takes a while too, so it is made at the same time.
    const wav = path.join(work, 'sound.wav');
    const sound = run(process.execPath, [path.join(here, 'sound.mjs'), wav]);
    let done = 0;
    const frames = Array.from({ length: Math.round(CUES.length * FPS) }, (_, i) => i);
    await each(frames, async (shoot, i) => {
      await writeFile(path.join(work, `${String(i).padStart(5, '0')}.png`), await shoot(i / FPS));
      if (++done % 500 === 0) console.log(`${done} of ${frames.length} frames`);
    });
    await sound;
    await run(
      'ffmpeg',
      [
        ['-y', '-v', 'error', '-framerate', `${FPS}`, '-i', path.join(work, '%05d.png'), '-i', wav],
        ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'medium', '-crf', '16'],
        ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
        ['-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out],
      ].flat(),
    );
    console.log(out);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
