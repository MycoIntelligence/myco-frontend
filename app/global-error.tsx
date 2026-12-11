"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Errors React catches in the root render tree never reach window.onerror,
    // so report them here. posthog-js only sends once the visitor accepted cookies.
    import("posthog-js")
      .then(({ default: posthog }) => {
        if (posthog.__loaded) posthog.captureException(error, { digest: error.digest });
      })
      .catch(() => {});
  }, [error]);

  return (
    <html lang="en">
      <body>
        <h2>Something went wrong</h2>
        <button type="button" onClick={() => reset()}>
          Try again
        </button>
      </body>
    </html>
  );
}
