#!/usr/bin/env node
import { copyFile, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const pkg = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const args = process.argv.slice(2)
if (args.length === 1 && args[0] === '--version') {
  console.log(pkg.version)
} else if (args.length === 2 && args[0] === '--extract' && args[1]) {
  const folder = resolve(args[1])
  try {
    await mkdir(folder)
    for (const file of ['package.json', 'README.md', ...pkg.files]) {
      const target = join(folder, file)
      await mkdir(dirname(target), { recursive: true })
      await copyFile(join(root, file), target)
    }
    console.log('请在 DSH 的「插件 → 添加插件」中粘贴以下本地目录并安装。')
    console.log(folder)
  } catch (error) {
    console.error(error.code === 'EEXIST' ? '目标目录已存在，请指定新目录。' : error.message)
    process.exitCode = 1
  }
} else {
  if (args.length && !(args.length === 1 && ['--help', '-h'].includes(args[0]))) process.exitCode = 1
  console.log('请在 DSH 的「插件 → 添加插件」中粘贴以下 npm 包名，安装后刷新页面。')
  console.log(pkg.name)
  console.log('导出本地安装目录：npx ' + pkg.name + ' --extract ./workflow-plugin')
}
