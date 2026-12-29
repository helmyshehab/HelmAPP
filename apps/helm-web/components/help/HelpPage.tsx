import Link from "next/link";
import type { ReactNode } from "react";

export function HelpPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="shell help-page">
      <Link href="/" className="help-link">HELM</Link>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
