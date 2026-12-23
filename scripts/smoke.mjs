#!/usr/bin/env node
// 可重复运行的冒烟脚本：检查控制台 API、工具目录与关键页面（无头 Chrome），
// 并对「更多工具」页做常用卡片 / 搜索 / 可读摘要 / 折叠 / 表单联动 / en-US 无中文等交互回归。
// 用法：node scripts/smoke.mjs [--base http://127.0.0.1:8780] [--no-ui] [--chrome <path>] [--locale zh-CN]
// 依赖：Node.js 22+（内置 fetch / WebSocket）；UI 检查需要本机安装 Chrome / Chromium / Edge。

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = process.argv.slice(2);
function flag(name, fallback = '') {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
}
const BASE = flag('--base', process.env.SMOKE_BASE || 'http://127.0.0.1:8780').replace(/\/+$/, '');
const LOCALE = flag('--locale', 'zh-CN');
const NO_UI = args.includes('--no-ui');
const CHROME = flag('--chrome', process.env.CHROME_PATH || '');

const ROUTES = [
  '/overview',
  '/chats',
  '/accounts',
  '/scheduled',
  '/stories',
  '/bulk',
  '/search',
  '/events',
  '/archive',
  '/audit',
  '/webhook',
  '/tools',
  '/settings',
  '/extras',
];

const results = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function apiCheck() {
  let health;
  try {
    health = await (await fetch(`${BASE}/api/health`)).json();
  } catch (error) {
    check('GET /api/health', false, String(error));
    return;
  }
  check('GET /api/health', health.ok === true, `${health.service || ''} ${health.version || ''}`.trim());

  let catalog;
  try {
    catalog = await (await fetch(`${BASE}/api/tools`)).json();
  } catch (error) {
    check('GET /api/tools', false, String(error));
    return;
  }
  const tools = Array.isArray(catalog.tools) ? catalog.tools : [];
  check('GET /api/tools returns catalog', tools.length > 0, `${tools.length} tools, sidecar ${catalog.server?.version || '?'}`);
  const names = new Set(tools.map((t) => t.name));
  check('catalog includes core tools', ['get_me', 'list_chats', 'send_message', 'get_messages'].every((n) => names.has(n)));

  const page = await fetch(`${BASE}/`);
  const html = await page.text();
  const bundle = html.match(/assets\/index-[A-Za-z0-9_-]+\.js/);
  check('GET / serves embedded app', page.ok && /<div id="root">/.test(html) && !!bundle, bundle ? bundle[0] : 'no bundle reference');
  if (bundle) {
    const asset = await fetch(`${BASE}/${bundle[0]}`);
    check('embedded JS bundle loads', asset.ok && (await asset.text()).length > 1000);
  }

  const cfg = await (await fetch(`${BASE}/api/config`)).json();
  check('GET /api/config', cfg && typeof cfg === 'object', `keys=${Object.keys(cfg || {}).length}`);
}

function findChrome() {
  if (CHROME) return existsSync(CHROME) ? CHROME : '';
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PROGRAMFILES && join(process.env.PROGRAMFILES, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Google/Chrome/Application/chrome.exe'),
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    process.env['PROGRAMFILES(X86)'] && join(process.env['PROGRAMFILES(X86)'], 'Microsoft/Edge/Application/msedge.exe'),
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) || '';
}

function killChrome(child) {
  if (!child || child.killed) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    } else {
      child.kill('SIGKILL');
    }
  } catch {
    // ignore cleanup errors
  }
}

async function uiCheck() {
  const chrome = findChrome();
  if (!chrome) {
    check('headless Chrome available', false, 'not found; pass --chrome <path> or --no-ui');
    return;
  }
  const port = 9300 + Math.floor(Math.random() * 400);
  const profileDir = mkdtempSync(join(tmpdir(), 'tdmcp-smoke-'));
  const child = spawn(
    chrome,
    [
      '--headless=new',
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profileDir}`,
      '--window-size=1440,1100',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const cleanup = () => {
    killChrome(child);
    try {
      rmSync(profileDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  };
  process.on('exit', cleanup);

  let wsUrl = '';
  for (let i = 0; i < 60; i += 1) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const target = list.find((t) => t.type === 'page');
      if (target?.webSocketDebuggerUrl) {
        wsUrl = target.webSocketDebuggerUrl;
        break;
      }
    } catch {
      // retry
    }
    await sleep(250);
  }
  if (!wsUrl) {
    check('headless Chrome devtools reachable', false, `port ${port}`);
    cleanup();
    return;
  }

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let seq = 0;
  const pending = new Map();
  const jsErrors = [];
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(JSON.stringify(msg.error)));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      jsErrors.push('exception: ' + (d.exception?.description || d.text || ''));
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      jsErrors.push('console.error: ' + msg.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
    }
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const waitFor = async (expression, timeout = 8000) => {
    const start = Date.now();
    while (Date.now() - start < timeout) {
      try {
        if (await evaluate(expression)) return true;
      } catch {
        // ignore
      }
      await sleep(150);
    }
    return false;
  };

  try {
    await send('Page.enable');
    await send('Runtime.enable');
    await send('Page.navigate', { url: `${BASE}/?__smoke=init` });
    await sleep(1200);
    await evaluate(`localStorage.setItem('tdmcp.locale', ${JSON.stringify(LOCALE)})`);
    for (let i = 0; i < ROUTES.length; i += 1) {
      const route = ROUTES[i];
      jsErrors.length = 0;
      await send('Page.navigate', { url: `${BASE}/?__smoke=${i + 1}#${route}` });
      await sleep(500);
      const rendered = await waitFor(
        `document.readyState === 'complete' && (document.querySelector('#root')?.innerText || '').trim().length > 20`,
        8000,
      );
      await sleep(700);
      const text = rendered ? await evaluate(`(document.querySelector('#root')?.innerText || '').trim()`) : '';
      const errorAlert = /加载失败|请求失败|调用失败|Failed to load|Something went wrong/.test(text);
      check(
        `page ${route}`,
        rendered && !errorAlert && jsErrors.length === 0,
        !rendered ? 'not rendered' : errorAlert ? 'error alert visible' : jsErrors.slice(0, 2).join(' | '),
      );
    }

    // ---- 交互回归：更多工具页（常用卡片 / 搜索 / 可读摘要 / 折叠 / 表单联动 / 英文无中文） ----
    const cardExpr = (name) =>
      `[...document.querySelectorAll('#root .tool-card')].find((c) => (c.querySelector('.ant-card-head-title')?.innerText || '').includes(${JSON.stringify(name)}))`;
    const setInputValue = (selector, value) =>
      evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
        setter.call(el, ${JSON.stringify(value)});
        el.dispatchEvent(new Event('input', { bubbles: true }));
        return true;
      })()`);
    const clickCollapseHeader = async (label) => {
      const clicked = await evaluate(`(() => {
        const header = [...document.querySelectorAll('#root .ant-collapse-header')].find((el) => (el.innerText || '').includes(${JSON.stringify(label)}));
        if (!header) return false;
        header.click();
        return true;
      })()`);
      await sleep(700);
      return clicked;
    };
    const pickSelectOption = async (cardTool, fieldLabel, optionMatcher) => {
      await evaluate(`(() => {
        const card = ${cardExpr(cardTool)};
        const item = card && [...card.querySelectorAll('.ant-form-item')].find((fi) => (fi.querySelector('.ant-form-item-label')?.innerText || '').includes(${JSON.stringify(fieldLabel)}));
        const selector = item && item.querySelector('.ant-select-selector');
        if (selector) selector.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        return !!selector;
      })()`);
      await sleep(350);
      const picked = await evaluate(`(() => {
        const options = [...document.querySelectorAll('.ant-select-item-option')].filter((el) => el.offsetParent !== null);
        const option = options.find((el) => (el.innerText || '').trim() === ${JSON.stringify(optionMatcher)});
        if (!option) return false;
        option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        option.click();
        return true;
      })()`);
      await sleep(350);
      return picked;
    };

    jsErrors.length = 0;
    await evaluate(`localStorage.setItem('tdmcp.locale', 'zh-CN')`);
    await send('Page.navigate', { url: `${BASE}/?__smoke=extras-zh#/extras` });
    const extrasReady = await waitFor(
      `!!document.querySelector('#extras-search') && (document.querySelector('#root')?.innerText || '').includes('常用功能')`,
      10000,
    );
    await sleep(600);
    const extrasText = extrasReady ? await evaluate(`document.querySelector('#root')?.innerText || ''`) : '';
    const scenarioTitles = ['查询用户资料', '翻译文字或消息', '发送投票', '查看投票结果', '搜索贴纸包'];
    check(
      'extras: common task cards visible',
      extrasReady && scenarioTitles.every((title) => extrasText.includes(title)),
      `${scenarioTitles.filter((title) => extrasText.includes(title)).length}/${scenarioTitles.length} titles`,
    );
    const collapseState = extrasReady
      ? await evaluate(`(() => {
          const root = document.querySelector('#root');
          const text = root?.innerText || '';
          return {
            active: root.querySelectorAll('.ant-collapse-item-active').length,
            hasAdvanced: text.includes('高级 / 开发者工具'),
            hasDanger: text.includes('危险操作（请谨慎）'),
            dangerToolVisible: text.includes('logout_account'),
            cards: root.querySelectorAll('.tool-card').length,
          };
        })()`)
      : null;
    check(
      'extras: advanced & danger collapsed by default',
      Boolean(
        collapseState &&
          collapseState.hasAdvanced &&
          collapseState.hasDanger &&
          collapseState.active === 0 &&
          !collapseState.dangerToolVisible,
      ),
      collapseState ? JSON.stringify(collapseState) : 'not ready',
    );

    await setInputValue('#extras-search', '翻译');
    await sleep(400);
    const searchText = await evaluate(`document.querySelector('#root')?.innerText || ''`);
    check(
      'extras: search filters tasks',
      searchText.includes('搜索“翻译”') &&
        searchText.includes('匹配的常用功能') &&
        searchText.includes('翻译文字或消息') &&
        !searchText.includes('查询用户资料'),
      searchText.includes('搜索“翻译”') ? 'ok' : 'search result missing',
    );
    await setInputValue('#extras-search', 'logout_account');
    await sleep(400);
    const dangerSearchText = await evaluate(`document.querySelector('#root')?.innerText || ''`);
    check(
      'extras: search lists risky tools separately',
      dangerSearchText.includes('匹配的危险操作') &&
        dangerSearchText.includes('logout_account') &&
        dangerSearchText.includes('可能造成不可恢复'),
      dangerSearchText.includes('匹配的危险操作') ? 'ok' : 'risky section missing',
    );
    await setInputValue('#extras-search', '');
    await sleep(400);
    const resetText = await evaluate(`document.querySelector('#root')?.innerText || ''`);
    check(
      'extras: clearing search restores default view',
      resetText.includes('常用功能') &&
        resetText.includes('高级 / 开发者工具') &&
        !resetText.includes('匹配的常用功能'),
      resetText.includes('常用功能') ? 'ok' : 'default view missing',
    );

    // 表单联动：send_poll 仅勾选测验时显示正确答案序号；投票场景带最近投票选择器
    const sendPollBefore = await evaluate(`(() => {
      const card = ${cardExpr('send_poll')};
      return card ? (card.innerText || '') : '';
    })()`);
    const quizPicked = await pickSelectOption('send_poll', '作为测验', '是');
    const sendPollAfter = await evaluate(`(() => {
      const card = ${cardExpr('send_poll')};
      return card ? (card.innerText || '') : '';
    })()`);
    await pickSelectOption('send_poll', '作为测验', '（默认）');
    check(
      'extras: send_poll shows correct_option only for quizzes',
      quizPicked && !sendPollBefore.includes('correct_option') && sendPollAfter.includes('correct_option'),
      `picked=${quizPicked} before=${sendPollBefore.includes('correct_option')} after=${sendPollAfter.includes('correct_option')}`,
    );
    const pollPickerState = await evaluate(`(() => {
      const card = ${cardExpr('get_poll_results')};
      if (!card) return null;
      return {
        hasPicker: (card.innerText || '').includes('从最近消息选择投票'),
        disabled: !!card.querySelector('.ant-select-disabled'),
      };
    })()`);
    check(
      'extras: poll scenario has recent-poll picker',
      Boolean(pollPickerState && pollPickerState.hasPicker && pollPickerState.disabled),
      pollPickerState ? JSON.stringify(pollPickerState) : 'card missing',
    );

    // 可读摘要 + 原始 JSON 折叠（search_stickers 只读、无需账号数据）
    const stickerFilled = await evaluate(`(() => {
      const card = ${cardExpr('search_stickers')};
      const input = card && card.querySelector('input, textarea');
      if (!input) return false;
      const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(proto, 'value').set;
      setter.call(input, 'cat');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    })()`);
    await sleep(200);
    await evaluate(`(() => {
      const card = ${cardExpr('search_stickers')};
      const btn = card && [...card.querySelectorAll('button')].find((b) => b.classList.contains('ant-btn-primary'));
      if (btn) btn.click();
      return !!btn;
    })()`);
    const summaryReady = await waitFor(
      `(() => {
        const card = ${cardExpr('search_stickers')};
        const sum = card && card.querySelector('.scenario-summary');
        return !!sum && (sum.innerText || '').trim().length > 0;
      })()`,
      20000,
    );
    const summaryState = summaryReady
      ? await evaluate(`(() => {
          const card = ${cardExpr('search_stickers')};
          return {
            summaryText: (card.querySelector('.scenario-summary')?.innerText || '').trim().slice(0, 80),
            hasPre: !!card.querySelector('pre.code'),
            toggle: [...card.querySelectorAll('button')].some((b) => (b.innerText || '').includes('查看原始结果')),
          };
        })()`)
      : null;
    check(
      'extras: readable summary renders',
      Boolean(stickerFilled && summaryReady && summaryState && summaryState.summaryText.length > 0),
      summaryState ? summaryState.summaryText.replace(/\n/g, ' ') : 'no summary',
    );
    check(
      'extras: raw JSON collapsed until toggled',
      Boolean(summaryState && !summaryState.hasPre && summaryState.toggle),
      summaryState ? JSON.stringify({ hasPre: summaryState.hasPre, toggle: summaryState.toggle }) : 'no state',
    );
    let rawShown = false;
    if (summaryState && summaryState.toggle) {
      await evaluate(`(() => {
        const card = ${cardExpr('search_stickers')};
        const btn = [...card.querySelectorAll('button')].find((b) => (b.innerText || '').includes('查看原始结果'));
        if (btn) btn.click();
        return !!btn;
      })()`);
      rawShown = await waitFor(
        `(() => {
          const card = ${cardExpr('search_stickers')};
          return !!(card && card.querySelector('pre.code'));
        })()`,
        4000,
      );
    }
    check('extras: raw JSON expands on toggle', rawShown);

    // 高级 / 危险折叠面板展开
    const advClicked = await clickCollapseHeader('高级 / 开发者工具');
    const advText = await evaluate(`document.querySelector('#root')?.innerText || ''`);
    check(
      'extras: advanced panel expands to topic tabs',
      advClicked &&
        advText.includes('论坛话题') &&
        advText.includes('故事与相册') &&
        advText.includes('get_forum_topics_by_id'),
      advClicked ? 'expanded' : 'header not found',
    );
    const dangerClicked = await clickCollapseHeader('危险操作（请谨慎）');
    const dangerPanelText = await evaluate(`document.querySelector('#root')?.innerText || ''`);
    check(
      'extras: danger panel expands with warning',
      dangerClicked && dangerPanelText.includes('可能造成不可恢复') && dangerPanelText.includes('logout_account'),
      dangerClicked ? 'expanded' : 'header not found',
    );

    // en-US 页面不含中文
    await evaluate(`localStorage.setItem('tdmcp.locale', 'en-US')`);
    await send('Page.navigate', { url: `${BASE}/?__smoke=extras-en#/extras` });
    const enReady = await waitFor(
      `!!document.querySelector('#extras-search') && (document.querySelector('#root')?.innerText || '').includes('Common tasks')`,
      10000,
    );
    await sleep(500);
    const enText = enReady ? await evaluate(`document.querySelector('#root')?.innerText || ''`) : '';
    const cjk = (enText.match(/[\u4e00-\u9fff]/g) || []).length;
    check(
      'extras: en-US page has no Chinese text',
      enReady && cjk === 0 && enText.includes('Look up user profile') && enText.includes('Advanced / developer tools'),
      enReady ? `cjk=${cjk}` : 'not ready',
    );
    await evaluate(`localStorage.setItem('tdmcp.locale', 'zh-CN')`);

    // 事件页：监听全部账号 / 回放缓冲区控件
    await send('Page.navigate', { url: `${BASE}/?__smoke=events-ui#/events` });
    const eventsReady = await waitFor(`(document.querySelector('#root')?.innerText || '').includes('事件游标')`, 8000);
    await sleep(500);
    const eventsText = eventsReady ? await evaluate(`document.querySelector('#root')?.innerText || ''`) : '';
    check(
      'events: all-accounts and replay controls present',
      eventsReady && eventsText.includes('监听全部账号') && eventsText.includes('回放缓冲区'),
      eventsReady ? 'ok' : 'not ready',
    );
    check(
      'extras: no JS errors during interaction checks',
      jsErrors.length === 0,
      jsErrors.slice(0, 2).join(' | '),
    );
  } finally {
    try {
      ws.close();
    } catch {
      // ignore
    }
    cleanup();
  }
}

await apiCheck();
if (NO_UI) {
  console.log('UI checks skipped (--no-ui)');
} else {
  await uiCheck();
}
const failed = results.filter((r) => !r.ok);
console.log(`\nSUMMARY ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
