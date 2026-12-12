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
