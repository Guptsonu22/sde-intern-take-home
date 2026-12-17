const express = require('express');
const toolRoutes = require('./routes/toolRoutes');
const { dataService } = require('./services/dataService');
const { errorHandler } = require('./middleware/errorHandler');
const { notFound } = require('./utils/errors');

function createApp(options = {}) {
  dataService.initialize(options);

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.use('/', toolRoutes);

  app.use((_req, _res, next) => {
    next(notFound('Endpoint not found.'));
  });

  app.use(errorHandler);
  return app;
}

module.exports = { createApp };
