// Temporary diagnostic command, never part of the Nest application.
const http = require('node:http');
const { timingSafeEqual } = require('node:crypto');
const { isIP } = require('node:net');
const token = process.env.INGRESS_PROBE_TOKEN || '';
if (token.length < 32)
  throw new Error(
    'Configure um token temporário aleatório de pelo menos 32 caracteres.',
  );
const expected = Buffer.from('Bearer ' + token);
const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.url === '/health/live') {
    res.end('ok');
    return;
  }
  const actual = Buffer.from(req.headers.authorization || '');
  if (
    req.url !== '/ingress-probe' ||
    actual.length !== expected.length ||
    !timingSafeEqual(actual, expected)
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const external = req.headers['x-envoy-external-address'];
  res.setHeader('Content-Type', 'application/json');
  res.end(
    JSON.stringify({
      peer: req.socket.remoteAddress,
      external:
        typeof external === 'string' && isIP(external) ? external : null,
    }),
  );
});
server.listen(Number(process.env.PORT || 3000), '0.0.0.0');
process.on('SIGTERM', () => server.close());
