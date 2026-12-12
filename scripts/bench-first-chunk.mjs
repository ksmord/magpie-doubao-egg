// 对照测量：同一组假 CDP 场景，比较旧恒定 250ms 与新自适应轮询的首字耗时。
// 用法：node scripts/bench-first-chunk.mjs
// 不做真实网络请求，只用假 CDP 模拟「第 N 拍开始有字」。
import {createChatBrowser} from '../native/chat-browser.mjs';

const cookie = {cookieHeader: 'sessionid=bench'};

function makeCdp({readyAtPoll}) {
  let polls = 0;
  return {
    ws: {readyState: 1},
    calls: [],
    async send(method, params = {}) {
      this.calls.push(method);
      if (method === 'Network.setCookie' || method === 'Page.navigate') return {};
      const expr = String(params.expression || '');
      if (expr.includes('readyState')) return {result: {value: 1}};
      if (expr.includes('len:')) {
        polls++;
        const on = polls >= readyAtPoll;
        return {result: {value: {len: on ? 8 : 0, done: on, error: null, status: 0}}};
      }
      if (expr.includes('.text.slice(')) return {result: {value: 'benchmark'}};
      return {result: {value: true}};
    }
  };
}

async function run(opts, readyAtPoll) {
  const events = [];
  const cb = createChatBrowser({chromium: '/bin/true', ...opts, onTiming: e => events.push(e)});
  cb.ready = true;
  cb.cdp = makeCdp({readyAtPoll});
  const t0 = Date.now();
  const res = await cb.chat(cookie, {q: 1});
  for await (const _ of res.body) { /* drain */ }
  const total = Date.now() - t0;
  const first = events.find(e => e.phase === 'first-chunk');
  return {total, firstChunk: first ? first.ms : null, polls: first ? first.polls : null};
}

const cases = [
  ['第2拍出字（最坏情况下的首字延迟）', 2],
  ['第5拍出字', 5],
  ['第10拍出字', 10],
];

for (const [name, n] of cases) {
  // 旧行为等价物：pollMin=pollMax=250
  const oldR = await run({pollMinMs: 250, pollMaxMs: 250}, n);
  // 新行为：25 -> 250 退避
  const newR = await run({pollMinMs: 25, pollMaxMs: 250}, n);
  console.log(name);
  console.log('  旧(恒定250ms): 首字=' + oldR.firstChunk + 'ms 总=' + oldR.total + 'ms 轮询=' + oldR.polls);
  console.log('  新(25→250退避): 首字=' + newR.firstChunk + 'ms 总=' + newR.total + 'ms 轮询=' + newR.polls);
}
