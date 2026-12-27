"use client";
import { useEffect, useState } from "react";
import { readTokenClaims } from "@/lib/auth/token-claims";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";

export type UserStatus = "loading" | "signed-out" | "active" | "suspended";

export function useArticleUserStatus(): UserStatus {
  const [userStatus, setUserStatus] = useState<UserStatus>("loading");
  useEffect(() => {
    const supabase = createSupabaseBrowserClient();
    supabase.auth.getUser().then(async ({ data }) => {
      const user = data.user;
      if (!user) { setUserStatus("signed-out"); return; }
      const { account_status: status } = await readTokenClaims(supabase, user.id);
      setUserStatus(status === "suspended" ? "suspended" : "active");
    });
  }, []);
  return userStatus;
}
