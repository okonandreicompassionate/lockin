import { getPool, json, withMetrics, readBody, sameOrigin, requireUser, safeSharedItems, checkMethod } from "./_lib.js";

function isSync(req) {
  const host = req.headers["x-forwarded-host"] || req.headers.host || "localhost";
  return new URL(req.url, `https://${host}`).searchParams.get("sync") === "1";
}

export default withMetrics("data.plans", async (req, res) => {
  if (!checkMethod(req, res, ["GET", "PUT", "DELETE"])) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const db = getPool();

  if (req.method === "GET") {
    const { rows } = await db.query(
      `SELECT p.user_id, u.username, p.items
       FROM public.plans p
       JOIN public.profiles u ON u.id = p.user_id
       WHERE p.user_id = $1 OR EXISTS (
         SELECT 1 FROM public.friendships f
         WHERE f.accepted AND (
           (f.from_id = $1 AND f.to_id = p.user_id) OR
           (f.to_id = $1 AND f.from_id = p.user_id)
         )
       )
       ORDER BY p.updated_at DESC`,
      [user.id],
    );
    return json(res, 200, { plans: rows });
  }

  if (!sameOrigin(req, res)) return;
  if (req.method === "DELETE") {
    await db.query("DELETE FROM public.plans WHERE user_id = $1", [user.id]);
    return json(res, 200, { ok: true });
  }

  const items = safeSharedItems(readBody(req).items);
  if (!items) return json(res, 400, { error: "Shared routine is invalid or too large." });
  if (isSync(req)) {
    await db.query(
      `UPDATE public.plans SET items = $1::jsonb, updated_at = now()
       WHERE user_id = $2`,
      [JSON.stringify(items), user.id],
    );
    return json(res, 200, { ok: true });
  }
  await db.query(
    `INSERT INTO public.plans (user_id, items, updated_at)
     VALUES ($1, $2::jsonb, now())
     ON CONFLICT (user_id) DO UPDATE
     SET items = EXCLUDED.items, updated_at = now()`,
    [user.id, JSON.stringify(items)],
  );
  return json(res, 200, { ok: true });
});
