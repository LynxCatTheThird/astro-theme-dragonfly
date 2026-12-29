// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const { Worker } = require('node:worker_threads')

const escapeHTML = str => String(str)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

const PROTOCOL_VERSION = 1
const DEFAULT_ITERATIONS = 600000
const SALT_BYTES = 16
const IV_BYTES = 12
const KEY_BYTES = 32
const AAD_PREFIX = 'dragonfly-encrypt-v1:'

function normalizeCacheTtl (value) {
  if (value === undefined || value === null || value === false || value === '' || value === 0 || value === '0') {
    return 0
  }
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase()
    if (trimmed === 'session') return 'session'
    if (trimmed === 'false' || trimmed === 'none' || trimmed === 'off' || trimmed === '0') return 0
    const parsed = Number(trimmed)
    if (Number.isFinite(parsed) && parsed > 0) return Math.round(parsed)
    return 0
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return Math.round(value)
  }
  return 0
}

function normalizeIterations (value) {
  const n = Number(value)
  if (Number.isFinite(n) && n >= 10000) return Math.round(n)
  return DEFAULT_ITERATIONS
}

function evaluatePasswordStrength (password) {
  const secret = String(password ?? '')
  if (!secret) return { weak: true, reason: 'empty' }
  if (/^(.)\1+$/.test(secret)) return { weak: true, reason: 'repeated' }
  if (/^\d+$/.test(secret)) return { weak: true, reason: 'digits_only' }
  if (secret.length < 12) return { weak: true, reason: 'too_short' }
  return { weak: false, reason: '' }
}

function deriveSaltAndIv ({ password, canonicalId, plaintextBuf, stableSalt, contentHash }) {
  if (!stableSalt) {
    return {
      salt: crypto.randomBytes(SALT_BYTES),
      iv: crypto.randomBytes(IV_BYTES)
    }
  }
  const hash = contentHash || crypto.createHash('sha256').update(plaintextBuf).digest('hex')
  const salt = crypto.createHmac('sha256', password).update(`salt:${canonicalId}:${hash}`).digest().subarray(0, SALT_BYTES)
  const iv = crypto.createHmac('sha256', password).update(`iv:${canonicalId}:${hash}`).digest().subarray(0, IV_BYTES)
  return { salt, iv }
}

const MAX_ENCRYPT_CACHE = 2000
const DEFAULT_CACHE_DIR = path.join(process.cwd(), '.astro', 'dragonfly-cache')
const cacheByFile = new Map()
const dirtyCacheFiles = new Set()
const inFlightEncrypt = new Map()
let flushHookRegistered = false
let flushTimer = null

function getEncryptCacheMap (cacheDir = DEFAULT_CACHE_DIR) {
  const cacheFile = path.join(cacheDir, 'encrypt-v1.json')
  let map = cacheByFile.get(cacheFile)
  if (map) return { cacheFile, map }
  map = new Map()
  try {
    if (fs.existsSync(cacheFile)) {
      const parsed = JSON.parse(fs.readFileSync(cacheFile, 'utf8'))
      if (parsed && parsed.v === PROTOCOL_VERSION && parsed.entries && typeof parsed.entries === 'object') {
        for (const [k, val] of Object.entries(parsed.entries)) {
          if (val && typeof val === 'object') map.set(k, val)
        }
      }
    }
  } catch {}
  cacheByFile.set(cacheFile, map)
  return { cacheFile, map }
}

function scheduleCacheFlush () {
  if (!flushHookRegistered) {
    flushHookRegistered = true
    process.once('beforeExit', () => flushEncryptCache())
  }
  if (flushTimer) clearTimeout(flushTimer)
  flushTimer = setTimeout(() => {
    flushTimer = null
    flushEncryptCache()
  }, 400)
  flushTimer.unref?.()
}

// 独立多核 Worker 池执行高迭代 PBKDF2，避免占满 libuv 默认 4 线程文件 I/O 池或阻塞 Node 主线程。
const PBKDF2_WORKER_CODE = `
const { parentPort } = require('node:worker_threads')
const crypto = require('node:crypto')
parentPort.on('message', ({ id, secret, salt, iter, keyLen }) => {
  try {
    const key = crypto.pbkdf2Sync(secret, salt, iter, keyLen, 'sha256')
    parentPort.postMessage({ id, key })
  } catch (err) {
    parentPort.postMessage({ id, err: err && err.message ? err.message : String(err) })
  }
})
`
let workerPool = null
let workerCursor = 0
let nextJobId = 1
const pendingWorkerJobs = new Map()
let workerIdleTimer = null

function resetWorkerIdleTimer () {
  if (workerIdleTimer) clearTimeout(workerIdleTimer)
  workerIdleTimer = setTimeout(() => {
    workerIdleTimer = null
    if (pendingWorkerJobs.size === 0) shutdownWorkerPool()
  }, 1500)
  workerIdleTimer.unref?.()
}

function shutdownWorkerPool () {
  if (workerIdleTimer) {
    clearTimeout(workerIdleTimer)
    workerIdleTimer = null
  }
  if (!workerPool) return
  const pool = workerPool
  workerPool = null
  for (const w of pool) {
    try { w.terminate() } catch {}
  }
}

function deriveKeyAsync (secretBuf, saltBuf, iter) {
  try {
    if (!workerPool) {
      const cores = os.availableParallelism ? os.availableParallelism() : os.cpus().length
      const poolSize = Math.max(2, Math.min(8, cores - 1 || 2))
      workerPool = Array.from({ length: poolSize }, () => {
        const w = new Worker(PBKDF2_WORKER_CODE, { eval: true })
        w.unref()
        w.on('message', ({ id, key, err }) => {
          const job = pendingWorkerJobs.get(id)
          if (!job) return
          pendingWorkerJobs.delete(id)
          if (pendingWorkerJobs.size === 0) resetWorkerIdleTimer()
          if (err) job.reject(new Error(err))
          else job.resolve(Buffer.from(key))
        })
        w.on('error', err => {
          for (const [, job] of pendingWorkerJobs) job.reject(err)
          pendingWorkerJobs.clear()
          shutdownWorkerPool()
        })
        return w
      })
    }
    if (workerIdleTimer) {
      clearTimeout(workerIdleTimer)
      workerIdleTimer = null
    }
    return new Promise((resolve, reject) => {
      const id = nextJobId++
      pendingWorkerJobs.set(id, { resolve, reject })
      const worker = workerPool[workerCursor++ % workerPool.length]
      worker.postMessage({ id, secret: secretBuf, salt: saltBuf, iter, keyLen: KEY_BYTES })
    })
  } catch {
    return new Promise((resolve, reject) => {
      crypto.pbkdf2(secretBuf, saltBuf, iter, KEY_BYTES, 'sha256', (err, derivedKey) => {
        if (err) reject(err)
        else resolve(derivedKey)
      })
    })
  }
}

function flushEncryptCache () {
  if (flushTimer) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
  if (pendingWorkerJobs.size === 0) shutdownWorkerPool()
  for (const cacheFile of dirtyCacheFiles) {
    const map = cacheByFile.get(cacheFile)
    if (!map) continue
    try {
      fs.mkdirSync(path.dirname(cacheFile), { recursive: true })
      const entries = Object.fromEntries(map.entries())
      const tmpFile = `${cacheFile}.${process.pid}.tmp`
      fs.writeFileSync(tmpFile, JSON.stringify({ v: PROTOCOL_VERSION, entries }), 'utf8')
      fs.renameSync(tmpFile, cacheFile)
    } catch {}
  }
  dirtyCacheFiles.clear()
}

function sealWithDerivedKey (plaintextBuf, key, salt, iv, scope, iter) {
  const aad = Buffer.from(`${AAD_PREFIX}${scope}`, 'utf8')
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(aad)
  const encrypted = Buffer.concat([cipher.update(plaintextBuf), cipher.final()])
  const authTag = cipher.getAuthTag()
  // 与 Web Crypto AES-GCM 保持一致：密文末尾直接拼接 16 字节认证标签。
  const combined = Buffer.concat([encrypted, authTag])
  return {
    v: PROTOCOL_VERSION,
    scope,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ct: combined.toString('base64'),
    iter
  }
}

function encryptPayload (payload, {
  password,
  scope = 'post',
  canonicalId = '',
  stableSalt = false,
  iterations = DEFAULT_ITERATIONS
}) {
  const secret = String(password ?? '')
  if (!secret) throw new Error('[encrypt] password must not be empty')
  const iter = normalizeIterations(iterations)
  const plaintextBuf = Buffer.from(JSON.stringify(payload), 'utf8')
  const { salt, iv } = deriveSaltAndIv({ password: secret, canonicalId, plaintextBuf, stableSalt: Boolean(stableSalt) })
  const key = crypto.pbkdf2Sync(Buffer.from(secret, 'utf8'), salt, iter, KEY_BYTES, 'sha256')
  return sealWithDerivedKey(plaintextBuf, key, salt, iv, scope, iter)
}

async function encryptPayloadAsync (payload, {
  password,
  scope = 'post',
  canonicalId = '',
  stableSalt = false,
  iterations = DEFAULT_ITERATIONS,
  cache = true,
  cacheDir = DEFAULT_CACHE_DIR
} = {}) {
  const secret = String(password ?? '')
  if (!secret) throw new Error('[encrypt] password must not be empty')
  const iter = normalizeIterations(iterations)
  const plaintextBuf = Buffer.from(JSON.stringify(payload), 'utf8')
  const contentHash = crypto.createHash('sha256').update(plaintextBuf).digest('hex')

  if (!cache) {
    const { salt, iv } = deriveSaltAndIv({ password: secret, canonicalId, plaintextBuf, stableSalt: Boolean(stableSalt), contentHash })
    const key = await deriveKeyAsync(Buffer.from(secret, 'utf8'), salt, iter)
    return sealWithDerivedKey(plaintextBuf, key, salt, iv, scope, iter)
  }

  // 以 HMAC-SHA256(password, 元数据 + 明文摘要) 作为缓存键：磁盘不落盘明文也不落盘密码，且明文/密码变动 1 比特即失效重新生成新盐与新 IV。
  const cacheKey = crypto.createHmac('sha256', secret)
    .update(`df-enc-cache-v1|${PROTOCOL_VERSION}|${scope}|${canonicalId}|${iter}|${Boolean(stableSalt)}|${contentHash}`)
    .digest('hex')
  const { cacheFile, map } = getEncryptCacheMap(cacheDir)
  const hit = map.get(cacheKey)
  if (
    hit &&
    hit.v === PROTOCOL_VERSION &&
    hit.scope === scope &&
    hit.iter === iter &&
    typeof hit.salt === 'string' &&
    typeof hit.iv === 'string' &&
    typeof hit.ct === 'string'
  ) {
    return { ...hit }
  }

  const inflightKey = `${cacheFile}:${cacheKey}`
  if (inFlightEncrypt.has(inflightKey)) {
    const shared = await inFlightEncrypt.get(inflightKey)
    return { ...shared }
  }

  const promise = (async () => {
    const { salt, iv } = deriveSaltAndIv({ password: secret, canonicalId, plaintextBuf, stableSalt: Boolean(stableSalt), contentHash })
    const key = await deriveKeyAsync(Buffer.from(secret, 'utf8'), salt, iter)
    const envelope = sealWithDerivedKey(plaintextBuf, key, salt, iv, scope, iter)
    if (map.size >= MAX_ENCRYPT_CACHE) {
      map.delete(map.keys().next().value)
    }
    map.set(cacheKey, envelope)
    dirtyCacheFiles.add(cacheFile)
    scheduleCacheFlush()
    return envelope
  })()

  inFlightEncrypt.set(inflightKey, promise)
  try {
    const res = await promise
    return { ...res }
  } finally {
    inFlightEncrypt.delete(inflightKey)
  }
}

function decryptPayloadNode (envelope, password) {
  const secret = String(password ?? '')
  const salt = Buffer.from(envelope.salt, 'base64')
  const iv = Buffer.from(envelope.iv, 'base64')
  const combined = Buffer.from(envelope.ct, 'base64')
  const ciphertext = combined.subarray(0, combined.length - 16)
  const authTag = combined.subarray(combined.length - 16)
  const key = crypto.pbkdf2Sync(Buffer.from(secret, 'utf8'), salt, envelope.iter, KEY_BYTES, 'sha256')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAAD(Buffer.from(`${AAD_PREFIX}${envelope.scope || 'post'}`, 'utf8'))
  decipher.setAuthTag(authTag)
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()])
  return JSON.parse(plain.toString('utf8'))
}

function safeJsonForScript (obj) {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

function resolveLabels (hexo, overrides = {}, postLang = null) {
  const rawLang = postLang || hexo?.config?.language
  const lang = Array.isArray(rawLang) ? rawLang[0] : (rawLang || 'en')
  const translate = key => {
    try {
      const fn = hexo?.theme?.i18n?.__(lang)
      const val = typeof fn === 'function' ? fn(key) : null
      if (val && val !== key) return val
    } catch {}
    return null
  }
  const defaults = {
    abstract: translate('encrypt.abstract') || 'This content is encrypted. Please enter the password to view.',
    message: translate('encrypt.message') || 'Enter password',
    wrong_pass_message: translate('encrypt.wrong_pass_message') || 'Incorrect password, please try again.',
    submit: translate('encrypt.submit') || 'Unlock',
    unlocking: translate('encrypt.unlocking') || 'Decrypting...',
    lock: translate('encrypt.lock') || 'Lock again',
    locked_notice: translate('encrypt.locked_notice') || 'Content unlocked',
    show_password: translate('encrypt.show_password') || 'Show password',
    hide_password: translate('encrypt.hide_password') || 'Hide password',
    no_crypto: translate('encrypt.no_crypto') || 'Decryption requires a secure HTTPS or localhost context.',
    empty_password: translate('encrypt.empty_password') || 'Please enter the password.'
  }
  return {
    ...defaults,
    ...(overrides.abstract ? { abstract: String(overrides.abstract) } : {}),
    ...(overrides.message ? { message: String(overrides.message) } : {}),
    ...(overrides.wrong_pass_message ? { wrong_pass_message: String(overrides.wrong_pass_message) } : {})
  }
}

function renderLockBox ({
  envelope,
  scope = 'post',
  blockId = 'post',
  cacheTtl = 0,
  lockButton = true,
  labels
}) {
  const inputId = `df-encrypt-input-${blockId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
  const payload = {
    ...envelope,
    id: blockId,
    ttl: normalizeCacheTtl(cacheTtl),
    lock_button: Boolean(lockButton),
    labels: {
      wrong_pass_message: labels.wrong_pass_message,
      empty_password: labels.empty_password,
      no_crypto: labels.no_crypto,
      submit: labels.submit,
      unlocking: labels.unlocking,
      lock: labels.lock,
      locked_notice: labels.locked_notice,
      show_password: labels.show_password,
      hide_password: labels.hide_password
    }
  }
  const abstractHtml = labels.abstract
    ? `<p class="df-encrypt-abstract">${escapeHTML(labels.abstract)}</p>`
    : ''
  const scopeClass = scope === 'block' ? 'df-encrypt-box df-encrypt-block' : 'df-encrypt-box df-encrypt-post'

  return `<div class="${scopeClass}" data-encrypt-scope="${escapeHTML(scope)}" data-encrypt-id="${escapeHTML(blockId)}" data-pagefind-ignore>` +
    abstractHtml +
    '<form class="df-encrypt-form" novalidate>' +
      '<div class="df-encrypt-xray">' +
        `<input id="${escapeHTML(inputId)}" class="df-encrypt-input" type="password" autocomplete="current-password" placeholder=" " required>` +
        `<label class="df-encrypt-label" for="${escapeHTML(inputId)}">${escapeHTML(labels.message)}</label>` +
        `<button type="button" class="df-encrypt-toggle" aria-label="${escapeHTML(labels.show_password)}" aria-pressed="false"><i class="fas fa-eye" aria-hidden="true"></i></button>` +
        '<svg class="df-encrypt-graphic" viewBox="0 0 1200 60" preserveAspectRatio="none" aria-hidden="true">' +
          '<path d="M0,57 H380 C445,57 510,46 600,46 C690,46 755,57 820,57 H1200"></path>' +
          '<path d="M0,3 H380 C445,3 510,14 600,14 C690,14 755,3 820,3 H1200"></path>' +
        '</svg>' +
      '</div>' +
      `<button type="submit" class="df-encrypt-submit">${escapeHTML(labels.submit)}</button>` +
      '<p class="df-encrypt-error" role="alert" aria-live="polite"></p>' +
    '</form>' +
    `<script type="application/json" class="df-encrypt-payload">${safeJsonForScript(payload)}</script>` +
  '</div>'
}

module.exports = {
  AAD_PREFIX,
  DEFAULT_ITERATIONS,
  PROTOCOL_VERSION,
  decryptPayloadNode,
  encryptPayload,
  encryptPayloadAsync,
  evaluatePasswordStrength,
  flushEncryptCache,
  normalizeCacheTtl,
  normalizeIterations,
  renderLockBox,
  resolveLabels
}
