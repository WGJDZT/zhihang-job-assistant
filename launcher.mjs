import { spawn } from 'node:child_process'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('.', import.meta.url))
async function ready() {
  try {
    const r = await fetch('http://127.0.0.1:4318/', { signal: AbortSignal.timeout(1200) })
    if (r.ok && (await r.text()).includes('职航 · 简历投递助手')) return true
    console.error('Port 4318 is already in use by another program.')
    process.exit(1)
  } catch {
    return false
  }
}
if (!(await ready())) {
  const app = spawn(process.execPath, ['server/index.mjs'], {
    cwd: root,
    env: { ...process.env, PORT: '4318' },
    windowsHide: true,
    detached: true,
    stdio: 'ignore',
  })
  app.unref()
  for (let n = 0; n < 60; n++) {
    await sleep(200)
    if (await ready()) process.exit(0)
    if (app.exitCode !== null) break
  }
  console.error('Could not start the server. Run npm start in the project folder for details.')
  process.exit(1)
}
