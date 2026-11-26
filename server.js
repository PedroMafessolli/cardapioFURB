const { startServer, run } = require('./dist/server/index');
if (require.main === module) run();
module.exports = { startServer };
