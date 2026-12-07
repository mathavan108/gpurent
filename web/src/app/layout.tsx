import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AuthProvider } from "@/components/AuthProvider";
import { Header } from "@/components/Header";

const sans = Geist({ subsets: ["latin"], variable: "--font-geist-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono" });

export const metadata: Metadata = {
  title: "GPU Rental — a real GPU for an hour, paid by UPI",
  description: "Rent an NVIDIA GPU by the hour and get a private Jupyter notebook with PyTorch in your browser.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <AuthProvider>
          <Suspense fallback={<div className="h-14 border-b border-line" />}>
            <Header />
          </Suspense>
          <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-10">{children}</main>
          <Footer />
        </AuthProvider>
      </body>
    </html>
  );
}

function Footer() {
  return (
    <footer className="border-t border-line">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-6 text-sm text-muted">
        <span>GPU Rental · made in India for students</span>
        <Link href="/" className="hover:text-ink">Rent a GPU</Link>
        <Link href="/host" className="hover:text-ink">Rent out your GPU</Link>
        <span className="ml-auto font-mono text-xs">early testing · no real money yet</span>
      </div>
    </footer>
  );
}
