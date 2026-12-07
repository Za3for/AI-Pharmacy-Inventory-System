const simulationService = require("./simulation.service");

const getInfraHealth = async (req, res) => {
  const data = await simulationService.probeInfrastructure();
  return res.status(200).json({ success: true, data });
};

const listRuns = async (req, res) => {
  const items = await simulationService.getSimulationRuns();
  return res.status(200).json({ success: true, count: items.length, data: items });
};

const getRun = async (req, res) => {
  const item = await simulationService.getSimulationRunById(req.params.runId);
  if (!item) {
    return res.status(404).json({ success: false, message: "Simulation run not found." });
  }
  return res.status(200).json({ success: true, data: item });
};

const startRun = async (req, res) => {
  const result = await simulationService.runFullSimulation({
    triggeredBy: req.user?.email || req.user?.fullName || "admin",
  });
  return res.status(200).json({ success: true, data: result });
};

module.exports = {
  getInfraHealth,
  listRuns,
  getRun,
  startRun,
};
