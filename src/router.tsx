import { QueryClient, onlineManager } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // TanStack Query assumes "online" until an event says otherwise: start from the truth, so
  // opening the app offline shows cached data instead of failing every request.
  if (typeof navigator !== "undefined") onlineManager.setOnline(navigator.onLine);
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
