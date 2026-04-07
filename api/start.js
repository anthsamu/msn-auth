export default async function handler(req, res) {
  const { TWITCH_CLIENT_ID, TWITCH_REDIRECT_URI } = process.env;

  const auth = new URL("https://id.twitch.tv/oauth2/authorize");
  auth.searchParams.set("client_id", TWITCH_CLIENT_ID);
  auth.searchParams.set("redirect_uri", TWITCH_REDIRECT_URI);
  auth.searchParams.set("response_type", "code");
  auth.searchParams.set("scope", "user:read:subscriptions user:read:email");
  auth.searchParams.set("state", crypto.randomUUID());

  res.writeHead(302, { Location: auth.toString() });
  res.end();
}
