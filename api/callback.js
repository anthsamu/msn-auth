import GhostAdminAPI from "@tryghost/admin-api";
import fetch from "node-fetch";

async function twitchTokenExchange(code) {
  const body = new URLSearchParams({
    client_id: process.env.TWITCH_CLIENT_ID,
    client_secret: process.env.TWITCH_CLIENT_SECRET,
    code,
    grant_type: "authorization_code",
    redirect_uri: process.env.TWITCH_REDIRECT_URI
  });

  const r = await fetch("https://id.twitch.tv/oauth2/token", { method: "POST", body });
  const data = await r.json();
  if (!r.ok) throw new Error(`Twitch token exchange failed: ${JSON.stringify(data)}`);
  return data;
}

async function twitchGetUser(accessToken) {
  const r = await fetch("https://api.twitch.tv/helix/users", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": process.env.TWITCH_CLIENT_ID
    }
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`Twitch get user failed: ${JSON.stringify(data)}`);
  const user = data?.data?.[0];
  if (!user) throw new Error("No Twitch user returned");
  return user;
}

async function twitchGetBroadcasterId(accessToken) {
  const url = new URL("https://api.twitch.tv/helix/users");
  url.searchParams.set("login", process.env.TWITCH_CHANNEL_LOGIN);

  const r = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": process.env.TWITCH_CLIENT_ID
    }
  });
  const data = await r.json();
  if (!r.ok) throw new Error(`Twitch get broadcaster failed: ${JSON.stringify(data)}`);
  const broadcaster = data?.data?.[0];
  if (!broadcaster) throw new Error("Broadcaster not found (check TWITCH_CHANNEL_LOGIN)");
  return broadcaster.id;
}

async function twitchCheckSubscription(accessToken, userId, broadcasterId) {
  const url = new URL("https://api.twitch.tv/helix/subscriptions/user");
  url.searchParams.set("broadcaster_id", broadcasterId);
  url.searchParams.set("user_id", userId);

  const r = await fetch(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Client-Id": process.env.TWITCH_CLIENT_ID
    }
  });

  if (r.status === 404) return false;
  const data = await r.json();
  if (!r.ok) throw new Error(`Twitch subscription check failed: ${JSON.stringify(data)}`);
  return Array.isArray(data?.data) && data.data.length > 0;
}

function ghostClient() {
  return new GhostAdminAPI({
    url: process.env.GHOST_ADMIN_API_URL,
    key: process.env.GHOST_ADMIN_API_KEY,
    version: "v5.0"
  });
}

export default async function handler(req, res) {
  try {
    const code = req.query.code;
    if (!code) {
      res.writeHead(302, { Location: process.env.RETURN_URL_FAIL });
      return res.end();
    }

    const token = await twitchTokenExchange(code);
    const accessToken = token.access_token;

    const user = await twitchGetUser(accessToken);
    if (!user.email) throw new Error("No email returned from Twitch");

    const broadcasterId = await twitchGetBroadcasterId(accessToken);
    const isSub = await twitchCheckSubscription(accessToken, user.id, broadcasterId);

    const ghost = ghostClient();
    const label = process.env.GHOST_MEMBER_LABEL || "twitch_sub";

    // Upsert member
    try {
      await ghost.members.add({
        email: user.email,
        name: user.display_name,
        labels: isSub ? [label] : []
      });
    } catch (e) {
      const existing = await ghost.members.browse({ filter: `email:'${user.email}'`, limit: 1 });
      const member = existing?.[0];
      if (!member) throw e;

      const labels = new Set((member.labels || []).map(l => l.name));
      if (isSub) labels.add(label);

      await ghost.members.edit({
        id: member.id,
        labels: Array.from(labels)
      });
    }

    res.writeHead(302, { Location: isSub ? process.env.RETURN_URL_SUCCESS : process.env.RETURN_URL_FAIL });
    res.end();
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ ok: false, error: String(err?.message || err) }, null, 2));
  }
}
