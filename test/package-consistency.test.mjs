import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
import {findChromium} from '../native/checkin-browser.mjs';

const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const readJson=async name=>JSON.parse(await readFile(join(root,name),'utf8'));

// 部署文档承诺 start.sh / start.cmd / launcher.mjs 可用，npm tarball 必须真的带上。
test('package.json.files 覆盖独立网关启动文件',async()=>{
 const pkg=await readJson('package.json');
 for(const name of ['launcher.mjs','start.sh','start.cmd','start.command','stop.sh','stop.cmd','stop.command','scripts/','test/'])assert(pkg.files.includes(name),name+' 未列入 files');
});

// docs 里写的 npm start / npm stop / npm run doctor / npm run secure-cloud 必须有对应脚本。
test('package.json.scripts 与部署文档命令一致',async()=>{
 const pkg=await readJson('package.json');
 for(const name of ['start','stop','status','doctor','secure-cloud'])assert.equal(typeof pkg.scripts[name],'string',name+' 脚本缺失');
 assert.match(pkg.scripts.start,/launcher\.mjs start/);
 assert.match(pkg.scripts.stop,/launcher\.mjs stop/);
});

// 注册表图标必须指向仓库里真实存在的本地资源。
test('registry-entry.json 图标指向存在的 assets/icon.png',async()=>{
 const entry=await readJson('registry-entry.json');
 const path=new URL(entry.icon).pathname;
 const rel=path.split('/main/')[1];
 assert.equal(rel,'assets/icon.png');
 assert(existsSync(join(root,rel)));
});

// 反向代理文档与代码使用同一个令牌头。
test('云端文档不再使用失效的 X-Doubao-Proxy-Token',async()=>{
 const doc=await readFile(join(root,'docs/cloud/README.md'),'utf8');
 assert(!doc.includes('X-Doubao-Proxy-Token'));
 assert(doc.includes('X-Doubao-Egg-Token'));
});

// 显式指定的浏览器绝对路径必须被 findChromium 优先采用。
test('findChromium 优先采用 DW_CHROME_BIN',()=>{
 const bin=findChromium({DW_CHROME_BIN:process.execPath});
 assert.equal(bin,process.execPath);
});

// 注册表版本必须与 package.json 同步，避免市场缓存判断失效。
test('registry-entry.json 版本号与 package.json 一致',async()=>{
 const pkg=await readJson('package.json');
 const entry=await readJson('registry-entry.json');
 assert.equal(entry.version,pkg.version);
});
