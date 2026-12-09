import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { JetBrains_Mono, Plus_Jakarta_Sans, Sora } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { Header } from "@/components/Header";
import { PageFrame } from "@/components/PageFrame";

// Sora for headings, Plus Jakarta Sans for text, JetBrains Mono for numbers and code
const heading = Sora({ subsets: ["latin"], variable: "--font-heading" });
const body = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-body" });
const code = JetBrains_Mono({ subsets: ["latin"], variable: "--font-code" });

export const metadata: Metadata = {
  title: "RentRig — rent a GPU by the hour, pay with UPI",
  description: "Rent an NVIDIA GPU by the hour and get a private Jupyter notebook with PyTorch in your browser.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${heading.variable} ${body.variable} ${code.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AuthProvider>
          <Suspense fallback={<div className="h-16 border-b border-line" />}>
            <Header />
          </Suspense>
          <Suspense fallback={<main className="flex-1" />}>
            <PageFrame>{children}</PageFrame>
          </Suspense>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-7 text-sm text-muted">
        <span>RentRig · made in India for students</span>
        <Link href="/gpus" className="navlink">Find a GPU</Link>
        <Link href="/host" className="navlink">Rent out your GPU</Link>
        <span className="ml-auto font-mono text-xs">early testing · no real money yet</span>
      </div>
    </footer>
  );
}
