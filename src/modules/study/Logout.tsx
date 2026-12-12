import { useState } from "react";
import { logout } from "@/components/auth/passkeyClient";

export function Logout() {
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        className="quiet"
        onClick={async () => {
          const failed = await logout();
          if (failed) setError(failed);
          else window.location.reload();
        }}
      >
        로그아웃
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
