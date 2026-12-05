import type { Metadata } from "next";
import { SignIn } from "@clerk/nextjs";
import { Suspense } from "react";
import { AuthCardSkeleton } from "../../auth-card-skeleton";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignIn path="/sign-in" signUpUrl="/sign-up" fallbackRedirectUrl="/" />
    </Suspense>
  );
}
