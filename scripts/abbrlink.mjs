#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Dragonfly 内置永久短链（abbrlink）生成与双语同步工具：
// 扫描博文目录，为缺失 abbrlink 的 .md/.mdx 自动生成无碰撞 CRC32 十六进制短链并安全写回 Front-matter，
// 同时自动让同 translation_key（或同相对路径）的多语言译文共享同一 abbrlink。
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as yaml from 'js-yaml'

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
    }
    table[i] = c >>> 0
  }
  return table
})()

export function crc32Hex (input) {
  const buf = Buffer.from(String(input ?? ''), 'utf8')
  let crc = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8)
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16)
}

export function formatAbbrlinkValue (code) {
  const str = String(code).trim()
  return /^\d+$/.test(str) ? `'${str}'` : str
}

function splitFrontMatter (raw) {
  const m = raw.match(/^(\uFEFF?---[ \t]*\r?\n)([\s\S]*?)(\r?\n---[ \t]*(?:\r?\n|$))/)
  if (!m) return null
  const eol = m[1].includes('\r\n') ? '\r\n' : '\n'
  return {
    open: m[1],
    fm: m[2],
    close: m[3],
    rest: raw.slice(m[0].length),
    eol
  }
}

export function insertAbbrlinkFrontMatter (rawText, code) {
  const parts = splitFrontMatter(rawText)
  if (!parts) return null
  const line = `abbrlink: ${formatAbbrlinkValue(code)}`
  const lines = parts.fm.split(/\r?\n/)
  const titleIdx = lines.findIndex(l => /^title\s*:/.test(l))
  if (titleIdx >= 0) {
    lines.splice(titleIdx + 1, 0, line)
  } else {
    lines.push(line)
  }
  return `${parts.open}${lines.join(parts.eol)}${parts.close}${parts.rest}`
}

function walkMarkdownFiles (dir, out = []) {
  if (!fs.existsSync(dir)) return out
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkMarkdownFiles(full, out)
    else if (/\.(md|mdx)$/i.test(entry.name) && !entry.name.startsWith('_')) out.push(full)
  }
  return out
}

function derivePairingKey (baseDir, filePath, data) {
  if (data?.translation_key && String(data.translation_key).trim()) {
    return `tk:${String(data.translation_key).trim()}`
  }
  const rel = path.relative(baseDir, filePath).replace(/\\/g, '/')
  const segs = rel.split('/').filter(Boolean)
  // 去掉首段语言目录（如 zh-CN / en）以便中英文同名文件共享 abbrlink
  if (segs.length >= 2 && /^[a-z]{2}(?:-[A-Za-z0-9]{2,4})?$/.test(segs[0])) {
    segs.shift()
  }
  const stem = segs.join('/').replace(/\.(md|mdx)$/i, '')
  return `path:${stem}`
}

export function syncAbbrlinks ({
  rootDir = process.cwd(),
  dirs = null,
  dryRun = false,
  check = false
} = {}) {
  const targetDirs = Array.isArray(dirs) && dirs.length
    ? dirs.map(d => path.resolve(rootDir, d))
    : [
        path.join(rootDir, 'src', 'content', 'posts'),
        path.join(rootDir, 'private', 'content', 'posts')
      ].filter(d => fs.existsSync(d))

  const records = []
  const usedCodes = new Set()
  const pairToCode = new Map()

  for (const baseDir of targetDirs) {
    for (const filePath of walkMarkdownFiles(baseDir).sort()) {
      const raw = fs.readFileSync(filePath, 'utf8')
      const parts = splitFrontMatter(raw)
      if (!parts) continue
      let data = {}
      try { data = yaml.load(parts.fm) || {} } catch { continue }
      const existing = data.abbrlink != null && String(data.abbrlink).trim() ? String(data.abbrlink).trim() : ''
      const pairKey = derivePairingKey(baseDir, filePath, data)
      records.push({ baseDir, filePath, raw, data, existing, pairKey })
      if (existing) {
        usedCodes.add(existing)
        if (!pairToCode.has(pairKey)) pairToCode.set(pairKey, existing)
      }
    }
  }

  const updatedFiles = []
  const missingFiles = []

  for (const rec of records) {
    if (rec.existing) continue
    missingFiles.push(path.relative(rootDir, rec.filePath))
    let code = pairToCode.get(rec.pairKey) || ''
    if (!code) {
      const dateStr = rec.data.date instanceof Date
        ? rec.data.date.toISOString()
        : String(rec.data.date || '')
      const seed = `${rec.data.title || path.basename(rec.filePath)}|${dateStr}`
      code = crc32Hex(seed)
      let attempt = 1
      while (usedCodes.has(code)) {
        code = crc32Hex(`${seed}#${attempt++}`)
      }
      usedCodes.add(code)
      pairToCode.set(rec.pairKey, code)
    }

    if (!dryRun && !check) {
      const next = insertAbbrlinkFrontMatter(rec.raw, code)
      if (next && next !== rec.raw) {
        fs.writeFileSync(rec.filePath, next, 'utf8')
        updatedFiles.push({ file: path.relative(rootDir, rec.filePath), abbrlink: code })
      }
    } else {
      updatedFiles.push({ file: path.relative(rootDir, rec.filePath), abbrlink: code })
    }
  }

  return {
    scanned: records.length,
    missing: missingFiles.length,
    updated: updatedFiles
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  const args = process.argv.slice(2)
  const dryRun = args.includes('--dry-run')
  const check = args.includes('--check')
  const dirArgs = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--dir' && args[i + 1]) dirArgs.push(args[++i])
  }
  const res = syncAbbrlinks({
    rootDir: process.cwd(),
    dirs: dirArgs.length ? dirArgs : null,
    dryRun,
    check
  })
  if (!res.updated.length) {
    console.log(`[dragonfly-abbrlink] Checked ${res.scanned} post(s): all abbrlinks are up to date.`)
  } else {
    for (const item of res.updated) {
      console.log(`[dragonfly-abbrlink] ${dryRun || check ? 'MISSING' : 'SET'} ${item.abbrlink} -> ${item.file}`)
    }
    console.log(`[dragonfly-abbrlink] ${dryRun || check ? 'Found' : 'Updated'} ${res.updated.length} / ${res.scanned} post(s).`)
    if (check) process.exit(1)
  }
}
