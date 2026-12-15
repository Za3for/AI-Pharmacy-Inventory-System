const scheduler = require("./monitoring.scheduler");

const getStatus = async (req, res) => {
  const data = await scheduler.getStatus(req.user);
  return res.status(200).json({ success: true, data });
};

const getAgents = async (req, res) => {
  const data = await scheduler.getAgentsTelemetry();
  return res.status(200).json({ success: true, data });
};

const getHistory = async (req, res) => {
  const data = await scheduler.getHistoryAnalytics({
    range: req.query.range || "7d",
    branchId: req.query.branchId || null,
    user: req.user,
  });
  return res.status(200).json({ success: true, data });
};

const getSettings = async (req, res) => {
  const data = await scheduler.getSettings();
  return res.status(200).json({ success: true, data });
};

const updateSettings = async (req, res) => {
  const data = await scheduler.updateSettings(req.body || {}, req.user);
  return res.status(200).json({ success: true, message: "Monitoring settings saved.", data });
};

const pause = async (req, res) => {
  const data = await scheduler.pauseMonitoring(req.user);
  return res.status(200).json({ success: true, message: "Automatic monitoring paused.", data });
};

const resume = async (req, res) => {
  const data = await scheduler.resumeMonitoring(req.user);
  return res.status(200).json({ success: true, message: "Automatic monitoring resumed.", data });
};

const runNow = async (req, res) => {
  const data = await scheduler.runAutomaticCycle("MANUAL", req.user.fullName || req.user.email);
  return res.status(200).json({ success: true, data });
};

const getAlerts = async (req, res) => {
  const data = await scheduler.getAlerts(
    {
      branchId: req.query.branchId || null,
      severity: req.query.severity || null,
      category: req.query.category || null,
      status: req.query.status || null,
      q: req.query.q || "",
    },
    req.user,
  );
  return res.status(200).json({ success: true, count: data.length, data });
};

const getAlertStats = async (req, res) => {
  const data = await scheduler.getAlertStatistics(req.user);
  return res.status(200).json({ success: true, data });
};

const getAlertById = async (req, res) => {
  const data = await scheduler.getAlertById(req.params.alertId, req.user);
  return res.status(200).json({ success: true, data });
};

const updateAlertStatus = async (req, res) => {
  const data = await scheduler.updateAlertStatus(req.params.alertId, req.body || {}, req.user);
  return res.status(200).json({ success: true, data });
};

module.exports = {
  getStatus,
  getAgents,
  getHistory,
  getSettings,
  updateSettings,
  pause,
  resume,
  runNow,
  getAlerts,
  getAlertStats,
  getAlertById,
  updateAlertStatus,
};
