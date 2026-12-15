// Prepare source uploads for Vercel without environment files, local output or credentials.
import { readFile, writeFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const [mode, input, output, offsetText] = process.argv.slice(2);
if (mode === 'read') {
  const serialized = await readFile(input, 'utf8');
  const offset = Number(offsetText);
  const length = Number(output);
  if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1) throw new Error('Invalid chunk boundaries.');
  process.stdout.write(serialized.slice(offset, offset + length));
} else if (mode === 'prepare') {
  const root = path.resolve(input);
  const files = [];
  const add = async (relative) => files.push({ file: relative, data: (await readFile(path.join(root, relative))).toString('base64'), encoding: 'base64' });
  const walk = async (relative) => {
    for (const entry of await readdir(path.join(root, relative), { withFileTypes: true })) {
      if (entry.name === 'test' || /\.(test|spec)\./.test(entry.name)) continue;
      const file = relative + '/' + entry.name;
      if (entry.isDirectory()) await walk(file); else if (entry.isFile()) await add(file);
    }
  };
  await walk('src');
  await walk('public');
  const rootFiles = new Set(['package.json', 'package-lock.json', 'index.html', 'vite.config.ts', 'vercel.json', 'components.json', 'tsconfig.json', 'tsconfig.app.json', 'tsconfig.node.json', 'postcss.config.js', 'tailwind.config.js', 'tailwind.config.ts']);
  for (const entry of await readdir(root, { withFileTypes: true })) if (entry.isFile() && rootFiles.has(entry.name)) await add(entry.name);
  const serialized = JSON.stringify(files);
  await writeFile(output, serialized);
  console.log(JSON.stringify({ files: files.length, characters: serialized.length, output }));
} else throw new Error('Use prepare <repository> <output> or read <artifact> <length> <offset>.');
