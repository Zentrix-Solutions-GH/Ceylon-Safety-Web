// AC7: signed-in users are redirected by middleware (S-033); no duplicate check here.
import { Suspense } from "react";
import { SignUpForm } from "@/components/auth/SignUpForm";

export default function Page() {
  return (
    <Suspense fallback={<div />}>
      <SignUpForm />
    </Suspense>
  );
}
