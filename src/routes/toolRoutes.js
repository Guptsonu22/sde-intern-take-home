const express = require('express');
const { listTools, invokeTool, resetState } = require('../controllers/toolController');
const { validateToolRequest } = require('../middleware/requestValidator');
const { getToolByName } = require('../services/toolRegistry');
const { notFound } = require('../utils/errors');

const router = express.Router();

function requireKnownTool(req, _res, next) {
  const tool = getToolByName(req.params.tool_name);
  if (!tool) {
    return next(notFound(`Tool "${req.params.tool_name}" was not found.`));
  }
  req.tool = tool;
  return next();
}

router.get('/tools', listTools);
router.post('/tools/:tool_name', requireKnownTool, validateToolRequest, invokeTool);
router.post('/reset', resetState);

module.exports = router;
