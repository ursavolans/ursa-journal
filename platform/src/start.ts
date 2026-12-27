// Every request passes the HTTP layer first: it answers sign-in, the API and refusals itself and
// lets signed-in page requests through to the router (src/server/http.ts).
import { createMiddleware, createStart } from "@tanstack/react-start";
import { CLIENT_IP_HEADER, http } from "~/server/runtime";

const httpMiddleware = createMiddleware().server(async ({ request, next }) => {
  const app = await http();
  const ip = request.headers.get(CLIENT_IP_HEADER) ?? undefined;
  return app.fetch(request, ip, async () => (await next()).response);
});

export const startInstance = createStart(() => ({ requestMiddleware: [httpMiddleware] }));
