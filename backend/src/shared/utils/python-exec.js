const fs = require("fs");
const path = require("path");

/**
 * Resolves the Python executable across Windows, Linux/macOS, and cloud containers.
 * Checks AI_PYTHON_PATH, then local AI/.venv (Windows & POSIX), then system python3/python.
 */
function resolvePythonExecutable(aiDir) {
  if (process.env.AI_PYTHON_PATH && process.env.AI_PYTHON_PATH.trim()) {
    return process.env.AI_PYTHON_PATH.trim();
  }

  const candidates = [
    path.join(aiDir, ".venv", "Scripts", "python.exe"),
    path.join(aiDir, ".venv", "bin", "python"),
    path.join(aiDir, ".venv", "bin", "python3"),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }

  return process.platform === "win32" ? "python" : "python3";
}

module.exports = { resolvePythonExecutable };
