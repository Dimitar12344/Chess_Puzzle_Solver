// Exercise the deployed bundle, including both nested workers, on the Ubuntu runner.
import { spawn } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { preview } from 'vite';

if (process.env.GITHUB_ACTIONS === 'true') await smoke();

async function smoke() {
  const server = await preview({ preview: { host: '127.0.0.1', port: 4173, strictPort: true } });
  const driver = spawn('chromedriver', ['--port=9515'], { stdio: 'inherit' });
  let session;
  async function request(path, body, method = 'POST') {
    const res = await fetch('http://127.0.0.1:9515/session' + path, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const { value } = await res.json();
    if (!res.ok) throw Error(JSON.stringify(value));
    return value;
  }
  try {
    for (let i = 0; i < 40; i++) {
      if (await fetch('http://127.0.0.1:9515/status').catch(() => false)) break;
      await wait(100);
    }
    session = '/' + (await request('', { capabilities: { alwaysMatch: {
      browserName: 'chrome', 'goog:chromeOptions': { args: ['--headless=new', '--disable-dev-shm-usage'] },
    } } })).sessionId;
    await request(session + '/url', { url: 'http://127.0.0.1:4173/' });
    const run = (script, ...args) => request(session + '/execute/sync', { script, args });
    for (const mode of ['short', 'long', 'material']) {
      await run(`
        document.querySelector('#generate').click();
        document.querySelector('#gen-mode').value = arguments[0];
        document.querySelector('#gen-start').click();
      `, mode);
      for (let i = 0; i < 200; i++) {
        await wait(250);
        const [busy, open, message, selected, status] = await run(`
          const el = id => document.getElementById(id);
          return [el('gen-start').disabled, el('generator').open, el('gen-status').textContent,
                  el('sample').value, el('status').textContent];
        `);
        if (busy && i < 199) continue;
        if (open || selected !== 'practice' || !status.includes('Stockfish')) throw Error(mode + ' ' + message);
        console.log('Verified browser practice', mode, status);
        break;
      }
    }
  } finally {
    if (session) await request(session, undefined, 'DELETE').catch(() => {});
    driver.kill();
    server.httpServer.close();
  }
}
