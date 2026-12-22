import { getPool, json, withMetrics, readBody, sameOrigin, requireUser, checkMethod } from "./_lib.js";

export default withMetrics("data.friend_accept", async (req, res) => {
  if (!checkMethod(req, res, ["POST"])) return;
  if (!sameOrigin(req, res)) return;
  const user = await requireUser(req, res);
  if (!user) return;
  const friendId = readBody(req).friend_id;
  if (typeof friendId !== "string" || !/^[0-9a-f-]{36}$/i.test(friendId)) {
    return json(res, 400, { error: "Friend request is invalid." });
  }
  const { rowCount } = await getPool().query(
    `UPDATE public.friendships
     SET accepted = true
     WHERE from_id = $1 AND to_id = $2 AND accepted = false`,
    [friendId, user.id],
  );
  if (!rowCount) return json(res, 404, { error: "That friend request is no longer available." });
  return json(res, 200, { ok: true });
});
