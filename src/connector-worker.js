import worker from "./worker.js";
import { localConnector } from "./connector-preview.js";

export default {
  fetch(request, env, context) {
    const { pathname } = new URL(request.url);
    const fallback = () => worker.fetch(request, env, context);
    if (pathname.startsWith("/connector/") || pathname.startsWith("/.well-known/oauth-")) {
      return localConnector(request, env, context, fallback) ?? fallback();
    }
    return fallback();
  },
};
