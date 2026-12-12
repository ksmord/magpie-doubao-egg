// SPDX-FileCopyrightText: 2026 magpie-doubao-egg contributors
// SPDX-License-Identifier: AGPL-3.0-only
// 冷启三处优化：连接退避、enable 并行、cookie 并行。
import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatBrowser} from '../native/chat-browser.mjs';

// 记录调用顺序与时机的假 CDP。
function traceCdp(order) {
  return {
    ws: {readyState: 1},
    async send(method, params = {}) {
      order.push({method, t: Date.now()});
      if (method === 'Network.setCookie') {
        // 模拟每条 cookie 10ms：串行会累加，并行则总耗时接近 10ms。
        await new Promise(r => setTimeout(r, 10));
      }
      if (method === 'Runtime.evaluate') return {result: {value: 1}};
      return {};
    }
  };
}

test('setCookies 并行：多条 cookie 总耗时不随条数线性增长', async () => {
  const cb = createChatBrowser({chromium: '/bin/true'});
  cb.ready = true;
  cb.cdp = traceCdp([]);
  const header = Array.from({length: 8}, (_, i) => 'c' + i + '=v' + i).join('; ');

  const t0 = Date.now();
  await cb.setCookies(header);
  const cost = Date.now() - t0;

  // 串行 8×10=80ms；并行应接近 10ms。
  assert.ok(cost < 60, '8 条 cookie 应并行，实测 ' + cost + 'ms');
});

test('waitReady 在 readyState 就绪后立即返回，探测间隔小于旧 250ms', async () => {
  const order = [];
  const cb = createChatBrowser({chromium: '/bin/true'});
  cb.ready = true;
  cb.cdp = traceCdp(order);
  // 前两次未就绪，第三次就绪。
  let n = 0;
  cb.cdp.send = async (method, params = {}) => {
    order.push({method, t: Date.now()});
    if (String(params.expression || '').includes('readyState')) {
      n++;
      return {result: {value: n >= 3 ? 1 : 0}};
    }
    return {};
  };
  const t0 = Date.now();
  await cb.waitReady(2000);
  const cost = Date.now() - t0;
  assert.ok(cost < 150, '三轮探测应远快于 3×250ms，实测 ' + cost + 'ms');
});

test('创建实例默认参数符合当前口径', () => {
  const cb = createChatBrowser({chromium: '/bin/true'});
  assert.equal(cb.pollMinMs, 25);
  assert.equal(cb.pollMaxMs, 100);
  assert.equal(cb.firstByteMs, 90000);
  assert.equal(cb.stallMs, 120000);
  assert.equal(cb.readyWaitMs, 6000);
  assert.equal(cb.navWaitMs, 5000);
});

test('waitReady 要求签名器就位：只有 readyState=complete 但 fetch 仍是原生时不得放行', async () => {
  const cb = createChatBrowser({chromium: '/bin/true', pollMinMs: 5});
  cb.ready = true;
  let n = 0;
  cb.cdp = {
    ws: {readyState: 1},
    async send(method, params = {}) {
      const expr = String(params.expression || '');
      if (!expr.includes('readyState')) return {};
      n++;
      // 前两拍：页面已 complete 但签名器未装（fetch 还是 [native code]）-> 必须返回 0
      // 第三拍起：签名器就位 -> 返回 1
      return {result: {value: n >= 3 ? 1 : 0}};
    }
  };
  const t0 = Date.now();
  await cb.waitReady(2000);
  const cost = Date.now() - t0;
  assert.ok(n >= 3, '必须多探几拍，实际探测 ' + n + ' 次');
  assert.ok(cost < 200, '应很快收敛，实测 ' + cost + 'ms');
});

test('waitReady 表达式包含签名器判定（防止退回只判 readyState）', async () => {
  const cb = createChatBrowser({chromium: '/bin/true'});
  cb.ready = true;
  let captured = '';
  cb.cdp = {
    ws: {readyState: 1},
    async send(method, params = {}) {
      captured = String(params.expression || '');
      return {result: {value: 1}};
    }
  };
  await cb.waitReady(500);
  assert.ok(captured.includes('readyState'), '应判 readyState');
  assert.ok(captured.includes('native code'), '应判签名器是否替换了原生 fetch');
  assert.ok(captured.includes('window.bdms') || captured.includes('fetch'), '应涉及签名器信号');
});
