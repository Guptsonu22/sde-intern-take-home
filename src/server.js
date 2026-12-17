const { PORT } = require('./config/config');
const { createApp } = require('./app');

const app = createApp();

app.listen(PORT, () => {
  console.log(`Alcovia tool layer listening on port ${PORT}`);
});
