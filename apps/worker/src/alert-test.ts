// Sends one message to every place that is set up: levi alerts test
import { loadConfig } from './config.ts';
import { channels } from './notifier.ts';

const all = channels(loadConfig());
if (!all.length) {
  console.error('No place for alerts is set up yet. Run "levi alerts setup"');
  process.exit(1);
}
for (const { name, send } of all) {
  try {
    await send('Levi: this is a test. Alerts arrive here.');
    console.log(`Sent a test message to ${name}`);
  } catch (error) {
    console.error(`${name} did not take the message:`, (error as Error).message);
    process.exitCode = 1;
  }
}
