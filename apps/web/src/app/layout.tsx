import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Commonplace",
  description: "A collaborative workspace for shared documents.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
