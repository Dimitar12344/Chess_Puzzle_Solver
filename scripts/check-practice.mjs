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
    await request(session + '/window/rect', { width: 1280, height: 850 });
    const point = async sq => run(`
      const r = document.querySelector('#board [data-sq="' + arguments[0] + '"]').getBoundingClientRect();
      return { type: 'pointerMove', x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), duration: 40 };
    `, sq);
    async function draw(from, to = from, button = 2) {
      await request(session + '/actions', { actions: [{
        type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' },
        actions: [await point(from), { type: 'pointerDown', button }, await point(to), { type: 'pointerUp', button }],
      }] });
    }
    async function checkMarks(squares, arrows) {
      const counts = await run(`return ['rect','path'].map(tag => document.querySelectorAll('#board .annotations ' + tag).length)`);
      if (counts[0] !== squares || counts[1] !== arrows) throw Error('Unexpected annotations ' + counts);
    }
    await draw(0);
    await draw(0, 51);
    await checkMarks(1, 1);
    await run("document.querySelector('#flip').click()");
    if (await run("return document.querySelector('#board .annotations rect').getAttribute('x')") !== '702')
      throw Error('Highlight did not flip with a1');
    await draw(0, 51);
    await checkMarks(1, 0);
    await draw(0);
    await checkMarks(0, 0);
    await draw(0, 112);
    await draw(34, 34, 0);
    await checkMarks(0, 0);
    await draw(34);
    await run("document.querySelector('#flip').click(); document.querySelector('#reset').click()");
    await checkMarks(0, 0);
    console.log('Board annotations passed in Chrome');

    const click = id => run('document.getElementById(arguments[0]).click()', id);
    async function verifyStreak(count) {
      const actual = await run("return document.getElementById('streak').textContent");
      if (actual !== String(count)) throw Error(`Expected streak ${count}, got ${actual}`);
    }
    async function waitFor(selector) {
      for (let i = 0; i < 100; i++) {
        if (await run('return !!document.querySelector(arguments[0])', selector)) return;
        await wait(50);
      }
      throw Error('Missing ' + selector);
    }
    const enterNumber = async (value, key = '\uE007') => {
      await run("const field = document.querySelector('#sample'); field.focus(); field.select()");
      const actions = [...value + key].flatMap(value => [{ type: 'keyDown', value }, { type: 'keyUp', value }]);
      await request(session + '/actions', { actions: [{ type: 'key', id: 'keyboard', actions }] });
    };
    const active = () => run("return document.querySelector('#trail [aria-current]').textContent");
    await enterNumber('552');
    if (await active() !== '552') throw Error('Could not open last puzzle');
    for (const wrong of ['0', '553', '2.5', 'abc']) {
      await enterNumber(wrong);
      if (await active() !== '552' || await run("return document.querySelector('#sample').validity.valid"))
        throw Error('Invalid puzzle number accepted: ' + wrong);
    }
    await enterNumber('7', '\uE00C');
    if (await run("return document.querySelector('#sample').value") !== '552') throw Error('Escape failed');
    await enterNumber('6', '');
    await run("document.querySelector('#puzzle-jump button').click()");
    if (await active() !== '6') throw Error('Go button failed');
    await enterNumber('1');
    if (await active() !== '1') throw Error('Could not return to puzzle 1');
    console.log('Puzzle number entry, bounds, Escape and Go button passed');
    await verifyStreak(0);
    await draw(0, 0, 0);
    await draw(112, 112, 0); // click-to-move Ra8#
    await verifyStreak(1);
    const motion = await run(`
      document.querySelector('#prev').click();
      const sprite = document.querySelector('#board .travelling');
      const slide = sprite?.getAnimations()[0];
      if (!slide) return false;
      slide.pause();
      slide.currentTime = slide.effect.getTiming().duration / 2;
      const rect = sprite.getBoundingClientRect();
      const board = document.querySelector('#board').getBoundingClientRect();
      const y = (rect.y + rect.height / 2 - board.y) / board.height;
      document.querySelector('#next').click();
      return y > 1/16 && y < 15/16 && document.querySelectorAll('#board .travelling').length === 1;
    `);
    if (!motion) throw Error('Missing or interrupted replay animation');
    await wait(400);
    if (!(await run(`return !document.querySelector('#board .travelling') &&
      getComputedStyle(document.querySelector('#board [data-sq="112"] .pc')).opacity === '1'`)))
      throw Error('Piece did not settle');
    console.log('Smooth replay, interruption and final piece visibility passed');
    await click('reset');
    await draw(0, 112, 0);
    await verifyStreak(1);
    await request(session + '/refresh', {});
    await verifyStreak(1);
    await click('hint');
    await waitFor('.sq.hint');
    await draw(19, 3, 0); // ...Rd1# with a hint
    await waitFor('#banner:not([hidden])');
    await verifyStreak(1);
    await click('reset');
    await draw(19, 3, 0);
    await verifyStreak(2);
    await click('reset');
    await draw(19, 35, 0); // ...Rd3 misses mate
    await waitFor('.sq.bad');
    await verifyStreak(0);
    await click('reset');
    await click('solve');
    await waitFor('#banner:not([hidden])');
    await verifyStreak(0);
    console.log('Streak credit, repeat, reload, hint, wrong move and solution checks passed');
    const ladder = await run("return document.querySelector('#progress').value");
    await click('daily');
    await waitFor('#generator:not([open])');
    if (!(await run("return document.querySelector('#tier').textContent.startsWith('Daily')")))
      throw Error('Daily puzzle did not open');
    for (let turn = 1; turn <= 4; turn++) {
      await click('solve');
      if (turn < 4) await waitFor('#line .mv:nth-of-type(' + turn * 2 + ')');
      else await waitFor('#banner:not([hidden])');
    }
    if (!(await run(`return document.querySelectorAll('#line .mv').length === 7 &&
      document.querySelector('#progress').value === arguments[0] &&
      !document.querySelector('#daily').classList.contains('solved')`, ladder)))
      throw Error('Daily demonstration length or completion credit incorrect');
    await click('banner-next');
    console.log('Verified four player moves in the daily puzzle');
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
        if (open || selected !== '' || !status.includes('Stockfish')) throw Error(mode + ' ' + message);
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
