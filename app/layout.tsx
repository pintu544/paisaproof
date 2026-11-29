import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { Toaster } from "sonner";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Daily close | PaisaProof",
  description: "Review synthetic Paytm UPI settlement records for Demo Kirana Store.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={inter.className}>
      <body>
        {children}
        <Toaster
          theme="light"
          closeButton
          toastOptions={{
            style: {
              color: "var(--paytm-navy)",
              background: "var(--paytm-cyan-wash)",
              borderColor: "var(--paytm-border)",
              boxShadow: "none",
            },
          }}
        />
      </body>
    </html>
  );
}
