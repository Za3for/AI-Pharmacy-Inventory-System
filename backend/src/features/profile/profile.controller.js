const profileService = require("./profile.service");

const getProfile = async (req, res) => {
  const profile = await profileService.getProfile(req.user.userId);
  return res.status(200).json({
    success: true,
    message: "Profile retrieved successfully.",
    data: profile,
  });
};

const updateProfile = async (req, res) => {
  const profile = await profileService.updateProfile(req.user.userId, req.body);
  return res.status(200).json({
    success: true,
    message: "Profile updated successfully.",
    data: profile,
  });
};

module.exports = {
  getProfile,
  updateProfile,
};
