import connection from "../connection.js";

export const getHealth = async (req, res) => {
  try {
    await connection.authenticate();

    return res.status(200).json({
      status: "healthy",
      database: "connected",
      uptime: process.uptime()
    });
  } catch {
    return res.status(503).json({
      status: "unhealthy",
      database: "disconnected"
    });
  }
};
