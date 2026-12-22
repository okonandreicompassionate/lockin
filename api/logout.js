import { clearSession, json, withMetrics, sameOrigin, checkMethod } from "./_lib.js";

export default withMetrics("auth.logout", async (req, res) => {
  if (!checkMethod(req, res, ["POST"])) return;
  if (!sameOrigin(req, res)) return;
  await clearSession(req, res);
  return json(res, 200, { ok: true });
});
