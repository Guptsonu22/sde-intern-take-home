const { getToolDefinitions, getToolByName } = require('../services/toolRegistry');
const { dataService } = require('../services/dataService');
const { sendSuccess } = require('../utils/responseUtils');
const { notFound } = require('../utils/errors');

async function listTools(_req, res, next) {
  try {
    return sendSuccess(res, { tools: getToolDefinitions() });
  } catch (err) {
    return next(err);
  }
}

async function invokeTool(req, res, next) {
  try {
    const tool = req.tool || getToolByName(req.params.tool_name);
    if (!tool) {
      throw notFound(`Tool "${req.params.tool_name}" was not found.`);
    }

    const result = await tool.handler(req.toolRequest);
    return sendSuccess(res, result);
  } catch (err) {
    return next(err);
  }
}

async function resetState(_req, res, next) {
  try {
    await dataService.reset();
    return sendSuccess(res, {
      reset: true,
      message: 'Dataset and action log restored to initial state.'
    });
  } catch (err) {
    return next(err);
  }
}

module.exports = {
  listTools,
  invokeTool,
  resetState
};
