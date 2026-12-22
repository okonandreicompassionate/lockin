import { currentUser, json, withMetrics, checkMethod } from "./_lib.js";

export default withMetrics("auth.session", async (req, res) => {
  if (!checkMethod(req, res, ["GET"])) return;
  return json(res, 200, { user: await currentUser(req) });
});
