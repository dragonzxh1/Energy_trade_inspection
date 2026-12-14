// Loaded only by the isolated Next.js test child. No request leaves the machine.
const http = require('node:http')
const https = require('node:https')
const { syncBuiltinESMExports } = require('node:module')
const env = process.env
const port = Number(env.ETI_TEST_STRIPE_PORT)
if (!Number.isInteger(port) || port < 1024 || port > 65535 ||
    !/^sk_test_EtiLocal[a-f0-9]{32}$/.test(env.ETI_STRIPE_SECRET_KEY) ||
    !/^http:\/\/127\.0\.0\.1:\d+$/.test(env.NEXT_PUBLIC_APP_URL) ||
    !['sandbox', 'disabled'].includes(env.ETI_STRIPE_MODE)) {
  throw new Error('Local ETI fixture required')
}

https.request = function localOnly(options, callback) {
  if (options.host !== 'api.stripe.com' || env.ETI_STRIPE_MODE !== 'sandbox' ||
      (options.headers?.Authorization ?? options.headers?.authorization) !== 'Bearer ' + env.ETI_STRIPE_SECRET_KEY) {
    throw new Error('Unexpected HTTPS request in isolated test')
  }
  const request = http.request({ ...options, host: '127.0.0.1', port, protocol: 'http:', agent: false }, callback)
  // The SDK waits for the TLS-ready event before writing to a new HTTPS socket.
  // This synthetic child has a plain loopback listener and no TLS connection.
  request.once('socket', socket => socket.once('connect', () => socket.emit('secureConnect')))
  return request
}
syncBuiltinESMExports()
