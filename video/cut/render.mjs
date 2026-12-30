// Draws the film frame by frame in Chrome and joins it with the sound: node video/cut/render.mjs [out.mp4]
// node video/cut/render.mjs --stills <folder> 1.5 3.2 ...   saves single pictures instead.
// CHROME=/path/to/chrome uses another browser than the installed Google Chrome.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import './timing.js';

const here = import.meta.dirname;
const { chromium } = createRequire(path.join(here, '../../apps/web/package.json'))('playwright-core');
const FPS = 60;
const WORKERS = Number(process.env.WORKERS) || Math.max(2, availableParallelism());
// The shutter is open for half of each frame, as in a film camera. Fast things are seen at up to this many moments of it.
const SHUTTER = 0.5 / FPS;
const MOMENTS = 20;
const PIXELS = 5;
// Pictures are taken larger and then made smaller, so that thin tilted lines stay smooth.
const SCALE = 2;

async function run(command, argv) {
  const [code] = await once(spawn(command, argv, { stdio: ['ignore', 'ignore', 'inherit'] }), 'exit');
  if (code) throw new Error(`${command} stopped with code ${code}`);
}

/** A browser of its own: pages of one browser would share a thread. */
async function open() {
  const chrome = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
  const browser = await chromium.launch({ ...chrome, args: ['--allow-file-access-from-files', '--force-color-profile=srgb', '--font-render-hinting=none'] });
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: SCALE });
  page.on('pageerror', (error) => {
    console.error(error);
    process.exitCode = 1;
  });
  await page.goto(`${pathToFileURL(path.join(here, 'index.html'))}#render`);
  await page.evaluate(() => ready);
  const session = await page.context().newCDPSession(page);
  const shoot = async (t) => {
    await page.evaluate((s) => FILM.seek(s), t);
    const { data } = await session.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
    return Buffer.from(data, 'base64');
  };
  const distance = (t) => page.evaluate(([a, b]) => FILM.distance(a, b), [t, SHUTTER]);
  /** One frame, as a camera would see it. */
  async function frame(t, file) {
    const moments = Math.max(1, Math.min(MOMENTS, Math.ceil((await distance(t)) / PIXELS)));
    const part = (i) => file.replace('.png', `-${String(i).padStart(2, '0')}.part.png`);
    for (let i = 0; i < moments; i++) await writeFile(part(i), await shoot(t + (SHUTTER * i) / moments));
    await run('ffmpeg', ['-y', '-v', 'error', '-i', file.replaceAll('%', '%%').replace('.png', '-%02d.part.png'), '-vf', `scale=1920:1080:flags=area,format=gbrp,tmix=frames=${moments},select=eq(n\\,${moments - 1}),format=rgb24`, '-frames:v', '1', '-update', '1', '-compression_level', '1', file]);
    await Promise.all(Array.from({ length: moments }, (_, i) => rm(part(i))));
  }
  return { frame, close: () => browser.close() };
}
/** Gives every job to the next worker that is free. */
async function each(jobs, work) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(WORKERS, jobs.length) }, async () => {
      const { frame, close } = await open();
      while (next < jobs.length) await work(frame, jobs[next++]);
      await close();
    }),
  );
}

const args = process.argv.slice(2);
if (args[0] === '--stills') {
  const [, folder, ...times] = args;
  await mkdir(folder, { recursive: true });
  await each(times.map(Number), (frame, t) => frame(t, path.join(path.resolve(folder), `${t.toFixed(3).padStart(6, '0')}.png`)));
} else {
  const out = path.resolve(args[0] ?? path.join(here, 'levi-the-cut.mp4'));
  const work = await mkdtemp(path.join(tmpdir(), 'levi-cut-'));
  try {
    const wav = path.join(work, 'sound.wav');
    const sound = run(process.execPath, [path.join(here, 'sound.mjs'), wav]);
    const frames = Array.from({ length: Math.round(T.length * FPS) }, (_, i) => i);
    let done = 0;
    await each(frames, async (frame, i) => {
      await frame(i / FPS, path.join(work, `${String(i).padStart(5, '0')}.png`));
      if (++done % 300 === 0) console.log(`${done} of ${frames.length} frames`);
    });
    await sound;
    await run(
      'ffmpeg',
      [
        ['-y', '-v', 'error', '-framerate', `${FPS}`, '-i', path.join(work, '%05d.png'), '-i', wav],
        ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-tune', 'animation'],
        ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'],
        ['-c:a', 'aac', '-b:a', '256k', '-shortest', '-movflags', '+faststart', out],
      ].flat(),
    );
    console.log(out);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}
