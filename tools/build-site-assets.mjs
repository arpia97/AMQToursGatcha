import { cp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import postcss from 'postcss';
import pxToRem from 'postcss-pxtorem';

const source = fileURLToPath(new URL('../public/', import.meta.url));
const output = fileURLToPath(new URL('../.generated/site/', import.meta.url));

// Only the generated bundle is replaced. Deployments must drop retired assets.
await rm(output, { recursive: true, force: true });
await cp(source, output, { recursive: true });

// The Gacha and Play shells share a 14px design base. Leave hairlines,
// breakpoint conditions, and the independently styled Patreon return page alone.
for (const file of await readdir(output, { recursive: true })) {
  if (!file.endsWith('.css') || file === 'patreon-return.css') continue;
  const path = join(output, file);
  const result = await postcss([
    pxToRem({ rootValue: 14, propList: ['*'], minPixelValue: 2, mediaQuery: false }),
  ]).process(await readFile(path, 'utf8'), { from: path, map: false });
  await writeFile(path, result.css);
}
