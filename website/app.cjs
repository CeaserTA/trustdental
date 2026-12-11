const { createServer } = require('node:http');
const next = require('next');

const port = Number(process.env.PORT || 3000);
const app = next({ dev: false, dir: __dirname });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  createServer(handle).listen(port);
}).catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
