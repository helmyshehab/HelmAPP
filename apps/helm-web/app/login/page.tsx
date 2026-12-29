import { Suspense } from "react";
import Link from "next/link";
import { TravelerLoginForm } from "@/components/auth/TravelerLoginForm";

export const metadata = {
  title: "Sign in — Helm حلم",
  description: "Sign in to your HELM traveler account.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const forDeletion = next === "/account-deletion/request";

  return (
    <main className="shell">
      <p className="eyebrow">Traveler · Sign in</p>
      <h1 className="brand-mark">
        Helm
        <span>حلم{forDeletion ? "" : " · Build"}</span>
      </h1>
      <p className="lede">
        {forDeletion
          ? "Sign in with the HELM account you want to delete."
          : "Sign in with your Supabase email and password to create and reopen private trip drafts."}
      </p>
      <Suspense fallback={<p className="places-status">Loading…</p>}>
        <TravelerLoginForm />
      </Suspense>
      <p className="build-inline-action">
        <Link href={forDeletion ? "/account-deletion" : "/build"} className="back-link">
          {forDeletion ? "← About account deletion" : "← Build"}
        </Link>
      </p>
    </main>
  );
}
