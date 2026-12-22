import { getPool, json, withMetrics, readBody, sameOrigin, requireUser, safeStats, checkMethod } from "./_lib.js";

export default withMetrics("data.profile", async (req, res) => {
  if (!checkMethod(req, res, ["GET", "PUT"])) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const db = getPool();

  if (req.method === "GET") {
    const { rows } = await db.query(
      "SELECT id, username, pct, streak, stats FROM public.profiles WHERE id = $1",
      [user.id],
    );
    if (!rows[0]) return json(res, 404, { error: "Profile not found." });
    return json(res, 200, { profile: rows[0] });
  }

  if (!sameOrigin(req, res)) return;
  const body = readBody(req);
  const stats = safeStats(body.stats);
  if (!Number.isInteger(body.pct) || body.pct < 0 || body.pct > 100 ||
      !Number.isInteger(body.streak) || body.streak < 0 || !stats) {
    return json(res, 400, { error: "Profile stats are invalid." });
  }
  const { rows } = await db.query(
    `UPDATE public.profiles
     SET pct = $1, streak = $2, stats = $3::jsonb
     WHERE id = $4
     RETURNING id`,
    [body.pct, body.streak, JSON.stringify(stats), user.id],
  );
  if (!rows[0]) return json(res, 404, { error: "Profile not found." });
  return json(res, 200, { ok: true });
});
