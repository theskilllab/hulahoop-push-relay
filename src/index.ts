/**
 * The Hulahoop push relay: any Hulahoop server will send notifications to the iPhone and
 * iPad app through it. The relay's own paths are not here yet; today the Worker answers
 * `GET /health` and nothing else.
 */

const HEALTH_PATH = "/health";

function health(request: Request): Response {
  if (request.method !== "GET") {
    return new Response(null, { status: 405, headers: { allow: "GET" } });
  }
  return Response.json({ ok: true });
}

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === HEALTH_PATH) {
      return health(request);
    }
    return new Response("not found", { status: 404 });
  },
} satisfies ExportedHandler;
