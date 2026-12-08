import { cp, readFile, readdir, mkdir, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const root=resolve('extension');
const manifest=JSON.parse(await readFile(join(root,'manifest.json'),'utf8'));
await mkdir('dist',{recursive:true});
const pkg=JSON.parse(await readFile('package.json','utf8'));
const output=resolve('dist',`local-tab-vault-${pkg.version}`); // 시험판은 package.json의 -testN
await rm(output,{recursive:true,force:true});
await cp(root,output,{recursive:true});
const entries=await readdir(output);
if(!entries.includes('manifest.json') || JSON.parse(await readFile(join(output,'manifest.json'),'utf8')).version!==manifest.version)throw Error('Folder export verification failed');
console.log(`Exported ${entries.length} extension files to ${output}`);

// .xpi(= zip, 폴더 안 파일이 맨 위) 같이 만듦: 파이어폭스 계열은 이 파일 하나로 설치
import { readFile as rf, writeFile, stat } from 'node:fs/promises';
import { deflateRawSync, crc32 } from 'node:zlib';
async function walk(dir, pre = '') { const out = []; for (const e of await readdir(dir, { withFileTypes: true })) { const rel = pre + e.name; if (e.isDirectory()) out.push(...await walk(join(dir, e.name), rel + '/')); else out.push(rel); } return out.sort(); }
const files = await walk(output), locals = [], central = []; let off = 0;
for (const name of files) {
  const data = await rf(join(output, name)), comp = deflateRawSync(data, { level: 9 }), crc = crc32(data), nb = Buffer.from(name, 'utf8');
  const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8); h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); h.writeUInt32LE(crc, 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(nb.length, 26);
  const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10); c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(nb.length, 28); c.writeUInt32LE(off, 42);
  locals.push(h, nb, comp); central.push(c, nb); off += 30 + nb.length + comp.length;
}
const cd = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
const xpi = `${output}.xpi`; await writeFile(xpi, Buffer.concat([...locals, cd, end]));
console.log(`Packed ${files.length} files to ${xpi} (${(await stat(xpi)).size} bytes)`);
