import { useCallback } from "react";
import { useRouter } from "@tanstack/react-router";

interface AppNavigateOptions {
  replace?: boolean;
}

/**
 * Navigates to an app path (`/path?query#hash`) through the host's
 * TanStack router (shared via module federation).
 */
export function useAppNavigate() {
  const router = useRouter();

  return useCallback(
    (href: string, options?: AppNavigateOptions) => {
      void router.navigate({ href, replace: options?.replace });
    },
    [router],
  );
}
