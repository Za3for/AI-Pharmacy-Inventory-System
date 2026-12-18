const MAX_SSE_CLIENTS = 500;
const HEARTBEAT_MS = 25000;

const clients = new Set();

const isClientAuthorizedForEvent = (client, { branchId = null, userId = null, roleName = null }) => {
  if (userId !== null && userId !== undefined) {
    return Number(client.userId) === Number(userId);
  }
  if (client.roleName === "admin") {
    return true;
  }
  if (roleName && client.roleName !== roleName) {
    return false;
  }
  if (branchId !== null && branchId !== undefined) {
    return Number(client.branchId) === Number(branchId);
  }
  return true;
};

const subscribe = (req, res) => {
  if (clients.size >= MAX_SSE_CLIENTS) {
    return res.status(503).json({
      success: false,
      message: "Real-time stream capacity reached. Please retry shortly.",
    });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  const client = {
    res,
    userId: req.user?.userId ?? null,
    roleName: req.user?.roleName ?? null,
    branchId: req.user?.branchId ?? null,
    connectedAt: Date.now(),
  };
  clients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, connectedAt: client.connectedAt })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(": keep-alive\n\n");
    } catch {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, HEARTBEAT_MS);
  if (typeof heartbeat.unref === "function") heartbeat.unref();

  req.on("close", () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
  return undefined;
};

const publish = ({ event = "notification", data = {}, branchId = null, userId = null, roleName = null }) => {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  let delivered = 0;
  for (const client of clients) {
    if (!isClientAuthorizedForEvent(client, { branchId, userId, roleName })) {
      continue;
    }
    try {
      client.res.write(payload);
      delivered += 1;
    } catch {
      clients.delete(client);
    }
  }
  return delivered;
};

const getStats = () => ({ activeClients: clients.size, maxClients: MAX_SSE_CLIENTS });

const _resetForTests = () => {
  clients.clear();
};

module.exports = {
  subscribe,
  publish,
  getStats,
  isClientAuthorizedForEvent,
  _resetForTests,
};
