/**
 * Fallback middleware for unmatched API routes.
 */
const notFoundHandler = (req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
};

module.exports = notFoundHandler;
