import { copyFile, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const source = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const name = 'dsh-plugin-visual-workflow'
await mkdir(join(root, '.tmp'), { recursive: true })
const out = await mkdtemp(join(root, '.tmp', 'npm-bundle-'))
const files = [
  'bin/workflow.mjs', 'cordis.patch.yml', 'src/client/client.js',
  'assets/icon.svg', 'locale/en.json', 'locale/zh.json', 'docs/DETAIL.md',
  ...['workflow-editor', 'chat-workflow-preview', 'chat-workflow-result'].map(id => 'docs/images/' + id + '.png'),
  ...[
    'index', 'common', 'workflow', 'storage', 'catalog', 'prompt',
    'orchestrator', 'subagents', 'command', 'generator', 'captain-tool', 'ui-events',
  ].map(id => 'src/host/' + id + '.js'),
]
for (const file of files) {
  const target = join(out, file)
  await mkdir(dirname(target), { recursive: true })
  if (file === 'cordis.patch.yml' || file === 'src/client/client.js') {
    const body = await readFile(join(root, file), 'utf8')
    if (!body.includes(source.name)) throw new Error('Missing local package ID in ' + file)
    await writeFile(target, body.replaceAll(source.name, name))
  } else {
    await copyFile(join(root, file), target)
  }
}
const readme = await readFile(join(root, 'README.md'), 'utf8')
await writeFile(join(out, 'README.md'), readme.split('## 开发与验证')[0].trimEnd() + '\n')
const manifest = {
  name, version: source.version, description: source.description, type: source.type,
  repository: { type: 'git', url: 'git+https://github.com/qutten/dsh-visual-workflow.git' },
  bin: { [name]: 'bin/workflow.mjs' }, exports: source.exports,
  files, engines: source.engines, dsh: source.dsh,
  publishConfig: { access: 'public', registry: 'https://registry.npmjs.org/' },
}
await writeFile(join(out, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
console.log(out)
