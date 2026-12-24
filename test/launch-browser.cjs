// SPDX-License-Identifier: Apache-2.0
// Dragonfly 项目文件；来源与署名见 NOTICE。
'use strict'

const playwright = require('playwright')

const SUPPORTED = new Set(['chromium', 'firefox'])

function getBrowserName (argv = process.argv) {
  const arg = argv.find(item => item.startsWith('--browser='))
  const raw = String(arg ? arg.slice('--browser='.length) : (process.env.TEST_BROWSER || 'chromium')).trim().toLowerCase()
  if (!SUPPORTED.has(raw)) {
    throw new Error(`Unsupported browser "${raw}". Expected one of: ${[...SUPPORTED].join(', ')}`)
  }
  return raw
}

function launchBrowser (extraOptions = {}) {
  const name = getBrowserName()
  const browserType = playwright[name]
  const options = { headless: true, ...extraOptions }
  if (name === 'chromium' && process.env.CHROMIUM_PATH) {
    options.executablePath = process.env.CHROMIUM_PATH
  } else if (name === 'firefox' && process.env.FIREFOX_PATH) {
    options.executablePath = process.env.FIREFOX_PATH
  }
  return browserType.launch(options)
}

module.exports = {
  getBrowserName,
  launchBrowser
}
