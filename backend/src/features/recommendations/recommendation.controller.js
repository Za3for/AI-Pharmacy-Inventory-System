const recommendationService = require("./recommendation.service");

const getRecommendations = async (req, res) => {
  const items = await recommendationService.getRecommendations(
    req.validatedQuery,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "AI recommendations retrieved successfully.",
    count: items.length,
    data: items,
  });
};

const getRecommendationById = async (req, res) => {
  const item = await recommendationService.getRecommendationById(
    req.params.id,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "AI recommendation retrieved successfully.",
    data: item,
  });
};

const createRecommendation = async (req, res) => {
  const item = await recommendationService.createRecommendation(req.body, req.user);
  return res.status(201).json({
    success: true,
    message: "AI recommendation submitted successfully.",
    data: item,
  });
};

const approveRecommendation = async (req, res) => {
  const result = await recommendationService.approveRecommendation(
    req.params.id,
    req.body,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "AI recommendation approved and workflow created.",
    data: result,
  });
};

const rejectRecommendation = async (req, res) => {
  const item = await recommendationService.rejectRecommendation(
    req.params.id,
    req.user,
  );
  return res.status(200).json({
    success: true,
    message: "AI recommendation rejected.",
    data: item,
  });
};

module.exports = {
  getRecommendations,
  getRecommendationById,
  createRecommendation,
  approveRecommendation,
  rejectRecommendation,
};
